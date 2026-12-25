use crate::decoder::decode_track;
use crate::loudness::{measure_lufs, LoudnessProcessor};
use crate::mixer::{DeckId, Mixer, CHANNELS};
use crate::protocol::{parse_deck, Ack, Command, Telemetry};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tokio::sync::broadcast;

const RING_FRAMES: usize = 48_000 * 8;
const MIX_FRAMES: usize = 256;
const LOAD_READY_FRAMES: usize = 2_048;

pub struct Engine {
    mixer: Mixer,
    loudness: LoudnessProcessor,
    playing: bool,
    last_lufs: Option<f32>,
}

impl Engine {
    pub fn new() -> Self {
        Self {
            mixer: Mixer::new(RING_FRAMES),
            loudness: LoudnessProcessor::new(),
            playing: false,
            last_lufs: None,
        }
    }

    pub fn telemetry(&self) -> Telemetry {
        Telemetry {
            kind: "telemetry",
            watermark_a: self.mixer.watermark_frames(DeckId::A),
            watermark_b: self.mixer.watermark_frames(DeckId::B),
            underruns: self.mixer.underruns(),
            lufs: self.last_lufs,
            crossfade: self.mixer.crossfade_progress(),
            active: match self.mixer.active_deck() {
                DeckId::A => "A".into(),
                DeckId::B => "B".into(),
            },
            playing: self.playing,
        }
    }

    fn mix_chunk(&mut self) -> Vec<u8> {
        let mut frames = vec![0.0f32; MIX_FRAMES * CHANNELS];
        if self.playing {
            self.mixer.mix_into(&mut frames);
            self.loudness.process_in_place(&mut frames);
            self.last_lufs = measure_lufs(&frames);
        }
        f32_to_bytes(&frames)
    }
}

