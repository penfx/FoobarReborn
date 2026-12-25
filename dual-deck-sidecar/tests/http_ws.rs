use std::fs::File;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

fn bin() -> &'static str {
    env!("CARGO_BIN_EXE_amv-dual-deck")
}

fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

fn write_f32_wav(path: &PathBuf, samples: &[f32]) {
    let data_len = (samples.len() * 4) as u32;
    let mut f = File::create(path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data_len).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&3u16.to_le_bytes()).unwrap();
    f.write_all(&2u16.to_le_bytes()).unwrap();
    f.write_all(&48000u32.to_le_bytes()).unwrap();
    f.write_all(&(48000u32 * 8).to_le_bytes()).unwrap();
    f.write_all(&8u16.to_le_bytes()).unwrap();
    f.write_all(&32u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&data_len.to_le_bytes()).unwrap();
    for s in samples {
        f.write_all(&s.to_le_bytes()).unwrap();
    }
}

fn constant_stereo(frames: usize, value: f32) -> Vec<f32> {
    vec![value; frames * 2]
}

struct Sidecar {
    child: Child,
    port: u16,
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn spawn_sidecar() -> Sidecar {
    let mut child = Command::new(bin())
        .args(["--port", "0"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn sidecar");
    let stdout = child.stdout.take().expect("stdout");
    let mut reader = std::io::BufReader::new(stdout);
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut port = None;
    let mut line = String::new();
    while Instant::now() < deadline {
        line.clear();
        if std::io::BufRead::read_line(&mut reader, &mut line).unwrap_or(0) == 0 {
            thread::sleep(Duration::from_millis(20));
            continue;
        }
        if let Some(rest) = line.trim().strip_prefix("listening 127.0.0.1:") {
            port = rest.parse().ok();
            break;
        }
    }
    Sidecar {
        child,
        port: port.expect("sidecar printed listening port"),
    }
}

fn http_get(port: u16, path: &str) -> (u16, Vec<u8>) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut buf = Vec::new();
    stream.read_to_end(&mut buf).unwrap();
    let text = String::from_utf8_lossy(&buf);
    let status = text
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let body = http_body(&buf);
    (status, body)
}

fn http_body(raw: &[u8]) -> Vec<u8> {
    let Some(i) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
        return Vec::new();
    };
    let headers = String::from_utf8_lossy(&raw[..i]).to_ascii_lowercase();
    let payload = &raw[i + 4..];
    if headers.contains("transfer-encoding: chunked") {
        dechunk(payload)
    } else {
        payload.to_vec()
    }
}

fn dechunk(mut payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let Some(line_end) = payload.windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_str = String::from_utf8_lossy(&payload[..line_end]);
        let size = usize::from_str_radix(size_str.trim(), 16).unwrap_or(0);
        payload = &payload[line_end + 2..];
        if size == 0 {
            break;
        }
        if payload.len() < size {
            out.extend_from_slice(payload);
            break;
        }
        out.extend_from_slice(&payload[..size]);
        payload = &payload[size..];
        if payload.starts_with(b"\r\n") {
            payload = &payload[2..];
        }
    }
    out
}

fn http_get_prefix(port: u16, path: &str, nbytes: usize) -> Vec<u8> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut buf = vec![0u8; nbytes + 512];
    let mut got = 0usize;
    let deadline = Instant::now() + Duration::from_secs(3);
    while got < nbytes && Instant::now() < deadline {
        match stream.read(&mut buf[got..]) {
            Ok(0) => break,
            Ok(n) => got += n,
            Err(_) => break,
        }
    }
    buf.truncate(got);
    buf
}

#[test]
fn health_reports_dual_deck() {
    let sidecar = spawn_sidecar();
    let (status, body) = http_get(sidecar.port, "/health");
    assert_eq!(status, 200);
    let v: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(v["ok"], true);
    assert_eq!(v["amv"], "dual-deck");
    assert_eq!(v["port"], sidecar.port);
}

#[test]
fn wav_stream_starts_with_riff_header() {
    let sidecar = spawn_sidecar();
    let raw = http_get_prefix(sidecar.port, "/stream/live.wav", 64);
    let body = http_body(&raw);
    assert!(body.starts_with(b"RIFF"), "wav body should start with RIFF");
}

fn pcm_mean_abs(port: u16) -> f32 {
    let raw = http_get_prefix(port, "/stream/live.pcm", 2048);
    let body = http_body(&raw);
    assert!(body.len() >= 64, "expected pcm samples");
    let mut sum = 0.0f32;
    let mut n = 0usize;
    for chunk in body.chunks_exact(4).take(32) {
        let v = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        sum += v.abs();
        n += 1;
    }
    sum / n as f32
}

fn ws_ack(ws: &mut tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>, op: &str) -> serde_json::Value {
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        let msg = ws.read().expect("ws ack");
        if let tungstenite::Message::Text(text) = msg {
            let v: serde_json::Value = serde_json::from_str(&text).unwrap();
            if v.get("type").and_then(|x| x.as_str()) == Some("telemetry") {
                continue;
            }
            if v.get("op").and_then(|x| x.as_str()) == Some(op) {
                return v;
            }
        }
    }
    panic!("missing ack for {op}");
}

