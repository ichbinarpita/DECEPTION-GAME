import { Platform } from 'react-native';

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

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return '';
}

/**
 * Dual-platform Phone-Mic Voice Chat utility (ZERO react-native-webrtc crash!):
 * - Web: navigator.mediaDevices.getUserMedia + MediaRecorder
 * - Android/iOS Expo Go: expo-audio recording permission & graceful fallback
 */
export async function startVoiceRecording(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return false;
      }
      webStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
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

    // Native Android / iOS Expo Go via expo-audio permission request
    const ExpoAudio = await import('expo-audio');
    if (typeof ExpoAudio.requestRecordingPermissionsAsync === 'function') {
      const perm = await ExpoAudio.requestRecordingPermissionsAsync();
      if (!perm?.granted) return false;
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
    return null;
  } catch {
    return null;
  }
}

/**
 * Plays an incoming voice transmission clip respecting global Deafen / Mute.
 */
export function playVoiceClip(
  clip: { audioBase64: string; mimeType: string },
  mutedOrDeafened: boolean
): void {
  if (mutedOrDeafened) return;
  try {
    if (Platform.OS === 'web' && typeof Audio !== 'undefined') {
      const src = `data:${clip.mimeType};base64,${clip.audioBase64}`;
      const audio = new Audio(src);
      audio.volume = 0.9;
      void audio.play().catch(() => {});
      return;
    }
    void (async () => {
      try {
        const ExpoAudio = await import('expo-audio');
        if (typeof ExpoAudio.createAudioPlayer === 'function') {
          const uri = `data:${clip.mimeType};base64,${clip.audioBase64}`;
          const p = ExpoAudio.createAudioPlayer({ uri }) as { play?: () => void };
          p.play?.();
        }
      } catch {
        // Safe no-op if native runtime cannot decode stream URI
      }
    })();
  } catch {
    // Graceful no-op
  }
}
