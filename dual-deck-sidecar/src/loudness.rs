use crate::mixer::{CHANNELS, SAMPLE_RATE};
use ebur128::{EbuR128, Mode};

pub const TARGET_LUFS: f32 = -18.0;
const SMOOTH_ALPHA: f32 = 0.01;

pub fn measure_lufs(samples: &[f32]) -> Option<f32> {
    if samples.len() < CHANNELS {
        return None;
    }
    let mut meter = EbuR128::new(CHANNELS as u32, SAMPLE_RATE, Mode::I | Mode::M).ok()?;
    meter.add_frames_f32(samples).ok()?;
    let integrated = meter.loudness_global().ok().map(|v| v as f32);
    if let Some(v) = integrated {
        if v.is_finite() {
            return Some(v);
        }
    }
    meter.loudness_momentary().ok().map(|v| v as f32).filter(|v| v.is_finite())
}

pub struct LoudnessProcessor {
    enabled: bool,
    replaygain_db: Option<f32>,
    manual_gain: f32,
    current_gain: f32,
    meter: Option<EbuR128>,
}

impl LoudnessProcessor {
    pub fn new() -> Self {
        Self {
            enabled: true,
            replaygain_db: None,
            manual_gain: 1.0,
            current_gain: 1.0,
            meter: EbuR128::new(CHANNELS as u32, SAMPLE_RATE, Mode::I | Mode::M).ok(),
        }
    }

    pub fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
    }

    pub fn set_replaygain_db(&mut self, gain_db: Option<f32>) {
        self.replaygain_db = gain_db;
    }

    pub fn set_manual_gain(&mut self, gain: f32) {
        self.manual_gain = gain.max(0.0);
    }

    pub fn current_gain(&self) -> f32 {
        self.current_gain
    }

    pub fn process_in_place(&mut self, samples: &mut [f32]) {
        let rg = self
            .replaygain_db
            .map(db_to_gain)
            .unwrap_or(1.0);
        if (rg - 1.0).abs() > f32::EPSILON {
            for s in samples.iter_mut() {
                *s *= rg;
            }
        }

        let mut desired = self.manual_gain;
        if self.enabled {
            if let Some(meter) = self.meter.as_mut() {
                let _ = meter.add_frames_f32(samples);
                if let Some(lufs) = current_lufs(meter) {
                    desired *= db_to_gain(TARGET_LUFS - lufs);
                }
            }
        }

        for frame in samples.chunks_exact_mut(CHANNELS) {
            self.current_gain += SMOOTH_ALPHA * (desired - self.current_gain);
            for s in frame.iter_mut() {
                *s = (*s * self.current_gain).tanh();
            }
        }
    }
}

impl Default for LoudnessProcessor {
    fn default() -> Self {
        Self::new()
    }
}

fn current_lufs(meter: &EbuR128) -> Option<f32> {
    if let Ok(v) = meter.loudness_global() {
        if v.is_finite() {
            return Some(v as f32);
        }
    }
    meter
        .loudness_momentary()
        .ok()
        .map(|v| v as f32)
        .filter(|v| v.is_finite())
}

fn db_to_gain(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}

pub fn parse_replaygain_db(raw: &str) -> Option<f32> {
    let trimmed = raw.trim();
    let number = trimmed
        .strip_suffix("dB")
        .or_else(|| trimmed.strip_suffix("db"))
        .or_else(|| trimmed.strip_suffix("DB"))
        .unwrap_or(trimmed)
        .trim();
    number.parse::<f32>().ok().filter(|v| v.is_finite())
}