#[test]
fn seek_starts_deck_from_requested_second() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("seek-a.wav");
    let mut samples = constant_stereo(48_000, 0.05);
    samples.extend(constant_stereo(48_000, 0.6));
    write_f32_wav(&path, &samples);

    let sidecar = spawn_sidecar();
    let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws", sidecar.port))
        .expect("ws connect");
    let send = |ws: &mut tungstenite::WebSocket<_>, v: serde_json::Value| {
        ws.send(tungstenite::Message::Text(v.to_string().into()))
            .unwrap();
    };
    send(&mut ws, serde_json::json!({"op":"load","deck":"A","path": path.to_string_lossy()}));
    assert_eq!(ws_ack(&mut ws, "load")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"switch","to":"A","watermarkMs":10}));
    assert_eq!(ws_ack(&mut ws, "switch")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"play"}));
    assert_eq!(ws_ack(&mut ws, "play")["ok"], true);
    let start_mean = pcm_mean_abs(sidecar.port);
    assert!(start_mean < 0.35, "unseeked start should be the quiet second, mean={start_mean}");

    send(&mut ws, serde_json::json!({"op":"pause"}));
    assert_eq!(ws_ack(&mut ws, "pause")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"seek","deck":"A","positionSec":1.0}));
    let seek_ack = ws_ack(&mut ws, "seek");
    assert_eq!(seek_ack["ok"], true, "seek ack={seek_ack}");
    send(&mut ws, serde_json::json!({"op":"play"}));
    assert_eq!(ws_ack(&mut ws, "play")["ok"], true);
    let seek_mean = pcm_mean_abs(sidecar.port);
    assert!(seek_mean > start_mean + 0.15, "seek should land in the loud second, start={start_mean} seek={seek_mean}");
}

#[test]
fn dual_deck_wav_alias_matches_stream_wav_header() {
    let sidecar = spawn_sidecar();
    let stream = http_body(&http_get_prefix(sidecar.port, "/stream/live.wav", 64));
    let alias = http_body(&http_get_prefix(sidecar.port, "/dual-deck/live.wav", 64));
    assert!(stream.starts_with(b"RIFF"));
    assert_eq!(&alias[..12], &stream[..12]);
}

#[test]
fn websocket_load_play_crossfade_and_telemetry() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let a = fixture_dir().join("deck-a.wav");
    let b = fixture_dir().join("deck-b.wav");
    write_f32_wav(&a, &constant_stereo(48_000, 0.4));
    write_f32_wav(&b, &constant_stereo(48_000, 0.2));

    let sidecar = spawn_sidecar();
    let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws", sidecar.port))
        .expect("ws connect");

    let send = |ws: &mut tungstenite::WebSocket<_>, v: serde_json::Value| {
        ws.send(tungstenite::Message::Text(v.to_string().into()))
            .unwrap();
        loop {
            match ws.read().unwrap() {
                tungstenite::Message::Text(t) => {
                    let parsed: serde_json::Value = serde_json::from_str(&t).unwrap();
                    if parsed.get("ok").is_some() {
                        break parsed;
                    }
                }
                other => panic!("unexpected {other:?}"),
            }
        }
    };

    let load_a = send(
        &mut ws,
        serde_json::json!({"op":"load","deck":"A","path": a.to_string_lossy()}),
    );
    assert_eq!(load_a["ok"], true);
    let load_b = send(
        &mut ws,
        serde_json::json!({"op":"load","deck":"B","path": b.to_string_lossy()}),
    );
    assert_eq!(load_b["ok"], true);
    let play = send(&mut ws, serde_json::json!({"op":"play"}));
    assert_eq!(play["ok"], true);

    thread::sleep(Duration::from_millis(150));
    let pcm = http_get_prefix(sidecar.port, "/stream/live.pcm", 4096);
    let samples = http_body(&pcm);
    assert!(samples.len() >= 64);
    let mut nonzero = false;
    for chunk in samples.chunks_exact(4) {
        let s = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        if s.abs() > 1e-4 {
            nonzero = true;
            break;
        }
    }
    assert!(nonzero, "PCM stream should contain mixed audio after play");

    let fade = send(
        &mut ws,
        serde_json::json!({"op":"crossfade","from":"A","to":"B","ms":80}),
    );
    assert_eq!(fade["ok"], true);
    thread::sleep(Duration::from_millis(120));
    let switched = send(
        &mut ws,
        serde_json::json!({"op":"switch","to":"B","watermarkMs":10}),
    );
    assert_eq!(switched["ok"], true);

    let deadline = Instant::now() + Duration::from_secs(2);
    let mut saw_telemetry = false;
    if let tungstenite::stream::MaybeTlsStream::Plain(stream) = ws.get_mut() {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    }
    while Instant::now() < deadline {
        match ws.read() {
            Ok(tungstenite::Message::Text(t)) => {
                let v: serde_json::Value = serde_json::from_str(&t).unwrap();
                if v["type"] == "telemetry" {
                    assert!(v.get("watermarkA").is_some());
                    assert!(v.get("watermarkB").is_some());
                    assert!(v.get("underruns").is_some());
                    saw_telemetry = true;
                    break;
                }
            }
            _ => {}
        }
    }
    assert!(saw_telemetry, "expected telemetry with watermarks and underruns");
}

