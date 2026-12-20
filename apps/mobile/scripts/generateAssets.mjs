import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '../assets');
const sfxDir = path.resolve(assetsDir, 'sfx');

fs.mkdirSync(sfxDir, { recursive: true });

// ---------------------------------------------------------------------------
// 1. 16-bit PCM WAV Synthesizer (zero external dependencies)
// ---------------------------------------------------------------------------
const SAMPLE_RATE = 22050;

function writeWav(filename, durationSec, sampleFn) {
  const numSamples = Math.floor(SAMPLE_RATE * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const raw = sampleFn(t, durationSec);
    const clamped = Math.max(-1, Math.min(1, raw));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.writeFileSync(path.join(sfxDir, filename), buf);
}

const env = (t, dur, attack = 0.01) => {
  if (t < attack) return t / attack;
  return Math.max(0, 1 - (t - attack) / Math.max(0.001, dur - attack));
};

// Pseudo-noise helper for footsteps / alarm grit
let seed = 1337;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}

writeWav('tapMove.wav', 0.14, (t, d) => {
  const f = t < 0.06 ? 420 : 640;
  return Math.sin(2 * Math.PI * f * t) * env(t, d, 0.008) * 0.35;
});

writeWav('footstep.wav', 0.075, (t, d) => {
  const thump = Math.sin(2 * Math.PI * (120 - t * 650) * t) * 0.4;
  const grit = rand() * 0.12;
  return (thump + grit) * env(t, d, 0.004) * 0.5;
});

writeWav('missionSuccess.wav', 0.42, (t, d) => {
  const notes = [523.25, 659.25, 783.99];
  const idx = Math.min(2, Math.floor(t / 0.11));
  const localT = t - idx * 0.11;
  return Math.sin(2 * Math.PI * notes[idx] * t) * env(localT, 0.18, 0.01) * 0.4 * env(t, d, 0.005);
});

writeWav('missionFail.wav', 0.28, (t, d) => {
  const f = t < 0.12 ? 220 : 165;
  const saw = 2 * ((t * f) % 1) - 1;
  return saw * env(t, d, 0.01) * 0.28;
});

writeWav('sabotageAlarm.wav', 0.52, (t, d) => {
  const f = Math.sin(2 * Math.PI * 6 * t) > 0 ? 310 : 210;
  const saw = 2 * ((t * f) % 1) - 1;
  return (saw * 0.65 + Math.sin(2 * Math.PI * f * t) * 0.35) * env(t, d, 0.02) * 0.32;
});

writeWav('cluePin.wav', 0.18, (t, d) => {
  const f = t < 0.07 ? 740 : 980;
  return Math.sin(2 * Math.PI * f * t) * env(t, d, 0.006) * 0.36;
});

writeWav('chatPing.wav', 0.1, (t, d) => {
  return Math.sin(2 * Math.PI * 880 * t) * env(t, d, 0.005) * 0.26;
});

writeWav('voteCountdownTick.wav', 0.06, (t, d) => {
  return (Math.sin(2 * Math.PI * 620 * t) > 0 ? 1 : -1) * env(t, d, 0.004) * 0.18;
});

writeWav('voteLock.wav', 0.24, (t, d) => {
  const f = t < 0.09 ? 320 : 480;
  return Math.sin(2 * Math.PI * f * t) * env(t, d, 0.01) * 0.42;
});

writeWav('matchReveal.wav', 0.65, (t, d) => {
  const c1 = Math.sin(2 * Math.PI * 392 * t);
  const c2 = t > 0.12 ? Math.sin(2 * Math.PI * 523.25 * t) : 0;
  const c3 = t > 0.24 ? Math.sin(2 * Math.PI * 659.25 * t) : 0;
  return ((c1 + c2 + c3) / 3) * env(t, d, 0.02) * 0.55;
});

// Sprint 10B: Adaptive ambient loops (seamless integer-cycle frequencies over 4.0s)
writeWav('ambientCalm.wav', 4.0, (t) => {
  const drone = Math.sin(2 * Math.PI * 55 * t) * 0.14;
  const fifth = Math.sin(2 * Math.PI * 82.5 * t) * 0.07;
  const shimmer = Math.sin(2 * Math.PI * 110 * t) * (0.03 + 0.02 * Math.sin(2 * Math.PI * 0.5 * t));
  return drone + fifth + shimmer;
});

writeWav('ambientTension.wav', 4.0, (t) => {
  const pulse = 0.55 + 0.45 * Math.sin(2 * Math.PI * 2.0 * t);
  const bass = Math.sin(2 * Math.PI * 62.5 * t) * 0.22 * pulse;
  const dissonant = Math.sin(2 * Math.PI * 92.5 * t) * 0.11 * pulse;
  const tick = Math.sin(2 * Math.PI * 220 * t) * Math.max(0, Math.sin(2 * Math.PI * 4.0 * t)) * 0.04;
  return bass + dissonant + tick;
});

writeWav('ventClank.wav', 0.32, (t, d) => {
  const metal = Math.sin(2 * Math.PI * 190 * t) + Math.sin(2 * Math.PI * 430 * t) * 0.6;
  const rattle = rand() * 0.35;
  return (metal * 0.35 + rattle * 0.45) * env(t, d, 0.004) * 0.48;
});

