use amv_dual_deck::mixer::{equal_power_gains, DeckId, Mixer, SwitchError, CHANNELS, SAMPLE_RATE};

fn fill_constant(mixer: &mut Mixer, deck: DeckId, frames: usize, value: f32) {
    let mut samples = vec![0.0f32; frames * CHANNELS];
    for s in samples.iter_mut() {
        *s = value;
    }
    mixer.push(deck, &samples).expect("ring should accept fixture audio");
}

fn mix_frames(mixer: &mut Mixer, frames: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; frames * CHANNELS];
    mixer.mix_into(&mut out);
    out
}

#[test]
fn equal_power_gains_hold_unit_power() {
    for i in 0..=20 {
        let t = i as f32 / 20.0;
        let (a, b) = equal_power_gains(t);
        let power = a * a + b * b;
        assert!((power - 1.0).abs() < 1e-5, "t={t} power={power}");
    }
    let (a0, b0) = equal_power_gains(0.0);
    assert!((a0 - 1.0).abs() < 1e-6);
    assert!(b0.abs() < 1e-6);
    let (a1, b1) = equal_power_gains(1.0);
    assert!(a1.abs() < 1e-6);
    assert!((b1 - 1.0).abs() < 1e-6);
}

#[test]
fn crossfade_starts_on_outgoing_and_ends_on_incoming() {
    let mut mixer = Mixer::new(SAMPLE_RATE as usize);
    let fade_ms = 100u32;
    let fade_frames = (SAMPLE_RATE as usize * fade_ms as usize) / 1000;
    fill_constant(&mut mixer, DeckId::A, fade_frames + 8, 1.0);
    fill_constant(&mut mixer, DeckId::B, fade_frames + 8, 0.0);

    mixer
        .start_crossfade(DeckId::A, DeckId::B, fade_ms)
        .expect("both decks have audio");

    let out = mix_frames(&mut mixer, fade_frames);
    let first = out[0];
    let last = out[(fade_frames - 1) * CHANNELS];
    assert!((first - 1.0).abs() < 1e-5, "t=0 should equal deck A, got {first}");
    assert!(last.abs() < 2e-3, "t=end should equal deck B, got {last}");
}

#[test]
fn crossfade_midpoint_keeps_equal_power() {
    let mut mixer = Mixer::new(SAMPLE_RATE as usize);
    let fade_ms = 100u32;
    let fade_frames = (SAMPLE_RATE as usize * fade_ms as usize) / 1000;
    fill_constant(&mut mixer, DeckId::A, fade_frames + 8, 1.0);
    fill_constant(&mut mixer, DeckId::B, fade_frames + 8, 0.0);
    mixer.start_crossfade(DeckId::A, DeckId::B, fade_ms).unwrap();

    let out = mix_frames(&mut mixer, fade_frames);
    let mid = fade_frames / 2;
    let sample = out[mid * CHANNELS];
    let (gain_a, gain_b) = equal_power_gains(mid as f32 / fade_frames as f32);
    let expected = gain_a * 1.0 + gain_b * 0.0;
    assert!(
        (sample - expected).abs() < 2e-3,
        "mid sample {sample} expected {expected}"
    );
    assert!((gain_a * gain_a + gain_b * gain_b - 1.0).abs() < 1e-5);
}

#[test]
fn dry_incoming_deck_emits_silence_and_counts_underrun() {
    let mut mixer = Mixer::new(1024);
    fill_constant(&mut mixer, DeckId::A, 0, 1.0);
    let out = mix_frames(&mut mixer, 16);
    assert!(out.iter().all(|s| *s == 0.0));
    assert!(mixer.underruns() >= 16);
}

#[test]
fn switch_refuses_until_incoming_watermark_is_met() {
    let mut mixer = Mixer::new(SAMPLE_RATE as usize);
    let watermark_ms = 250u32;
    let watermark_frames = (SAMPLE_RATE as usize * watermark_ms as usize) / 1000;
    fill_constant(&mut mixer, DeckId::A, watermark_frames + 64, 1.0);
    fill_constant(&mut mixer, DeckId::B, 32, 0.25);

    let err = mixer
        .try_switch(DeckId::B, watermark_ms)
        .expect_err("incoming deck is below watermark");
    assert!(matches!(err, SwitchError::Watermark { .. }));

    let out = mix_frames(&mut mixer, 64);
    assert!(
        out.iter().all(|s| (*s - 1.0).abs() < 1e-5),
        "outgoing deck A must keep playing"
    );

    fill_constant(&mut mixer, DeckId::B, watermark_frames, 0.25);
    mixer
        .try_switch(DeckId::B, watermark_ms)
        .expect("watermark met");
    let switched = mix_frames(&mut mixer, 8);
    assert!(
        switched.iter().all(|s| (*s - 0.25).abs() < 1e-4),
        "after gated switch, output should be deck B"
    );
}

#[test]
fn crossfade_progress_advances_from_zero_to_one() {
    let mut mixer = Mixer::new(SAMPLE_RATE as usize);
    let fade_ms = 100u32;
    let fade_frames = (SAMPLE_RATE as usize * fade_ms as usize) / 1000;
    fill_constant(&mut mixer, DeckId::A, fade_frames + 8, 1.0);
    fill_constant(&mut mixer, DeckId::B, fade_frames + 8, 0.0);
    assert_eq!(mixer.crossfade_progress(), 0.0);
    mixer.start_crossfade(DeckId::A, DeckId::B, fade_ms).unwrap();
    let _ = mix_frames(&mut mixer, fade_frames / 2);
    let mid = mixer.crossfade_progress();
    assert!(mid > 0.4 && mid < 0.6, "mid progress {mid}");
    let _ = mix_frames(&mut mixer, fade_frames);
    assert_eq!(mixer.crossfade_progress(), 0.0);
}