#[test]
fn load_accepts_track_longer_than_ring_capacity() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("deck-long.wav");
    write_f32_wav(&path, &constant_stereo(48_000 * 10, 0.35));

    let sidecar = spawn_sidecar();
    let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws", sidecar.port))
        .expect("ws connect");
    ws.send(tungstenite::Message::Text(
        serde_json::json!({"op":"load","deck":"A","path": path.to_string_lossy()})
            .to_string()
            .into(),
    ))
    .unwrap();
    let ack = loop {
        match ws.read().unwrap() {
            tungstenite::Message::Text(t) => {
                let parsed: serde_json::Value = serde_json::from_str(&t).unwrap();
                if parsed.get("ok").is_some() {
                    break parsed;
                }
            }
            other => panic!("unexpected {other:?}"),
        }
    };
    assert_eq!(ack["ok"], true, "10s track must load via decoder thread: {ack}");
}

#[test]
fn render_writes_finite_pcm16_wav_foobar_can_open() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let a = fixture_dir().join("render-a.wav");
    let b = fixture_dir().join("render-b.wav");
    let out = fixture_dir().join("render-mix.wav");
    write_f32_wav(&a, &constant_stereo(48_000, 0.4));
    write_f32_wav(&b, &constant_stereo(48_000, 0.2));

    let sidecar = spawn_sidecar();
    let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws", sidecar.port))
        .expect("ws connect");
    let send = |ws: &mut tungstenite::WebSocket<_>, v: serde_json::Value| {
        ws.send(tungstenite::Message::Text(v.to_string().into()))
            .unwrap();
    };
    send(&mut ws, serde_json::json!({"op":"load","deck":"A","path": a.to_string_lossy()}));
    assert_eq!(ws_ack(&mut ws, "load")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"load","deck":"B","path": b.to_string_lossy()}));
    assert_eq!(ws_ack(&mut ws, "load")["ok"], true);
    send(
        &mut ws,
        serde_json::json!({"op":"render","from":"A","to":"B","ms":200,"path": out.to_string_lossy()}),
    );
    let ack = ws_ack(&mut ws, "render");
    assert_eq!(ack["ok"], true, "render ack: {ack}");
    let bytes = std::fs::read(&out).expect("mix wav");
    assert!(bytes.starts_with(b"RIFF"));
    assert_eq!(&bytes[8..12], b"WAVE");
    assert_eq!(u16::from_le_bytes([bytes[20], bytes[21]]), 1, "PCM format");
    assert_eq!(u16::from_le_bytes([bytes[34], bytes[35]]), 16, "16-bit");
    let data_len = u32::from_le_bytes([bytes[40], bytes[41], bytes[42], bytes[43]]) as usize;
    assert_eq!(data_len, 48_000 * 200 / 1000 * 2 * 2);
    assert_eq!(bytes.len(), 44 + data_len);
}

#[test]
fn render_tail_keeps_playing_incoming_after_crossfade() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let a = fixture_dir().join("tail-a.wav");
    let b = fixture_dir().join("tail-b.wav");
    let out = fixture_dir().join("tail-mix.wav");
    write_f32_wav(&a, &constant_stereo(48_000, 0.4));
    write_f32_wav(&b, &constant_stereo(48_000, 0.2));

    let sidecar = spawn_sidecar();
    let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws", sidecar.port))
        .expect("ws connect");
    let send = |ws: &mut tungstenite::WebSocket<_>, v: serde_json::Value| {
        ws.send(tungstenite::Message::Text(v.to_string().into()))
            .unwrap();
    };
    send(&mut ws, serde_json::json!({"op":"load","deck":"A","path": a.to_string_lossy()}));
    assert_eq!(ws_ack(&mut ws, "load")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"load","deck":"B","path": b.to_string_lossy()}));
    assert_eq!(ws_ack(&mut ws, "load")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"seek","deck":"A","positionSec": 0.0}));
    assert_eq!(ws_ack(&mut ws, "seek")["ok"], true);
    send(&mut ws, serde_json::json!({"op":"seek","deck":"B","positionSec": 0.0}));
    assert_eq!(ws_ack(&mut ws, "seek")["ok"], true);
    send(
        &mut ws,
        serde_json::json!({"op":"render","from":"A","to":"B","ms":200,"path": out.to_string_lossy(),"tail": true}),
    );
    let ack = ws_ack(&mut ws, "render");
    assert_eq!(ack["ok"], true, "render ack: {ack}");
    let bytes = std::fs::read(&out).expect("tail wav");
    let data_len = u32::from_le_bytes([bytes[40], bytes[41], bytes[42], bytes[43]]) as usize;
    // Mix is 200 ms. Incoming is 1 s, so the file must continue through the rest of B.
    assert_eq!(data_len, 48_000 * 2 * 2);
}