writeWav('emergencyAlarm.wav', 0.72, (t, d) => {
  const sweep = 420 + 280 * Math.abs(Math.sin(2 * Math.PI * 3.0 * t));
  return (Math.sin(2 * Math.PI * sweep * t) * 0.7 + (2 * ((t * sweep * 0.5) % 1) - 1) * 0.25) * env(t, d, 0.01) * 0.36;
});

writeWav('shardScan.wav', 0.38, (t, d) => {
  const f = 580 + t * 1450;
  return (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.5 * t) * 0.4) * env(t, d, 0.01) * 0.3;
});

// ---------------------------------------------------------------------------
// 2. Pure Node PNG Encoder (CRC32 + Zlib Deflate) for App Branding Assets
// ---------------------------------------------------------------------------
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, size, pixelFn) {
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelFn(x, y, size);
      const off = rowOff + 1 + x * 4;
      raw[off] = Math.max(0, Math.min(255, Math.round(r)));
      raw[off + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[off + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[off + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
}

/**
 * Renders the DECEPTION glowing cyan/amber tactical visor + radar emblem.
 * Uses normalized [-1, 1] SDF math so it looks razor sharp at 1024x1024 & 64x64.
 */
function renderEmblem(x, y, size, scale = 1, transparentBg = false) {
  const nx = ((x + 0.5) / size) * 2 - 1;
  const ny = ((y + 0.5) / size) * 2 - 1;
  const px = nx / scale;
  const py = ny / scale;
  const r = Math.hypot(px, py);

  // Dark navy tactical background (#0F172A) with subtle cyan radial glow
  let bgR = 15, bgG = 23, bgB = 42, bgA = transparentBg ? 0 : 255;
  if (!transparentBg) {
    const glow = Math.max(0, 1 - Math.hypot(nx, ny) * 1.15);
    bgR += glow * 10;
    bgG += glow * 26;
    bgB += glow * 42;
  }

  let outR = bgR, outG = bgG, outB = bgB, outA = bgA;
  const blend = (cr, cg, cb, alpha) => {
    const a = Math.max(0, Math.min(1, alpha));
    outR = cr * a + outR * (1 - a);
    outG = cg * a + outG * (1 - a);
    outB = cb * a + outB * (1 - a);
    if (transparentBg) outA = Math.max(outA, a * 255);
  };

  // Outer glowing cyan radar ring
  const ring1 = Math.abs(r - 0.68);
  if (ring1 < 0.055) {
    const a = 1 - ring1 / 0.055;
    blend(34, 211, 238, a * 0.92);
  }
  // Soft outer halo
  if (ring1 < 0.14) {
    blend(34, 211, 238, (1 - ring1 / 0.14) * 0.22);
  }

  // Secondary dashed/inner amber radar ring
  const ring2 = Math.abs(r - 0.48);
  const angle = Math.atan2(py, px);
  if (ring2 < 0.025 && Math.sin(angle * 4) > -0.2) {
    blend(245, 158, 11, (1 - ring2 / 0.025) * 0.85);
  }

  // Crosshair ticks
  if ((Math.abs(px) < 0.015 && r > 0.56 && r < 0.78) || (Math.abs(py) < 0.015 && r > 0.56 && r < 0.78)) {
    blend(34, 211, 238, 0.7);
  }

  // Stylized dark tactical visor helmet silhouette
  const helmDist = Math.hypot(px * 1.05, (py - 0.02) * 0.95);
  if (helmDist < 0.36) {
    blend(11, 18, 32, 0.96);
    if (Math.abs(helmDist - 0.35) < 0.022) {
      blend(34, 211, 238, 0.9);
    }
  }

  // Glowing cyan-to-amber Detective Visor slit across face
  const vx = px / 0.30;
  const vy = (py + 0.02) / 0.11;
  const visorDist = Math.hypot(vx, vy);
  if (visorDist < 1.0) {
    const grad = Math.max(0, Math.min(1, (px + 0.3) / 0.6));
    const vr = 34 + grad * (245 - 34);
    const vg = 211 + grad * (158 - 211);
    const vb = 238 + grad * (11 - 238);
    blend(vr, vg, vb, 0.98);
    // Crisp specular highlight line
    if (py < -0.02 && py > -0.07 && Math.abs(px) < 0.22) {
      blend(240, 249, 255, 0.65);
    }
  }

  // Small glowing radar ping dot (upper right)
  const pingDist = Math.hypot(px - 0.48, py + 0.48);
  if (pingDist < 0.09) {
    blend(245, 158, 11, (1 - pingDist / 0.09));
  }

  return [outR, outG, outB, outA];
}

// Render 1024x1024 branding assets at lightning speed (using 512 internal? No, native 1024 takes <1s!)
writePng(path.join(assetsDir, 'icon.png'), 1024, (x, y, s) =>
  renderEmblem(x, y, s, 0.96, false)
);
writePng(path.join(assetsDir, 'adaptive-icon.png'), 1024, (x, y, s) =>
  renderEmblem(x, y, s, 0.68, true)
);
writePng(path.join(assetsDir, 'splash-icon.png'), 1024, (x, y, s) =>
  renderEmblem(x, y, s, 0.78, true)
);
writePng(path.join(assetsDir, 'favicon.png'), 64, (x, y, s) =>
  renderEmblem(x, y, s, 0.95, false)
);

console.log('Generated 10 SFX .wav files in apps/mobile/assets/sfx/');
console.log('Generated 4 PNG branding assets in apps/mobile/assets/');
