import { Platform } from 'react-native';
import type { ChaosPreset, ClueCard, RoleId, RoomId, SabotageKind } from '@deception/shared';

/**
 * Classified Tactical Dossier Design System — AAA Matte Palette
 * Sharp structural geometry, warm bone-white typography, restrained signal accents.
 */
export const COLORS = {
  bg: '#0A0B0D',            // Deep Matte Obsidian
  bgElevated: '#101318',
  glass: '#13161B',         // Gunmetal Panel
  glassStrong: '#161A21',
  glassBorder: '#262B35',   // Hairline Structural Border
  glassBorderActive: '#D99B26',
  text: '#EDE9E0',          // Warm Bone-White
  textMuted: '#8A919E',     // Muted Steel
  textDim: '#575E6B',
  cyan: '#2EC4B6',          // Surgical Emerald / Verified (replaces generic neon cyan)
  cyanBg: 'rgba(46, 196, 182, 0.14)',
  crimson: '#E63946',       // Signal Crimson primary danger/accent
  crimsonBg: 'rgba(230, 57, 70, 0.14)',
  amber: '#D99B26',         // Industrial Amber highlight
  amberBg: 'rgba(217, 155, 38, 0.14)',
  emerald: '#2EC4B6',       // Surgical Emerald verified status
  emeraldBg: 'rgba(46, 196, 182, 0.14)',
  violet: '#9AA4B5',        // Toned steel slate (no purple SaaS glow)
  violetBg: 'rgba(154, 164, 181, 0.14)',
} as const;

export const FONTS = {
  display: Platform.select({
    web: '"Barlow Condensed", "Arial Narrow", sans-serif',
    default: 'BarlowCondensed_700Bold',
  }),
  mono: Platform.select({
    web: '"JetBrains Mono", ui-monospace, monospace',
    default: 'JetBrainsMono_500Medium',
  }),
} as const;

export const ROLE_INFO: Record<RoleId, { label: string; ability: string; accent: string }> = {
  INVESTIGATOR: {
    label: 'Investigator',
    ability: 'Receives 1 extra Private cross-reference clue each round.',
    accent: COLORS.emerald,
  },
  ENGINEER: {
    label: 'Engineer',
    ability: '20% faster repairs. Calibrate clocks in CONTROL to clear Timestamp Drift.',
    accent: COLORS.emerald,
  },
  SECURITY: {
    label: 'Security Officer',
    ability: 'Passive feed logs corridor door entry counts each round.',
    accent: COLORS.emerald,
  },
  MEDIC: {
    label: 'Medic',
    ability: 'Once per match, shield 1 teammate from Containment during Voting.',
    accent: COLORS.emerald,
  },
  ANALYST: {
    label: 'Analyst',
    ability: 'Once per match, Audit a pinned Clue Card to expose forgery.',
    accent: COLORS.amber,
  },
  TECHNICIAN: {
    label: 'Technician',
    ability: 'Walk to CONTROL desk to inspect the last 3 real D1-D8 sensor door crossings.',
    accent: COLORS.emerald,
  },
  SABOTEUR: {
    label: 'Saboteur',
    ability: 'Trigger Sabotages & spend Forge Charges (Round 2+) to falsify clues.',
    accent: COLORS.crimson,
  },
  WHISTLEBLOWER: {
    label: 'Whistleblower',
    ability: 'Solo win: mark 2 Altered clues as CONTRADICTS and survive.',
    accent: COLORS.amber,
  },
  SCAPEGOAT: {
    label: 'Scapegoat',
    ability: 'Solo win: get voted into Containment via contextual/redacted suspicion.',
    accent: COLORS.amber,
  },
};

