import type { ChaosPreset, ClueCard, RoleId, RoomId, SabotageKind } from '@deception/shared';

export const COLORS = {
  bg: '#060A13',
  bgElevated: '#0B1220',
  glass: 'rgba(15, 23, 42, 0.82)',
  glassStrong: 'rgba(15, 23, 42, 0.94)',
  glassBorder: 'rgba(148, 163, 184, 0.18)',
  glassBorderActive: 'rgba(34, 211, 238, 0.55)',
  text: '#F1F5F9',
  textMuted: '#94A3B8',
  textDim: '#64748B',
  cyan: '#22D3EE',
  cyanBg: 'rgba(34, 211, 238, 0.14)',
  crimson: '#F43F5E',
  crimsonBg: 'rgba(244, 63, 94, 0.14)',
  amber: '#F59E0B',
  amberBg: 'rgba(245, 158, 11, 0.14)',
  emerald: '#10B981',
  emeraldBg: 'rgba(16, 185, 129, 0.14)',
  violet: '#A78BFA',
  violetBg: 'rgba(167, 139, 250, 0.14)',
} as const;

export const ROLE_INFO: Record<RoleId, { label: string; ability: string; accent: string }> = {
  INVESTIGATOR: {
    label: 'Investigator',
    ability: 'Receives 1 extra Private cross-reference clue each round.',
    accent: COLORS.cyan,
  },
  ENGINEER: {
    label: 'Engineer',
    ability: '20% faster repairs. Calibrate clocks in CONTROL to clear Timestamp Drift.',
    accent: COLORS.cyan,
  },
  SECURITY: {
    label: 'Security Officer',
    ability: 'Passive feed logs corridor door entry counts each round.',
    accent: COLORS.cyan,
  },
  MEDIC: {
    label: 'Medic',
    ability: 'Once per match, shield 1 teammate from Containment during Voting.',
    accent: COLORS.emerald,
  },
  ANALYST: {
    label: 'Analyst',
    ability: 'Once per match, Audit a pinned Clue Card to expose forgery.',
    accent: COLORS.violet,
  },
  TECHNICIAN: {
    label: 'Technician',
    ability: 'Walk to CONTROL desk to inspect the last 3 real D1–D8 sensor door crossings.',
    accent: '#38BDF8',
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
        color: COLORS.cyan,
        bg: COLORS.cyanBg,
        label: colorblindMode ? '● VERIFIED' : 'VERIFIED',
      };
    case 'PRIVATE':
      return {
        color: COLORS.violet,
        bg: COLORS.violetBg,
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
        bg: 'rgba(148,163,184,0.14)',
        label: colorblindMode ? '○ INCOMPLETE' : 'INCOMPLETE',
      };
    case 'UNVERIFIED':
    default:
      return {
        color: COLORS.textDim,
        bg: 'rgba(100,116,139,0.18)',
        label: colorblindMode ? '■ UNVERIFIED' : 'UNVERIFIED',
      };
  }
}

export function formatCountdown(targetMs: number, nowMs: number): string {
  const remainingSec = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
