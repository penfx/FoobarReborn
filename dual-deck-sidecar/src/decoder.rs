use crate::mixer::{CHANNELS, SAMPLE_RATE};
use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{
    Async, FixedAsync, Resampler, SincInterpolationParameters, SincInterpolationType, WindowFunction,
};
use std::fs::File;
use std::path::Path;
use std::process::{Command, Stdio};
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, StandardTag};

#[derive(Debug)]
pub enum DecodeError {
    Io(String),
    Probe(String),
    Decode(String),
    Resample(String),
    Ffmpeg(String),
}

impl std::fmt::Display for DecodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DecodeError::Io(m)
            | DecodeError::Probe(m)
            | DecodeError::Decode(m)
            | DecodeError::Resample(m)
            | DecodeError::Ffmpeg(m) => write!(f, "{m}"),
        }
    }
}

impl std::error::Error for DecodeError {}

pub fn ffmpeg_available() -> bool {
    ffmpeg_bin().is_some()
}

fn ffmpeg_bin() -> Option<String> {
    const CANDIDATES: [&str; 4] = [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
        "ffmpeg",
    ];
    for cand in CANDIDATES {
        if cand == "ffmpeg" {
            if Command::new(cand)
                .arg("-version")
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            {
                return Some(cand.to_string());
            }
            continue;
        }
        if Path::new(cand).is_file() {
            return Some(cand.to_string());
        }
    }
    None
}

pub struct DecodedTrack {
    pub samples: Vec<f32>,
    pub replaygain_db: Option<f32>,
}

pub fn decode_to_stereo_48k(source: &str) -> Result<Vec<f32>, DecodeError> {
    Ok(decode_track(source)?.samples)
}

pub fn decode_track(source: &str) -> Result<DecodedTrack, DecodeError> {
    if source.starts_with("http://") || source.starts_with("https://") {
        return Ok(DecodedTrack {
            samples: decode_url_ffmpeg(source)?,
            replaygain_db: None,
        });
    }
    decode_file_symphonia(source)
}

fn decode_url_ffmpeg(url: &str) -> Result<Vec<f32>, DecodeError> {
    let bin = ffmpeg_bin().ok_or_else(|| DecodeError::Ffmpeg("ffmpeg not found".into()))?;
    let output = Command::new(bin)
        .args([
            "-v", "error", "-nostdin", "-i", url, "-vn", "-f", "f32le", "-ac", "2", "-ar", "48000",
            "-",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| DecodeError::Ffmpeg(e.to_string()))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(DecodeError::Ffmpeg(if err.is_empty() {
            "ffmpeg decode failed".into()
        } else {
            err
        }));
    }
    bytes_to_f32le(&output.stdout)
}

fn bytes_to_f32le(bytes: &[u8]) -> Result<Vec<f32>, DecodeError> {
    if bytes.len() % 4 != 0 {
        return Err(DecodeError::Ffmpeg(
            "ffmpeg output is not aligned f32le".into(),
        ));
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        out.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(out)
}

fn decode_file_symphonia(path: &str) -> Result<DecodedTrack, DecodeError> {
    let file = File::open(path).map_err(|e| DecodeError::Io(e.to_string()))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = Path::new(path).extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| DecodeError::Probe(e.to_string()))?;
    let replaygain_db = read_replaygain_db(&mut format);
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| DecodeError::Probe("no audio track".into()))?;
    let track_id = track.id;
    let audio_params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| DecodeError::Probe("missing audio codec params".into()))?
        .clone();
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&audio_params, &AudioDecoderOptions::default())
        .map_err(|e| DecodeError::Decode(e.to_string()))?;
    let src_rate = audio_params
        .sample_rate
        .ok_or_else(|| DecodeError::Decode("missing sample rate".into()))?;
    let mut src_channels = audio_params.channels.as_ref().map(|c| c.count()).unwrap_or(0);
    let mut interleaved: Vec<f32> = Vec::new();
    let mut trim_start_frames = 0usize;

    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(e) => return Err(DecodeError::Decode(e.to_string())),
        };
        if packet.track_id != track_id {
            continue;
        }
        trim_start_frames = trim_start_frames.saturating_add(packet.trim_start.get() as usize);
        match decoder.decode(&packet) {
            Ok(buf) => {
                if src_channels == 0 {
                    src_channels = buf.spec().channels().count();
                }
                let mut chunk = Vec::new();
                buf.copy_to_vec_interleaved(&mut chunk);
                interleaved.extend_from_slice(&chunk);
            }
            Err(SymphoniaError::IoError(_)) | Err(SymphoniaError::DecodeError(_)) => continue,
            Err(e) => return Err(DecodeError::Decode(e.to_string())),
        }
    }

    if src_channels == 0 {
        return Err(DecodeError::Decode("decoded zero channels".into()));
    }
    if trim_start_frames > 0 {
        let drop = trim_start_frames.saturating_mul(src_channels);
        if drop < interleaved.len() {
            interleaved.drain(..drop);
        } else {
            interleaved.clear();
        }
    }

    let stereo = to_stereo(&interleaved, src_channels);
    let samples = if src_rate == SAMPLE_RATE {
        stereo
    } else {
        resample_stereo(&stereo, src_rate, SAMPLE_RATE)?
    };
    Ok(DecodedTrack {
        samples,
        replaygain_db,
    })
}

