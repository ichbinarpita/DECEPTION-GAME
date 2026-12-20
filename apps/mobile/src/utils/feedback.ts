import { Platform } from 'react-native';

export type SoundCue =
  | 'tapMove'
  | 'footstep'
  | 'missionSuccess'
  | 'missionFail'
  | 'sabotageAlarm'
  | 'cluePin'
  | 'chatPing'
  | 'voteCountdownTick'
  | 'voteLock'
  | 'matchReveal';

const NATIVE_SFX_SOURCES: Record<SoundCue, number> = {
  tapMove: require('../../assets/sfx/tapMove.wav'),
  footstep: require('../../assets/sfx/footstep.wav'),
  missionSuccess: require('../../assets/sfx/missionSuccess.wav'),
  missionFail: require('../../assets/sfx/missionFail.wav'),
  sabotageAlarm: require('../../assets/sfx/sabotageAlarm.wav'),
  cluePin: require('../../assets/sfx/cluePin.wav'),
  chatPing: require('../../assets/sfx/chatPing.wav'),
  voteCountdownTick: require('../../assets/sfx/voteCountdownTick.wav'),
  voteLock: require('../../assets/sfx/voteLock.wav'),
  matchReveal: require('../../assets/sfx/matchReveal.wav'),
};

let audioCtx: AudioContext | null = null;
let lastFootstepMs = 0;
let nativeAudioModeConfigured = false;
let nativePlayers = new Map<SoundCue, { seekTo?: (s: number) => Promise<void>; play: () => void }>();

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delaySec = 0
): void {
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Graceful no-op if audio blocked by browser autoplay policy
  }
}

async function playNativeAudio(cue: SoundCue): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const ExpoAudio = await import('expo-audio');
    if (!nativeAudioModeConfigured && typeof ExpoAudio.setAudioModeAsync === 'function') {
      nativeAudioModeConfigured = true;
      await ExpoAudio.setAudioModeAsync({
        playsInSilentMode: false,
        shouldPlayInBackground: false,
      }).catch(() => {});
    }

    let player = nativePlayers.get(cue);
    if (!player && typeof ExpoAudio.createAudioPlayer === 'function') {
      const created = ExpoAudio.createAudioPlayer(NATIVE_SFX_SOURCES[cue]);
      player = created as { seekTo?: (s: number) => Promise<void>; play: () => void };
      nativePlayers.set(cue, player);
    }
    if (player) {
      if (typeof player.seekTo === 'function') {
        await player.seekTo(0).catch(() => {});
      }
      player.play();
    }
  } catch {
    // Graceful fallback if expo-audio unavailable in this runtime
  }
}

async function triggerNativeHaptic(cue: SoundCue): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const Haptics = await import('expo-haptics');
    switch (cue) {
      case 'footstep':
        await Haptics.selectionAsync();
        break;
      case 'tapMove':
      case 'cluePin':
      case 'chatPing':
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case 'voteLock':
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      case 'missionSuccess':
      case 'matchReveal':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case 'missionFail':
      case 'sabotageAlarm':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case 'voteCountdownTick':
        await Haptics.selectionAsync();
        break;
    }
  } catch {
    // Graceful fallback if expo-haptics unavailable on simulator/device
  }
}

/**
 * Dual-platform sci-fi Sound & Haptics engine:
 * - Web: zero-URL Web Audio API synth tones
 * - Android/iOS: bundled 16-bit PCM .wav SFX via expo-audio + expo-haptics
 */
export function playFeedback(cue: SoundCue, muted: boolean): void {
  if (muted) return;

  if (Platform.OS !== 'web') {
    void playNativeAudio(cue);
    void triggerNativeHaptic(cue);
    return;
  }

  const ctx = getWebAudioContext();
  if (!ctx) return;

  switch (cue) {
    case 'tapMove':
      playTone(ctx, 420, 0.09, 'triangle', 0.06, 0);
      playTone(ctx, 640, 0.11, 'sine', 0.05, 0.06);
      break;
    case 'footstep':
      playTone(ctx, 115, 0.055, 'triangle', 0.028, 0);
      break;
    case 'missionSuccess':
      playTone(ctx, 523.25, 0.12, 'triangle', 0.08, 0);
      playTone(ctx, 659.25, 0.12, 'triangle', 0.08, 0.09);
      playTone(ctx, 783.99, 0.22, 'sine', 0.09, 0.18);
      break;
    case 'missionFail':
      playTone(ctx, 220, 0.13, 'sawtooth', 0.065, 0);
      playTone(ctx, 165, 0.16, 'sawtooth', 0.065, 0.11);
      break;
    case 'sabotageAlarm':
      playTone(ctx, 260, 0.18, 'sawtooth', 0.07, 0);
      playTone(ctx, 195, 0.24, 'sawtooth', 0.07, 0.19);
      break;
    case 'cluePin':
      playTone(ctx, 740, 0.09, 'sine', 0.06, 0);
      playTone(ctx, 980, 0.11, 'sine', 0.05, 0.05);
      break;
    case 'chatPing':
      playTone(ctx, 880, 0.07, 'sine', 0.035, 0);
      break;
    case 'voteCountdownTick':
      playTone(ctx, 600, 0.04, 'square', 0.025, 0);
      break;
    case 'voteLock':
      playTone(ctx, 320, 0.09, 'triangle', 0.09, 0);
      playTone(ctx, 480, 0.14, 'triangle', 0.08, 0.07);
      break;
    case 'matchReveal':
      playTone(ctx, 392, 0.2, 'triangle', 0.08, 0);
      playTone(ctx, 523.25, 0.2, 'triangle', 0.08, 0.12);
      playTone(ctx, 659.25, 0.35, 'sine', 0.09, 0.24);
      break;
  }
}

/**
 * Throttled footstep cue (~every 330ms while walking in the 3D arena).
 */
export function playFootstep(muted: boolean): void {
  if (muted) return;
  const now = Date.now();
  if (now - lastFootstepMs < 330) return;
  lastFootstepMs = now;
  playFeedback('footstep', false);
}
