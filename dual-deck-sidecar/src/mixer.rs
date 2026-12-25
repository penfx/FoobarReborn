use rtrb::{Consumer, Producer, RingBuffer};

pub const SAMPLE_RATE: u32 = 48_000;
pub const CHANNELS: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeckId {
    A,
    B,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SwitchError {
    Watermark { have_frames: usize, need_frames: usize },
}

#[derive(Debug, PartialEq, Eq)]
pub enum PushError {
    Full,
}

pub fn equal_power_gains(t: f32) -> (f32, f32) {
    let t = t.clamp(0.0, 1.0);
    let theta = t * std::f32::consts::FRAC_PI_2;
    (theta.cos(), theta.sin())
}

struct DeckRing {
    producer: Producer<f32>,
    consumer: Consumer<f32>,
}

impl DeckRing {
    fn with_frames(capacity_frames: usize) -> Self {
        let slots = capacity_frames.saturating_mul(CHANNELS).max(CHANNELS);
        let (producer, consumer) = RingBuffer::new(slots);
        Self { producer, consumer }
    }

    fn frames_available(&self) -> usize {
        self.consumer.slots() / CHANNELS
    }

    fn push(&mut self, samples: &[f32]) -> Result<(), PushError> {
        if samples.len() > self.producer.slots() {
            return Err(PushError::Full);
        }
        for sample in samples {
            if self.producer.push(*sample).is_err() {
                return Err(PushError::Full);
            }
        }
        Ok(())
    }

    fn pop_frame(&mut self) -> Option<(f32, f32)> {
        if self.consumer.slots() < CHANNELS {
            return None;
        }
        let left = self.consumer.pop().ok()?;
        let right = self.consumer.pop().ok()?;
        Some((left, right))
    }

    fn clear(&mut self) {
        while self.consumer.pop().is_ok() {}
    }
}

struct Crossfade {
    from: DeckId,
    to: DeckId,
    frames_total: usize,
    frames_done: usize,
}

pub struct Mixer {
    deck_a: DeckRing,
    deck_b: DeckRing,
    active: DeckId,
    crossfade: Option<Crossfade>,
    underruns: u64,
    gain_a: f32,
    gain_b: f32,
}

impl Mixer {
    pub fn new(capacity_frames: usize) -> Self {
        Self {
            deck_a: DeckRing::with_frames(capacity_frames),
            deck_b: DeckRing::with_frames(capacity_frames),
            active: DeckId::A,
            crossfade: None,
            underruns: 0,
            gain_a: 1.0,
            gain_b: 1.0,
        }
    }

    pub fn set_gain(&mut self, deck: DeckId, gain: f32) {
        let gain = gain.max(0.0);
        match deck {
            DeckId::A => self.gain_a = gain,
            DeckId::B => self.gain_b = gain,
        }
    }

    fn gain(&self, deck: DeckId) -> f32 {
        match deck {
            DeckId::A => self.gain_a,
            DeckId::B => self.gain_b,
        }
    }

    fn deck_mut(&mut self, deck: DeckId) -> &mut DeckRing {
        match deck {
            DeckId::A => &mut self.deck_a,
            DeckId::B => &mut self.deck_b,
        }
    }

    fn deck(&self, deck: DeckId) -> &DeckRing {
        match deck {
            DeckId::A => &self.deck_a,
            DeckId::B => &self.deck_b,
        }
    }

    pub fn push(&mut self, deck: DeckId, samples: &[f32]) -> Result<(), PushError> {
        self.deck_mut(deck).push(samples)
    }

    pub fn clear(&mut self, deck: DeckId) {
        self.deck_mut(deck).clear();
    }

    pub fn watermark_frames(&self, deck: DeckId) -> usize {
        self.deck(deck).frames_available()
    }

    pub fn underruns(&self) -> u64 {
        self.underruns
    }

    pub fn active_deck(&self) -> DeckId {
        self.active
    }

    pub fn crossfade_progress(&self) -> f32 {
        match self.crossfade.as_ref() {
            Some(fade) if fade.frames_total > 0 => {
                (fade.frames_done as f32 / fade.frames_total as f32).clamp(0.0, 1.0)
            }
            _ => 0.0,
        }
    }

    pub fn try_push(&mut self, deck: DeckId, samples: &[f32]) -> usize {
        let ring = self.deck_mut(deck);
        let mut written = 0usize;
        let frames = samples.len() / CHANNELS;
        for i in 0..frames {
            if ring.producer.slots() < CHANNELS {
                break;
            }
            let left = samples[i * CHANNELS];
            let right = samples[i * CHANNELS + 1];
            if ring.producer.push(left).is_err() || ring.producer.push(right).is_err() {
                break;
            }
            written += CHANNELS;
        }
        written
    }

    pub fn start_crossfade(
        &mut self,
        from: DeckId,
        to: DeckId,
        duration_ms: u32,
    ) -> Result<(), SwitchError> {
        let frames_total = ((SAMPLE_RATE as u64 * duration_ms as u64) / 1000) as usize;
        self.active = from;
        self.crossfade = Some(Crossfade {
            from,
            to,
            frames_total: frames_total.max(1),
            frames_done: 0,
        });
        Ok(())
    }

    pub fn try_switch(&mut self, to: DeckId, watermark_ms: u32) -> Result<(), SwitchError> {
        let need_frames = ((SAMPLE_RATE as u64 * watermark_ms as u64) / 1000) as usize;
        let have_frames = self.watermark_frames(to);
        if have_frames < need_frames {
            return Err(SwitchError::Watermark {
                have_frames,
                need_frames,
            });
        }
        self.crossfade = None;
        self.active = to;
        Ok(())
    }

    pub fn mix_into(&mut self, out: &mut [f32]) {
        let frames = out.len() / CHANNELS;
        for i in 0..frames {
            let (left, right) = self.mix_frame();
            out[i * CHANNELS] = left;
            out[i * CHANNELS + 1] = right;
        }
    }

    fn mix_frame(&mut self) -> (f32, f32) {
        if let Some(fade) = self.crossfade.as_ref() {
            let t = fade.frames_done as f32 / fade.frames_total as f32;
            let (gain_from, gain_to) = equal_power_gains(t);
            let from = fade.from;
            let to = fade.to;
            let from_s = self.pop_or_silence(from);
            let to_s = self.pop_or_silence(to);
            let mixed = (
                from_s.0 * gain_from + to_s.0 * gain_to,
                from_s.1 * gain_from + to_s.1 * gain_to,
            );
            if let Some(fade) = self.crossfade.as_mut() {
                fade.frames_done += 1;
                if fade.frames_done >= fade.frames_total {
                    self.active = fade.to;
                    self.crossfade = None;
                }
            }
            return mixed;
        }
        self.pop_or_silence(self.active)
    }

    fn pop_or_silence(&mut self, deck: DeckId) -> (f32, f32) {
        let gain = self.gain(deck);
        match self.deck_mut(deck).pop_frame() {
            Some(frame) => (frame.0 * gain, frame.1 * gain),
            None => {
                self.underruns += 1;
                (0.0, 0.0)
            }
        }
    }
}