fn read_replaygain_db(format: &mut Box<dyn FormatReader>) -> Option<f32> {
    let mut meta = format.metadata();
    meta.skip_to_latest();
    let rev = meta.current()?;
    for tag in &rev.media.tags {
        if let Some(StandardTag::ReplayGainTrackGain(v)) = tag.std.as_ref() {
            if let Some(db) = crate::loudness::parse_replaygain_db(v) {
                return Some(db);
            }
        }
        let key = tag.raw.key.to_ascii_uppercase();
        if key.contains("REPLAYGAIN_TRACK_GAIN") {
            let raw = match &tag.raw.value {
                symphonia::core::meta::RawValue::String(v) => v.to_string(),
                other => format!("{other:?}"),
            };
            if let Some(db) = crate::loudness::parse_replaygain_db(&raw) {
                return Some(db);
            }
        }
    }
    None
}

fn to_stereo(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels == 0 {
        return Vec::new();
    }
    let frames = interleaved.len() / channels;
    let mut out = Vec::with_capacity(frames * CHANNELS);
    for i in 0..frames {
        let base = i * channels;
        let left = interleaved[base];
        let right = if channels == 1 {
            left
        } else {
            interleaved[base + 1]
        };
        out.push(left);
        out.push(right);
    }
    out
}

fn resample_stereo(input: &[f32], src_rate: u32, dst_rate: u32) -> Result<Vec<f32>, DecodeError> {
    if input.is_empty() {
        return Ok(Vec::new());
    }
    let frames = input.len() / CHANNELS;
    let adapter = InterleavedSlice::new(input, CHANNELS, frames)
        .map_err(|e| DecodeError::Resample(format!("{e:?}")))?;
    let params = SincInterpolationParameters {
        sinc_len: 128,
        f_cutoff: Some(0.95),
        interpolation: SincInterpolationType::Linear,
        oversampling_factor: 128,
        window: WindowFunction::BlackmanHarris2,
    };
    let mut resampler = Async::<f32>::new_sinc(
        dst_rate as f64 / src_rate as f64,
        1.1,
        &params,
        1024,
        CHANNELS,
        FixedAsync::Input,
    )
    .map_err(|e| DecodeError::Resample(e.to_string()))?;
    let output = resampler
        .process_all(&adapter, frames, None)
        .map_err(|e| DecodeError::Resample(e.to_string()))?;
    Ok(output.take_data())
}

/// Decode a source and deliver interleaved stereo 48 kHz chunks.
pub fn decode_into_ring_chunks(
    source: &str,
    mut on_chunk: impl FnMut(&[f32]) -> Result<(), DecodeError>,
) -> Result<(), DecodeError> {
    let samples = decode_to_stereo_48k(source)?;
    const CHUNK: usize = 2048;
    let mut i = 0usize;
    while i < samples.len() {
        let end = (i + CHUNK).min(samples.len());
        on_chunk(&samples[i..end])?;
        i = end;
    }
    Ok(())
}

// Keep FormatReader in scope for next_packet / default_track.
#[allow(dead_code)]
fn _assert_format_reader(_: &dyn FormatReader) {}
