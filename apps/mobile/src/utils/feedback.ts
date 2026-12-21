import { Platform } from 'react-native';
import { useSettingsStore } from '../store/settingsStore';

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
  | 'matchReveal'
  | 'ventClank'
  | 'emergencyAlarm'
  | 'shardScan';

export type AmbientMood = 'OFF' | 'CALM' | 'TENSION';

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
  ventClank: require('../../assets/sfx/ventClank.wav'),
  emergencyAlarm: require('../../assets/sfx/emergencyAlarm.wav'),
  shardScan: require('../../assets/sfx/shardScan.wav'),
};

const NATIVE_AMBIENT_SOURCES = {
  CALM: require('../../assets/sfx/ambientCalm.wav'),
  TENSION: require('../../assets/sfx/ambientTension.wav'),
} as const;

let audioCtx: AudioContext | null = null;
let lastFootstepMs = 0;
let nativeAudioModeConfigured = false;
let nativePlayers = new Map<
  SoundCue,
  { seekTo?: (s: number) => Promise<void>; play: () => void; volume?: number }
>();
let activeAmbientMood: AmbientMood = 'OFF';
let ambientGen = 0;
let webAmbientOsc: OscillatorNode | null = null;
let webAmbientGain: GainNode | null = null;
let nativeAmbientPlayer: {
  loop?: boolean;
  volume?: number;
  play: () => void;
  pause: () => void;
  remove?: () => void;
} | null = null;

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

