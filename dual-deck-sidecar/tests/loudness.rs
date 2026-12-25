use amv_dual_deck::loudness::{measure_lufs, parse_replaygain_db, LoudnessProcessor, TARGET_LUFS};
use amv_dual_deck::mixer::{CHANNELS, SAMPLE_RATE};

fn sine_stereo(frames: usize, amp: f32, hz: f32) -> Vec<f32> {
    let mut out = vec![0.0f32; frames * CHANNELS];
    for i in 0..frames {
        let s = (i as f32 / SAMPLE_RATE as f32 * hz * std::f32::consts::TAU).sin() * amp;
        out[i * CHANNELS] = s;
        out[i * CHANNELS + 1] = s;
    }
    out
}

#[test]
fn full_scale_sine_is_trimmed_toward_target_lufs() {
    let mut samples = sine_stereo(SAMPLE_RATE as usize, 0.9, 1000.0);
    let before = measure_lufs(&samples).expect("measure before");
    assert!(before > -8.0, "fixture should be loud, got {before}");

    let mut proc = LoudnessProcessor::new();
    proc.set_replaygain_db(None);
    proc.process_in_place(&mut samples);

    let after = measure_lufs(&samples).expect("measure after");
    assert!(
        (after - TARGET_LUFS).abs() < 2.5,
        "expected near {TARGET_LUFS} LUFS, got {after} (was {before})"
    );
}

#[test]
fn tanh_limiter_keeps_hot_burst_inside_unit_range() {
    let mut samples = vec![0.0f32; 256 * CHANNELS];
    for s in samples.iter_mut() {
        *s = 2.5;
    }
    let mut proc = LoudnessProcessor::new();
    proc.set_enabled(false);
    proc.process_in_place(&mut samples);
    assert!(samples.iter().all(|s| s.abs() < 1.0));
    assert!(samples.iter().any(|s| *s > 0.9));
}

#[test]
fn gain_changes_are_one_pole_smoothed() {
    let mut proc = LoudnessProcessor::new();
    proc.set_enabled(false);
    proc.set_manual_gain(1.0);
    let mut first = vec![1.0f32; 8 * CHANNELS];
    proc.process_in_place(&mut first);

    proc.set_manual_gain(0.1);
    let mut second = vec![1.0f32; 8 * CHANNELS];
    proc.process_in_place(&mut second);
    let jump = (second[0] - 0.1).abs();
    assert!(
        jump > 0.2,
        "one-pole smoother must not snap immediately to 0.1, got {}",
        second[0]
    );
    assert!(second[0] < first[0]);
}

#[test]
fn replaygain_is_applied_before_r128_trim() {
    let rms = |v: &[f32]| (v.iter().map(|s| s * s).sum::<f32>() / v.len() as f32).sqrt();

    let mut plain = sine_stereo(2048, 0.2, 1000.0);
    let mut boosted = plain.clone();
    let mut p1 = LoudnessProcessor::new();
    p1.set_enabled(false);
    p1.set_replaygain_db(None);
    p1.process_in_place(&mut plain);
    let mut p2 = LoudnessProcessor::new();
    p2.set_enabled(false);
    p2.set_replaygain_db(Some(6.0));
    p2.process_in_place(&mut boosted);
    assert!(
        rms(&boosted) > rms(&plain) * 1.5,
        "ReplayGain +6 dB must raise RMS before R128, ratio={}",
        rms(&boosted) / rms(&plain)
    );

    let mut after_plain = sine_stereo(SAMPLE_RATE as usize, 0.05, 1000.0);
    let mut after_rg = after_plain.clone();
    let mut a = LoudnessProcessor::new();
    a.set_replaygain_db(None);
    a.process_in_place(&mut after_plain);
    let mut b = LoudnessProcessor::new();
    b.set_replaygain_db(Some(6.0));
    b.process_in_place(&mut after_rg);
    let lufs_plain = measure_lufs(&after_plain).unwrap();
    let lufs_rg = measure_lufs(&after_rg).unwrap();
    assert!((lufs_plain - TARGET_LUFS).abs() < 3.0, "plain LUFS {lufs_plain}");
    assert!((lufs_rg - TARGET_LUFS).abs() < 3.0, "RG then R128 LUFS {lufs_rg}");
}

#[test]
fn parse_replaygain_track_gain_tag() {
    assert_eq!(parse_replaygain_db("-6.50 dB"), Some(-6.5));
    assert_eq!(parse_replaygain_db("+1.25dB"), Some(1.25));
    assert_eq!(parse_replaygain_db("  0.0 dB "), Some(0.0));
    assert_eq!(parse_replaygain_db("not-a-gain"), None);
}