export const ROOM_META: Record<RoomId, { label: string; short: string; x: number; y: number }> = {
  CONTROL: { label: 'Control', short: 'CTRL', x: 90, y: 52 },
  SECURITY: { label: 'Security', short: 'SEC', x: 270, y: 52 },
  HUB: { label: 'Central Hub', short: 'HUB', x: 180, y: 138 },
  POWER: { label: 'Power Core', short: 'PWR', x: 290, y: 204 },
  LAB: { label: 'Research Lab', short: 'LAB', x: 70, y: 214 },
  MEDICAL: { label: 'Medical Bay', short: 'MED', x: 184, y: 248 },
  CARGO: { label: 'Cargo Bay', short: 'CRGO', x: 318, y: 146 },
  OBSERVATION: { label: 'Observation', short: 'OBS', x: 180, y: 34 },
  COMMS: { label: 'Comms Array', short: 'COM', x: 42, y: 146 },
  QUARTERS: { label: 'Quarters', short: 'QTRS', x: 180, y: 276 },
};

export const AEGIS_ROOM_META: Record<RoomId, { label: string; short: string; x: number; y: number }> = {
  OBSERVATION: { label: 'Observation', short: 'OBS', x: 180, y: 36 },
  CONTROL: { label: 'Control', short: 'CTRL', x: 92, y: 92 },
  SECURITY: { label: 'Security', short: 'SEC', x: 268, y: 92 },
  COMMS: { label: 'Comms Array', short: 'COM', x: 38, y: 152 },
  HUB: { label: 'Central Hub', short: 'HUB', x: 180, y: 152 },
  CARGO: { label: 'Cargo Bay', short: 'CRGO', x: 322, y: 152 },
  LAB: { label: 'Research Lab', short: 'LAB', x: 92, y: 212 },
  POWER: { label: 'Power Core', short: 'PWR', x: 268, y: 212 },
  MEDICAL: { label: 'Medical Bay', short: 'MED', x: 180, y: 230 },
  QUARTERS: { label: 'Quarters', short: 'QTRS', x: 180, y: 280 },
};

export const CHAOS_PRESETS: Array<{ id: ChaosPreset; label: string; desc: string }> = [
  { id: 'STANDARD', label: 'Standard', desc: 'Balanced 3-round deduction.' },
  { id: 'PARANOIA', label: 'Paranoia', desc: 'Zero Verified clues.' },
  { id: 'SPEED_RUN', label: 'Speed Run', desc: 'Fast 5-minute matches.' },
  { id: 'DOUBLE_AGENT', label: 'Double Agent', desc: 'Hidden ally Saboteurs.' },
  { id: 'GLASS_HOUSE', label: 'Glass House', desc: 'All room positions visible.' },
];

export const SABOTAGE_META: Record<
  SabotageKind,
  { label: string; cost: number; desc: string }
> = {
  SENSOR_BLACKOUT: {
    label: 'Blackout',
    cost: 35,
    desc: 'Degrades door logs to Incomplete (25s).',
  },
  TIMESTAMP_DRIFT: {
    label: 'Time Drift',
    cost: 40,
    desc: 'Shifts room clock +30s until calibrated.',
  },
  BULKHEAD_LOCK: {
    label: 'Lockdown',
    cost: 30,
    desc: 'Seals room & exposes occupants (20s).',
  },
};

export function clueBadgeStyle(
  visibleType: ClueCard['visibleType'],
  colorblindMode = false
): {
  color: string;
  bg: string;
  label: string;
} {
  switch (visibleType) {
    case 'VERIFIED':
      return {
        color: COLORS.emerald,
        bg: COLORS.emeraldBg,
        label: colorblindMode ? '● VERIFIED' : 'VERIFIED',
      };
    case 'PRIVATE':
      return {
        color: COLORS.text,
        bg: 'rgba(237, 233, 224, 0.12)',
        label: colorblindMode ? '◆ PRIVATE' : 'PRIVATE',
      };
    case 'CONTEXTUAL':
      return {
        color: COLORS.amber,
        bg: COLORS.amberBg,
        label: colorblindMode ? '▲ CONTEXTUAL' : 'CONTEXTUAL',
      };
    case 'INCOMPLETE':
      return {
        color: COLORS.textMuted,
        bg: 'rgba(138, 145, 158, 0.14)',
        label: colorblindMode ? '○ INCOMPLETE' : 'INCOMPLETE',
      };
    default:
      return {
        color: COLORS.crimson,
        bg: COLORS.crimsonBg,
        label: colorblindMode ? '■ UNVERIFIED' : 'UNVERIFIED',
      };
  }
}

export function formatCountdown(endsAtMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