fn f32_to_bytes(samples: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(samples.len() * 4);
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

struct DeckWorker {
    stop: Arc<AtomicBool>,
}

#[derive(Clone)]
pub struct EngineHandle {
    inner: Arc<Mutex<Engine>>,
    pcm_tx: broadcast::Sender<Vec<u8>>,
    workers: Arc<Mutex<[Option<DeckWorker>; 2]>>,
    deck_audio: Arc<Mutex<[Option<Arc<Vec<f32>>>; 2]>>,
}

impl EngineHandle {
    pub fn start() -> Self {
        let inner = Arc::new(Mutex::new(Engine::new()));
        let (pcm_tx, _) = broadcast::channel(64);
        let handle = Self {
            inner: inner.clone(),
            pcm_tx: pcm_tx.clone(),
            workers: Arc::new(Mutex::new([None, None])),
            deck_audio: Arc::new(Mutex::new([None, None])),
        };
        thread::spawn(move || loop {
            let chunk = {
                let mut engine = match inner.lock() {
                    Ok(g) => g,
                    Err(p) => p.into_inner(),
                };
                engine.mix_chunk()
            };
            let _ = pcm_tx.send(chunk);
            thread::sleep(Duration::from_millis(5));
        });
        handle
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Vec<u8>> {
        self.pcm_tx.subscribe()
    }

    pub fn telemetry(&self) -> Telemetry {
        let engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        engine.telemetry()
    }

    pub fn handle(&self, cmd: Command) -> Ack {
        match cmd {
            Command::Load { deck, path, gain_db } => self.load(&deck, &path, gain_db),
            Command::Play => {
                let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                engine.playing = true;
                Ack::ok("play")
            }
            Command::Pause => {
                let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                engine.playing = false;
                Ack::ok("pause")
            }
            Command::Seek { deck, position_sec } => self.seek(&deck, position_sec),
            Command::Crossfade { from, to, ms } => {
                let (Some(from), Some(to)) = (parse_deck(&from), parse_deck(&to)) else {
                    return Ack::err("crossfade", "deck must be A or B");
                };
                let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                match engine.mixer.start_crossfade(from, to, ms) {
                    Ok(()) => Ack::ok("crossfade"),
                    Err(_) => Ack::err("crossfade", "unable to start crossfade"),
                }
            }
            Command::Switch { to, watermark_ms } => {
                let Some(to) = parse_deck(&to) else {
                    return Ack::err("switch", "deck must be A or B");
                };
                let watermark = watermark_ms.unwrap_or(250);
                let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                match engine.mixer.try_switch(to, watermark) {
                    Ok(()) => Ack::ok("switch"),
                    Err(e) => Ack::err("switch", format!("{e:?}")),
                }
            }
            Command::Gain { deck, db } => {
                let Some(id) = parse_deck(&deck) else {
                    return Ack::err("gain", "deck must be A or B");
                };
                let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                engine.mixer.set_gain(id, 10f32.powf(db / 20.0));
                Ack::ok("gain")
            }
            Command::Render { from, to, ms, path, tail } => self.render(&from, &to, ms, &path, tail),
            Command::Status => Ack::ok("status"),
        }
    }

    fn deck_index(id: DeckId) -> usize {
        match id {
            DeckId::A => 0,
            DeckId::B => 1,
        }
    }

    fn stop_worker(&self, id: DeckId) {
        let mut workers = self.workers.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(worker) = workers[Self::deck_index(id)].take() {
            worker.stop.store(true, Ordering::SeqCst);
        }
    }

    fn load(&self, deck: &str, path: &str, gain_db: Option<f32>) -> Ack {
        let Some(id) = parse_deck(deck) else {
            return Ack::err("load", "deck must be A or B");
        };
        self.stop_worker(id);
        {
            let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            engine.mixer.clear(id);
        }

        let decoded = match decode_track(path) {
            Ok(track) => track,
            Err(e) => return Ack::err("load", e.to_string()),
        };
        if let Some(db) = gain_db.or(decoded.replaygain_db) {
            let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            engine.loudness.set_replaygain_db(Some(db));
        }
        let samples = Arc::new(decoded.samples);
        {
            let mut audio = self.deck_audio.lock().unwrap_or_else(|p| p.into_inner());
            audio[Self::deck_index(id)] = Some(samples.clone());
        }
        self.start_fill(id, samples, 0, "load")
    }

    fn seek(&self, deck: &str, position_sec: f32) -> Ack {
        let Some(id) = parse_deck(deck) else {
            return Ack::err("seek", "deck must be A or B");
        };
        if !position_sec.is_finite() || position_sec < 0.0 {
            return Ack::err("seek", "positionSec must be >= 0");
        }
        let samples = {
            let audio = self.deck_audio.lock().unwrap_or_else(|p| p.into_inner());
            audio[Self::deck_index(id)].clone()
        };
        let Some(samples) = samples else {
            return Ack::err("seek", "deck is not loaded");
        };
        let frame = ((position_sec as f64) * 48_000.0).round() as usize;
        let start = frame.saturating_mul(CHANNELS).min(samples.len());
        self.stop_worker(id);
        {
            let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            engine.mixer.clear(id);
        }
        self.start_fill(id, samples, start, "seek")
    }

    fn start_fill(&self, id: DeckId, samples: Arc<Vec<f32>>, start: usize, op: &str) -> Ack {
        let stop = Arc::new(AtomicBool::new(false));
        {
            let mut workers = self.workers.lock().unwrap_or_else(|p| p.into_inner());
            workers[Self::deck_index(id)] = Some(DeckWorker { stop: stop.clone() });
        }

        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
        let inner = self.inner.clone();
        let stop_flag = stop.clone();
        thread::spawn(move || {
            let mut offset = start.min(samples.len());
            let mut signaled = false;
            while offset < samples.len() {
                if stop_flag.load(Ordering::SeqCst) {
                    return;
                }
                let wrote = {
                    let mut engine = inner.lock().unwrap_or_else(|p| p.into_inner());
                    engine.mixer.try_push(id, &samples[offset..])
                };
                if wrote == 0 {
                    thread::sleep(Duration::from_millis(2));
                    continue;
                }
                offset += wrote;
                if !signaled {
                    let ready = {
                        let engine = inner.lock().unwrap_or_else(|p| p.into_inner());
                        engine.mixer.watermark_frames(id)
                            >= LOAD_READY_FRAMES.min((samples.len() - start.min(samples.len())) / CHANNELS)
                            || offset >= samples.len()
                    };
                    if ready {
                        let _ = ready_tx.send(Ok(()));
                        signaled = true;
                    }
                }
            }
            if !signaled {
                let _ = ready_tx.send(Ok(()));
            }
        });

        match ready_rx.recv_timeout(Duration::from_secs(8)) {
            Ok(Ok(())) => Ack::ok(op),
            Ok(Err(e)) => Ack::err(op, e),
            Err(_) => Ack::err(op, "decoder thread timed out"),
        }
    }

    fn render(&self, from: &str, to: &str, ms: u32, path: &str, tail: bool) -> Ack {
        let (Some(from_id), Some(to_id)) = (parse_deck(from), parse_deck(to)) else {
            return Ack::err("render", "deck must be A or B");
        };
        if ms == 0 || ms > 15_000 {
            return Ack::err("render", "ms must be between 1 and 15000");
        }
        if path.is_empty() {
            return Ack::err("render", "path is required");
        }
        {
            let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            engine.playing = false;
        }
        let need = ((48_000u64 * ms as u64) / 1000) as usize;
        if !self.wait_frames(from_id, need) || !self.wait_frames(to_id, need) {
            return Ack::err("render", "deck audio was not ready");
        }
        let tail_samples = if tail {
            let audio = self.deck_audio.lock().unwrap_or_else(|p| p.into_inner());
            audio[Self::deck_index(to_id)].clone()
        } else {
            None
        };
        let mut pcm = Vec::with_capacity(need * CHANNELS);
        {
            let mut engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            if engine.mixer.start_crossfade(from_id, to_id, ms).is_err() {
                return Ack::err("render", "unable to start crossfade");
            }
            let mut left = need;
            while left > 0 {
                let frames = left.min(MIX_FRAMES);
                let mut chunk = vec![0.0f32; frames * CHANNELS];
                engine.mixer.mix_into(&mut chunk);
                engine.loudness.process_in_place(&mut chunk);
                pcm.extend_from_slice(&chunk);
                left -= frames;
            }
            if let Some(samples) = tail_samples {
                let mut offset = (need * CHANNELS).min(samples.len());
                while offset < samples.len() {
                    let end = (offset + MIX_FRAMES * CHANNELS).min(samples.len());
                    let mut chunk = samples[offset..end].to_vec();
                    engine.loudness.process_in_place(&mut chunk);
                    pcm.extend_from_slice(&chunk);
                    offset = end;
                }
            }
        }
        if let Err(e) = write_pcm16_wav(path, &pcm) {
            return Ack::err("render", e);
        }
        Ack::ok_path("render", path)
    }

    fn wait_frames(&self, id: DeckId, need: usize) -> bool {
        let deadline = std::time::Instant::now() + Duration::from_secs(4);
        let mut last = 0usize;
        let mut stable_since = std::time::Instant::now();
        while std::time::Instant::now() < deadline {
            let have = {
                let engine = self.inner.lock().unwrap_or_else(|p| p.into_inner());
                engine.mixer.watermark_frames(id)
            };
            if have >= need {
                return true;
            }
            if have != last {
                last = have;
                stable_since = std::time::Instant::now();
            } else if have > 0 && stable_since.elapsed() >= Duration::from_millis(250) {
                return true;
            }
            thread::sleep(Duration::from_millis(10));
        }
        false
    }
}

fn write_pcm16_wav(path: &str, samples: &[f32]) -> Result<(), String> {
    let data_len = (samples.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&48_000u32.to_le_bytes());
    out.extend_from_slice(&(48_000u32 * 4).to_le_bytes());
    out.extend_from_slice(&4u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for sample in samples {
        let clipped = sample.clamp(-1.0, 1.0);
        let value = (clipped * 32767.0).round() as i16;
        out.extend_from_slice(&value.to_le_bytes());
    }
    std::fs::write(path, out).map_err(|e| e.to_string())
}

pub fn wav_stream_header() -> Vec<u8> {
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&0xffff_ffffu32.to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&3u16.to_le_bytes()); // IEEE float
    h.extend_from_slice(&2u16.to_le_bytes());
    h.extend_from_slice(&48_000u32.to_le_bytes());
    h.extend_from_slice(&(48_000u32 * 8).to_le_bytes());
    h.extend_from_slice(&8u16.to_le_bytes());
    h.extend_from_slice(&32u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&0xffff_ffffu32.to_le_bytes());
    h
}
