use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Command {
    Load {
        deck: String,
        path: String,
        #[serde(default, rename = "gainDb")]
        gain_db: Option<f32>,
    },
    Play,
    Pause,
    Seek {
        deck: String,
        #[serde(rename = "positionSec")]
        position_sec: f32,
    },
    Crossfade {
        from: String,
        to: String,
        ms: u32,
    },
    Switch {
        to: String,
        #[serde(default, rename = "watermarkMs")]
        watermark_ms: Option<u32>,
    },
    Gain {
        deck: String,
        db: f32,
    },
    Render {
        from: String,
        to: String,
        ms: u32,
        path: String,
        #[serde(default)]
        tail: bool,
    },
    Status,
}

#[derive(Debug, Serialize)]
pub struct Ack {
    pub ok: bool,
    pub op: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

impl Ack {
    pub fn ok(op: &str) -> Self {
        Self {
            ok: true,
            op: op.to_string(),
            error: None,
            path: None,
        }
    }

    pub fn err(op: &str, error: impl Into<String>) -> Self {
        Self {
            ok: false,
            op: op.to_string(),
            error: Some(error.into()),
            path: None,
        }
    }

    pub fn ok_path(op: &str, path: impl Into<String>) -> Self {
        Self {
            ok: true,
            op: op.to_string(),
            error: None,
            path: Some(path.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Telemetry {
    #[serde(rename = "type")]
    pub kind: &'static str,
    #[serde(rename = "watermarkA")]
    pub watermark_a: usize,
    #[serde(rename = "watermarkB")]
    pub watermark_b: usize,
    pub underruns: u64,
    pub lufs: Option<f32>,
    pub crossfade: f32,
    pub active: String,
    pub playing: bool,
}

pub fn parse_deck(name: &str) -> Option<crate::mixer::DeckId> {
    match name {
        "A" | "a" => Some(crate::mixer::DeckId::A),
        "B" | "b" => Some(crate::mixer::DeckId::B),
        _ => None,
    }
}
