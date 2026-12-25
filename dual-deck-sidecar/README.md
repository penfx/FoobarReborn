# Dual-deck sidecar

Local PCM mixer for AppleMusicVinyl. Binds `127.0.0.1` only. Default port `47890`.

foobar remains the player. This process mixes Deck A and Deck B and exposes a live stream. Skin wiring is out of scope for this crate.

## Run

```bash
cd dual-deck-sidecar
cargo build --release
./target/release/amv-dual-deck --port 47890
```

`--port 0` binds an ephemeral port and prints `listening 127.0.0.1:<port>`.

## Streams

- `GET /health` → `{"ok":true,"amv":"dual-deck","port":47890}`
- `GET /stream/live.pcm` → interleaved stereo `f32le` at 48 kHz
- `GET /stream/live.wav` → IEEE float WAV header plus the same PCM
- `GET /dual-deck/live.wav` → cùng WAV live với `/stream/live.wav`
- Skin phát file mix local `/tmp/amv-dual-deck-mix.wav` do op `render` ghi ra, vì foobar2000 macOS không mở được WAV live HTTP.
- `GET /ws` → JSON control and telemetry

## WebSocket ops

```json
{"op":"load","deck":"A","path":"/path/to/track.flac"}
{"op":"load","deck":"B","path":"https://example/track.mp3"}
{"op":"play"}
{"op":"pause"}
{"op":"seek","deck":"A","positionSec":12.5}
{"op":"crossfade","from":"A","to":"B","ms":100}
{"op":"render","from":"A","to":"B","ms":5000,"path":"/tmp/amv-dual-deck-mix.wav"}
{"op":"switch","to":"B","watermarkMs":250}
{"op":"gain","deck":"A","db":-1.5}
{"op":"status"}
```

Local files decode with Symphonia and resample to 48 kHz stereo. `http://` and `https://` sources decode through ffmpeg.

`switch` starts only when the incoming deck holds at least `watermarkMs` of audio (default 250). Crossfade is equal-power (`cos` / `sin`). Output uses EBU R128 trim toward −18 LUFS, optional ReplayGain, one-pole gain smoothing, and a `tanh` limiter.

Telemetry is sent every 100 ms:

```json
{"type":"telemetry","watermarkA":12000,"watermarkB":12000,"underruns":0,"lufs":-18.1,"crossfade":0.0,"active":"A","playing":true}
```

## Tests

```bash
cargo test
```

## Benchmark

```bash
cargo build --release
python3 benches/compare_python.py --seconds 2
```

The harness prints peak RSS, CPU, underruns, and p99 chunk interval for the Rust sidecar and a small Python reference. numpy/psutil are optional.

## Out of scope

React/TypeScript WebView files, `src/` skin modules, OTA, and installers.
