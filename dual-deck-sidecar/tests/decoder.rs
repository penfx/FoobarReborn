use amv_dual_deck::decoder::{decode_to_stereo_48k, ffmpeg_available};
use amv_dual_deck::mixer::{CHANNELS, SAMPLE_RATE};
use std::fs::File;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::thread;

fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

fn write_wav(path: &PathBuf, sample_rate: u32, channels: u16, frames: &[[f32; 2]]) {
    let mut pcm = Vec::with_capacity(frames.len() * channels as usize * 2);
    for frame in frames {
        for ch in 0..channels {
            let s = if channels == 1 { frame[0] } else { frame[ch as usize] };
            let q = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
            pcm.extend_from_slice(&q.to_le_bytes());
        }
    }
    let data_len = pcm.len() as u32;
    let byte_rate = sample_rate * channels as u32 * 2;
    let block_align = channels * 2;
    let mut f = File::create(path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data_len).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&1u16.to_le_bytes()).unwrap();
    f.write_all(&channels.to_le_bytes()).unwrap();
    f.write_all(&sample_rate.to_le_bytes()).unwrap();
    f.write_all(&byte_rate.to_le_bytes()).unwrap();
    f.write_all(&block_align.to_le_bytes()).unwrap();
    f.write_all(&16u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&data_len.to_le_bytes()).unwrap();
    f.write_all(&pcm).unwrap();
}

fn write_f32_wav(path: &PathBuf, sample_rate: u32, samples: &[f32]) {
    let data_len = (samples.len() * 4) as u32;
    let mut f = File::create(path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data_len).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&3u16.to_le_bytes()).unwrap(); // IEEE float
    f.write_all(&2u16.to_le_bytes()).unwrap();
    f.write_all(&sample_rate.to_le_bytes()).unwrap();
    f.write_all(&(sample_rate * 8).to_le_bytes()).unwrap();
    f.write_all(&8u16.to_le_bytes()).unwrap();
    f.write_all(&32u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&data_len.to_le_bytes()).unwrap();
    for s in samples {
        f.write_all(&s.to_le_bytes()).unwrap();
    }
}

#[test]
fn decode_48k_stereo_wav_matches_first_samples() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("tone-48k-stereo.wav");
    let samples = [0.25f32, -0.5, 0.125, 0.75, -0.25, 0.0];
    write_f32_wav(&path, SAMPLE_RATE, &samples);

    let decoded = decode_to_stereo_48k(path.to_str().unwrap()).expect("decode wav");
    assert!(decoded.len() >= samples.len());
    for (i, expected) in samples.iter().enumerate() {
        assert!(
            (decoded[i] - expected).abs() < 1e-5,
            "sample {i}: got {} expected {expected}",
            decoded[i]
        );
    }
}

#[test]
fn decode_mono_is_duplicated_to_stereo() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("tone-48k-mono.wav");
    write_wav(&path, SAMPLE_RATE, 1, &[[0.5, 0.0], [-0.25, 0.0], [0.125, 0.0]]);

    let decoded = decode_to_stereo_48k(path.to_str().unwrap()).expect("decode mono");
    assert_eq!(decoded.len() % CHANNELS, 0);
    assert!(decoded.len() >= 6);
    assert!((decoded[0] - decoded[1]).abs() < 1e-4);
    assert!((decoded[0] - 0.5).abs() < 2e-3);
}

#[test]
fn decode_44100_is_resampled_to_48k() {
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("tone-44k-stereo.wav");
    let src_frames = 4410; // 100 ms at 44.1 kHz
    let mut frames = Vec::with_capacity(src_frames);
    for i in 0..src_frames {
        let t = i as f32 / 44100.0;
        let s = (t * 440.0 * std::f32::consts::TAU).sin() * 0.4;
        frames.push([s, s]);
    }
    write_wav(&path, 44_100, 2, &frames);

    let decoded = decode_to_stereo_48k(path.to_str().unwrap()).expect("decode 44.1k");
    let out_frames = decoded.len() / CHANNELS;
    let expected = (src_frames as f32 * SAMPLE_RATE as f32 / 44100.0).round() as usize;
    let delta = out_frames.abs_diff(expected);
    assert!(
        delta <= 64,
        "resampled frames {out_frames} expected ~{expected}"
    );
}

#[test]
fn decode_http_url_via_ffmpeg_when_available() {
    if !ffmpeg_available() {
        eprintln!("skip: ffmpeg not found");
        return;
    }
    std::fs::create_dir_all(fixture_dir()).unwrap();
    let path = fixture_dir().join("tone-http.wav");
    let samples = [0.3f32, -0.3, 0.1, -0.1];
    write_f32_wav(&path, SAMPLE_RATE, &samples);
    let bytes = std::fs::read(&path).unwrap();

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: audio/wav\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                bytes.len()
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&bytes);
        }
    });

    let url = format!("http://127.0.0.1:{port}/tone.wav");
    let decoded = decode_to_stereo_48k(&url).expect("decode http");
    assert!(decoded.len() >= samples.len());
    assert!((decoded[0] - 0.3).abs() < 2e-2);
}
