import { Platform } from 'react-native';
import { useSettingsStore } from '../store/settingsStore';

export interface VoiceClipPayload {
  audioBase64: string;
  mimeType: string;
  durationMs: number;
}

const MAX_CLIP_DURATION_MS = 12_000;
const MAX_BASE64_LEN = 155 * 1024;

let webStream: MediaStream | null = null;
let webRecorder: MediaRecorder | null = null;
let webChunks: Blob[] = [];
let recordStartedAtMs = 0;

interface NativeRecorderHandle {
  prepareToRecordAsync?: () => Promise<void>;
  record?: () => void;
  stop?: () => Promise<void>;
  uri?: string | null;
}

let nativeRecorder: NativeRecorderHandle | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return typeof btoa === 'function' ? btoa(binary) : '';
}

/**
 * Complete dual-platform Phone-Mic Voice Chat utility (Expo Go Android/iOS + Web):
 * - Web: navigator.mediaDevices.getUserMedia + MediaRecorder
 * - Native Android/iOS: expo-audio recording + modern expo-file-system File & Paths API
 *   (new File(uri).base64() to encode clips <= 160KB, and cache-file playback with cleanup)
 */
export async function startVoiceRecording(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return false;
      }
      webStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred =
        typeof MediaRecorder !== 'undefined' &&
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
      webChunks = [];
      webRecorder = new MediaRecorder(webStream, {
        mimeType: preferred,
        audioBitsPerSecond: 16_000,
      });
      webRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) webChunks.push(ev.data);
      };
      recordStartedAtMs = Date.now();
      webRecorder.start();
      return true;
    }

    // Native Android / iOS Expo Go via expo-audio
    const ExpoAudio = (await import('expo-audio')) as unknown as {
      requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean }>;
      setAudioModeAsync?: (opts: Record<string, unknown>) => Promise<void>;
      AudioModule?: { AudioRecorder?: new (opts: Record<string, unknown>) => NativeRecorderHandle };
      RecordingPresets?: { LOW_QUALITY?: Record<string, unknown> };
    };
    if (typeof ExpoAudio.requestRecordingPermissionsAsync === 'function') {
      const perm = await ExpoAudio.requestRecordingPermissionsAsync();
      if (!perm?.granted) return false;
    }
    if (typeof ExpoAudio.setAudioModeAsync === 'function') {
      await ExpoAudio.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      }).catch(() => {});
    }
    if (ExpoAudio.AudioModule?.AudioRecorder) {
      // Pass flattened platform-ready AAC/M4A options so Android records valid audio/m4a
      const recOpts =
        Platform.OS === 'android'
          ? {
              extension: '.m4a',
              sampleRate: 16000,
              numberOfChannels: 1,
              bitRate: 24000,
              outputFormat: 'mpeg4',
              audioEncoder: 'aac',
            }
          : {
              extension: '.m4a',
              sampleRate: 16000,
              numberOfChannels: 1,
              bitRate: 24000,
              audioQuality: 64,
              outputFormat: 'aac ',
            };
      const rec = new ExpoAudio.AudioModule.AudioRecorder(recOpts);
      await rec.prepareToRecordAsync?.();
      rec.record?.();
      nativeRecorder = rec;
    }
    recordStartedAtMs = Date.now();
    return true;
  } catch {
    return false;
  }
}

export async function stopVoiceRecording(): Promise<VoiceClipPayload | null> {
  const durationMs = Math.max(
    150,
    Math.min(MAX_CLIP_DURATION_MS, Date.now() - recordStartedAtMs)
  );
  try {
    if (Platform.OS === 'web' && webRecorder) {
      const rec = webRecorder;
      webRecorder = null;
      return await new Promise<VoiceClipPayload | null>((resolve) => {
        rec.onstop = async () => {
          try {
            const blob = new Blob(webChunks, { type: rec.mimeType || 'audio/webm' });
            webChunks = [];
            webStream?.getTracks().forEach((t) => t.stop());
            webStream = null;
            const buf = await blob.arrayBuffer();
            const b64 = arrayBufferToBase64(buf);
            if (!b64 || b64.length > MAX_BASE64_LEN || b64.length < 16) {
              resolve(null);
              return;
            }
            resolve({
              audioBase64: b64,
              mimeType: rec.mimeType || 'audio/webm',
              durationMs,
            });
          } catch {
            resolve(null);
          }
        };
        rec.stop();
      });
    }

    // Native Android / iOS stop + encode via modern expo-file-system File API
    if (nativeRecorder) {
      const rec = nativeRecorder;
      nativeRecorder = null;
      await rec.stop?.();
      // Restore playback-only audio mode after releasing microphone
      try {
        const ExpoAudio = await import('expo-audio');
        await ExpoAudio.setAudioModeAsync?.({
          allowsRecording: false,
          playsInSilentMode: true,
        }).catch(() => {});
      } catch {
        // Ignore audio mode reset failure
      }
      const uri = rec.uri;
      if (uri) {
        const fsMod = (await import('expo-file-system')) as unknown as {
          File?: new (u: string) => {
            base64: () => Promise<string>;
            delete?: () => void;
          };
        };
        if (fsMod.File) {
          const f = new fsMod.File(uri);
          const b64 = await f.base64();
          try {
            f.delete?.();
          } catch {
            // Ignore cleanup errors
          }
          if (b64 && b64.length >= 16 && b64.length <= MAX_BASE64_LEN) {
            return {
              audioBase64: b64,
              mimeType: 'audio/m4a',
              durationMs,
            };
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Plays an incoming voice transmission clip respecting global Deafen / Mute & voiceVolume.
 */
export function playVoiceClip(
  clip: { audioBase64: string; mimeType: string },
  mutedOrDeafened: boolean
): void {
  if (mutedOrDeafened) return;
  const s = useSettingsStore.getState();
  const vol = Math.max(0, Math.min(1, s.masterVolume * s.voiceVolume));
  if (vol <= 0.02) return;

  try {
    if (Platform.OS === 'web' && typeof Audio !== 'undefined') {
      const src = `data:${clip.mimeType};base64,${clip.audioBase64}`;
      const audio = new Audio(src);
      audio.volume = vol;
      void audio.play().catch(() => {});
      return;
    }

    void (async () => {
      try {
        const fsMod = (await import('expo-file-system')) as unknown as {
          File?: new (dir: unknown, name: string) => {
            uri: string;
            write: (data: string, opts?: { encoding?: string }) => Promise<void> | void;
            delete?: () => void;
          };
          Paths?: { cache?: unknown };
        };
        const ExpoAudio = await import('expo-audio');
        if (fsMod.File && fsMod.Paths?.cache && typeof ExpoAudio.createAudioPlayer === 'function') {
          const ext = clip.mimeType.includes('webm')
            ? 'webm'
            : clip.mimeType.includes('3gp')
            ? '3gp'
            : 'm4a';
          const tempFile = new fsMod.File(
            fsMod.Paths.cache,
            `voice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`
          );
          await tempFile.write(clip.audioBase64, { encoding: 'base64' });
          const p = ExpoAudio.createAudioPlayer({ uri: tempFile.uri }) as {
            volume?: number;
            play?: () => void;
            remove?: () => void;
          };
          if ('volume' in p) p.volume = vol;
          p.play?.();
          setTimeout(() => {
            try {
              p.remove?.();
            } catch {
              // Ignore player release failure
            }
            try {
              tempFile.delete?.();
            } catch {
              // Ignore temp delete failure
            }
          }, 15_000);
        }
      } catch {
        // Safe no-op if native runtime cannot decode stream URI
      }
    })();
  } catch {
    // Graceful no-op
  }
}