async function playNativeAudio(cue: SoundCue, volume = 1.0): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const ExpoAudio = await import('expo-audio');
    if (!nativeAudioModeConfigured && typeof ExpoAudio.setAudioModeAsync === 'function') {
      await ExpoAudio.setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      })
        .then(() => {
          nativeAudioModeConfigured = true;
        })
        .catch(() => {});
    }

    let player = nativePlayers.get(cue);
    if (!player && typeof ExpoAudio.createAudioPlayer === 'function') {
      const created = ExpoAudio.createAudioPlayer(NATIVE_SFX_SOURCES[cue]);
      player = created as {
        seekTo?: (s: number) => Promise<void>;
        play: () => void;
        volume?: number;
      };
      nativePlayers.set(cue, player);
    }
    if (player) {
      if ('volume' in player) {
        player.volume = Math.max(0, Math.min(1, volume));
      }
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
  const level = useSettingsStore.getState().hapticsLevel;
  if (level === 'OFF') return;
  try {
    const Haptics = await import('expo-haptics');
    switch (cue) {
      case 'footstep':
        if (level === 'STRONG') await Haptics.selectionAsync();
        break;
      case 'tapMove':
      case 'cluePin':
      case 'chatPing':
        await Haptics.impactAsync(
          level === 'STRONG'
            ? Haptics.ImpactFeedbackStyle.Medium
            : Haptics.ImpactFeedbackStyle.Light
        );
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
      case 'emergencyAlarm':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case 'ventClank':
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        break;
      case 'shardScan':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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
export function playFeedback(cue: SoundCue, muted: boolean, volume = 1.0): void {
  if (muted) return;
  const s = useSettingsStore.getState();
  const vol = Math.max(0, Math.min(1, volume * s.masterVolume * s.sfxVolume));
  if (vol <= 0.02) return;

  if (Platform.OS !== 'web') {
    void playNativeAudio(cue, vol);
    if (vol >= 0.35) void triggerNativeHaptic(cue);
    return;
  }

  const ctx = getWebAudioContext();
  if (!ctx) return;

  switch (cue) {
    case 'tapMove':
      playTone(ctx, 420, 0.09, 'triangle', 0.06 * vol, 0);
      playTone(ctx, 640, 0.11, 'sine', 0.05 * vol, 0.06);
      break;
    case 'footstep':
      playTone(ctx, 115, 0.055, 'triangle', 0.028 * vol, 0);
      break;
    case 'missionSuccess':
      playTone(ctx, 523.25, 0.12, 'triangle', 0.08 * vol, 0);
      playTone(ctx, 659.25, 0.12, 'triangle', 0.08 * vol, 0.09);
      playTone(ctx, 783.99, 0.22, 'sine', 0.09 * vol, 0.18);
      break;
    case 'missionFail':
      playTone(ctx, 220, 0.13, 'sawtooth', 0.065 * vol, 0);
      playTone(ctx, 165, 0.16, 'sawtooth', 0.065 * vol, 0.11);
      break;
    case 'sabotageAlarm':
      playTone(ctx, 260, 0.18, 'sawtooth', 0.07 * vol, 0);
      playTone(ctx, 195, 0.24, 'sawtooth', 0.07 * vol, 0.19);
      break;
    case 'ventClank':
      playTone(ctx, 190, 0.1, 'square', 0.055 * vol, 0);
      playTone(ctx, 410, 0.14, 'sawtooth', 0.045 * vol, 0.05);
      break;
    case 'emergencyAlarm':
      playTone(ctx, 540, 0.22, 'sawtooth', 0.08 * vol, 0);
      playTone(ctx, 760, 0.22, 'sawtooth', 0.08 * vol, 0.22);
      playTone(ctx, 540, 0.22, 'sawtooth', 0.07 * vol, 0.44);
      break;
    case 'shardScan':
      playTone(ctx, 660, 0.14, 'sine', 0.07 * vol, 0);
      playTone(ctx, 990, 0.18, 'sine', 0.06 * vol, 0.09);
      break;
    case 'cluePin':
      playTone(ctx, 740, 0.09, 'sine', 0.06 * vol, 0);
      playTone(ctx, 980, 0.11, 'sine', 0.05 * vol, 0.05);
      break;
    case 'chatPing':
      playTone(ctx, 880, 0.07, 'sine', 0.035 * vol, 0);
      break;
    case 'voteCountdownTick':
      playTone(ctx, 600, 0.04, 'square', 0.025 * vol, 0);
      break;
    case 'voteLock':
      playTone(ctx, 320, 0.09, 'triangle', 0.09 * vol, 0);
      playTone(ctx, 480, 0.14, 'triangle', 0.08 * vol, 0.07);
      break;
    case 'matchReveal':
      playTone(ctx, 392, 0.2, 'triangle', 0.08 * vol, 0);
      playTone(ctx, 523.25, 0.2, 'triangle', 0.08 * vol, 0.12);
      playTone(ctx, 659.25, 0.35, 'sine', 0.09 * vol, 0.24);
      break;
  }
}

/**
 * Spatial distance-attenuated SFX helper:
 * Volume scales linearly from 1.0 (0m) down to 0.0 (beyond 14m).
 */
export function playSpatialFeedback(
  cue: SoundCue,
  distanceUnits: number,
  muted: boolean
): void {
  if (muted) return;
  const attenuation = Math.max(0, Math.min(1, 1 - distanceUnits / 14));
  if (attenuation <= 0.02) return;
  playFeedback(cue, false, attenuation);
}

/**
 * Adaptive ambient facility audio controller (CALM vs TENSION during sabotage / final voting).
 */
export function setAmbientMood(mood: AmbientMood, muted: boolean): void {
  const effective: AmbientMood = muted ? 'OFF' : mood;
  if (effective === activeAmbientMood) return;
  activeAmbientMood = effective;
  const gen = ++ambientGen;

  if (Platform.OS !== 'web') {
    void (async () => {
      try {
        nativeAmbientPlayer?.pause();
        nativeAmbientPlayer?.remove?.();
        nativeAmbientPlayer = null;
        if (effective === 'OFF') return;
        const ExpoAudio = await import('expo-audio');
        // Bail out if mood changed again while import was resolving
        if (gen !== ambientGen) return;
        if (typeof ExpoAudio.createAudioPlayer !== 'function') return;
        const created = ExpoAudio.createAudioPlayer(NATIVE_AMBIENT_SOURCES[effective]) as {
          loop?: boolean;
          volume?: number;
          play: () => void;
          pause: () => void;
          remove?: () => void;
        };
        const mVol = useSettingsStore.getState().masterVolume * useSettingsStore.getState().musicVolume;
        created.loop = true;
        created.volume = (effective === 'TENSION' ? 0.28 : 0.14) * mVol;
        created.play();
        nativeAmbientPlayer = created;
      } catch {
        // Safe no-op in runtimes without expo-audio
      }
    })();
    return;
  }

  // Web subtle synthesized ambient drone
  try {
    if (webAmbientOsc) {
      webAmbientOsc.stop();
      webAmbientOsc.disconnect();
      webAmbientOsc = null;
    }
    if (webAmbientGain) {
      webAmbientGain.disconnect();
      webAmbientGain = null;
    }
    if (effective === 'OFF') return;
    const ctx = getWebAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = effective === 'TENSION' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(effective === 'TENSION' ? 62 : 55, ctx.currentTime);
    gain.gain.setValueAtTime(effective === 'TENSION' ? 0.022 : 0.012, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    webAmbientOsc = osc;
    webAmbientGain = gain;
  } catch {
    // Graceful no-op if autoplay blocked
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
