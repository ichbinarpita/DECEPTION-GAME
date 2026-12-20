import type { AvatarId, CompanionPetId, CosmeticHeadgearId, RoomId, VisorTintId } from './types.js';
import type { DoorId } from './facilityGraph.js';

export interface FloorRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoomLayout3D {
  roomId: RoomId;
  label: string;
  color: string;
  bounds: FloorRect;
  center: { x: number; z: number };
}

export interface CorridorLayout3D {
  doorId: DoorId;
  from: RoomId;
  to: RoomId;
  rects: FloorRect[];
  /** Midpoint where the glowing Sensor Door frame & laser barrier stand. */
  doorPos: { x: number; z: number; orientation: 'NS' | 'EW' };
  /** Trigger zone AABB for door crossing & Bulkhead Lock blocking. */
  trigger: FloorRect;
  /** Waypoints from `from` center -> door -> `to` center for AI bot walking. */
  waypoints: Array<{ x: number; z: number }>;
}

export interface MissionTerminal3D {
  missionId: string;
  roomId: RoomId;
  x: number;
  z: number;
  interactRadius: number;
  color: string;
}

export interface ArenaPlayerPosition {
  playerId: string;
  displayName: string;
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  roomId: RoomId;
  avatarColor: string;
  avatar: AvatarId;
  headgear?: CosmeticHeadgearId;
  visorTint?: VisorTintId;
  pet?: CompanionPetId;
  isContained: boolean;
}

export interface DataShard3D {
  shardId: string;
  roomId: RoomId;
  x: number;
  z: number;
  round: number;
  kind: 'SABOTAGE' | 'VENT';
}

export interface VentLocation3D {
  roomId: RoomId;
  x: number;
  z: number;
  interactRadius: number;
  linkedRooms: RoomId[];
}

export const EMERGENCY_BUTTON_3D = {
  roomId: 'HUB' as RoomId,
  x: 0,
  z: 0.8,
  interactRadius: 2.8,
} as const;

export const CCTV_CONSOLE_3D = {
  roomId: 'SECURITY' as RoomId,
  x: 11.4,
  z: -14.8,
  interactRadius: 2.9,
} as const;

export const CONTROL_TECH_DESK_3D = {
  roomId: 'CONTROL' as RoomId,
  x: -14.0,
  z: -14.2,
  interactRadius: 3.1,
} as const;

export const CCTV_CAMERA_ROOMS: RoomId[] = ['HUB', 'POWER', 'LAB'];

export const CCTV_CAMERA_MOUNTS_3D: Record<'HUB' | 'POWER' | 'LAB', { x: number; z: number; lookX: number; lookZ: number }> = {
  HUB: { x: 4.8, z: -4.8, lookX: 0, lookZ: 0 },
  POWER: { x: 10.2, z: 10.2, lookX: 14, lookZ: 14 },
  LAB: { x: -10.2, z: 10.2, lookX: -14, lookZ: 14 },
};

export const VENT_LOCATIONS_3D: VentLocation3D[] = [
  { roomId: 'POWER', x: 17.2, z: 11.5, interactRadius: 2.4, linkedRooms: ['LAB', 'SECURITY'] },
  { roomId: 'LAB', x: -17.2, z: 11.5, interactRadius: 2.4, linkedRooms: ['POWER', 'SECURITY'] },
  { roomId: 'SECURITY', x: 17.2, z: -11.5, interactRadius: 2.4, linkedRooms: ['POWER', 'LAB'] },
];

export const ARENA_PHYSICS = {
  /** Authoritative max walking speed in world units/sec. */
  maxSpeedUnitsPerSec: 6.8,
  /** AI bot smooth walking speed in world units/sec. */
  botSpeedUnitsPerSec: 4.8,
  /** Player capsule collision radius. */
  playerRadius: 0.55,
  /** Normal vision culling radius (world units). */
  normalVisionRadius: 15.5,
  /** Reduced vision radius during SENSOR_BLACKOUT (~45% of normal). */
  blackoutVisionRadius: 7.0,
  /** Metallic vent clank audio alert radius (world units). */
  ventClankRadius: 8.0,
  /** Vent cooldown in milliseconds. */
  ventCooldownMs: 12_000,
  /** Position broadcast/input rate target (~15Hz). */
  sendIntervalMs: 66,
} as const;

export const ROOM_LAYOUTS_3D: Record<RoomId, RoomLayout3D> = {
  HUB: {
    roomId: 'HUB',
    label: 'HUB',
    color: '#22D3EE',
    bounds: { minX: -6, maxX: 6, minZ: -6, maxZ: 6 },
    center: { x: 0, z: 0 },
  },
  CONTROL: {
    roomId: 'CONTROL',
    label: 'CONTROL',
    color: '#38BDF8',
    bounds: { minX: -19, maxX: -9, minZ: -19, maxZ: -9 },
    center: { x: -14, z: -14 },
  },
  SECURITY: {
    roomId: 'SECURITY',
    label: 'SECURITY',
    color: '#A78BFA',
    bounds: { minX: 9, maxX: 19, minZ: -19, maxZ: -9 },
    center: { x: 14, z: -14 },
  },
  LAB: {
    roomId: 'LAB',
    label: 'LAB',
    color: '#10B981',
    bounds: { minX: -19, maxX: -9, minZ: 9, maxZ: 19 },
    center: { x: -14, z: 14 },
  },
  POWER: {
    roomId: 'POWER',
    label: 'POWER',
    color: '#F59E0B',
    bounds: { minX: 9, maxX: 19, minZ: 9, maxZ: 19 },
    center: { x: 14, z: 14 },
  },
  MEDICAL: {
    roomId: 'MEDICAL',
    label: 'MEDICAL',
    color: '#FB7185',
    bounds: { minX: -5, maxX: 5, minZ: 11, maxZ: 20 },
    center: { x: 0, z: 15.5 },
  },
};

/**
 * Clean axis-aligned corridors connecting all 6 rooms through Doors D1–D8.
 * Every segment overlaps connected room bounds slightly for snag-free collision.
 */
export const CORRIDOR_LAYOUTS_3D: CorridorLayout3D[] = [
  {
    doorId: 'D1',
    from: 'CONTROL',
    to: 'HUB',
    rects: [
      { minX: -16, maxX: -12, minZ: -9.5, maxZ: -1.5 },
      { minX: -16, maxX: -5.5, minZ: -4.5, maxZ: -0.5 },
    ],
    doorPos: { x: -7.5, z: -2.5, orientation: 'NS' },
    trigger: { minX: -8.6, maxX: -6.4, minZ: -4.5, maxZ: -0.5 },
    waypoints: [
      { x: -14, z: -14 },
      { x: -14, z: -2.5 },
      { x: -7.5, z: -2.5 },
      { x: 0, z: 0 },
    ],
  },
  {
    doorId: 'D2',
    from: 'HUB',
    to: 'POWER',
    rects: [
      { minX: 5.5, maxX: 16, minZ: 0.5, maxZ: 4.5 },
      { minX: 12, maxX: 16, minZ: 1.5, maxZ: 9.5 },
    ],
    doorPos: { x: 7.5, z: 2.5, orientation: 'NS' },
    trigger: { minX: 6.4, maxX: 8.6, minZ: 0.5, maxZ: 4.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 7.5, z: 2.5 },
      { x: 14, z: 2.5 },
      { x: 14, z: 14 },
    ],
  },
  {
    doorId: 'D3',
    from: 'HUB',
    to: 'SECURITY',
    rects: [
      { minX: 5.5, maxX: 16, minZ: -4.5, maxZ: -0.5 },
      { minX: 12, maxX: 16, minZ: -9.5, maxZ: -1.5 },
    ],
    doorPos: { x: 7.5, z: -2.5, orientation: 'NS' },
    trigger: { minX: 6.4, maxX: 8.6, minZ: -4.5, maxZ: -0.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 7.5, z: -2.5 },
      { x: 14, z: -2.5 },
      { x: 14, z: -14 },
    ],
  },
  {
    doorId: 'D4',
    from: 'HUB',
    to: 'LAB',
    rects: [
      { minX: -16, maxX: -5.5, minZ: 0.5, maxZ: 4.5 },
      { minX: -16, maxX: -12, minZ: 1.5, maxZ: 9.5 },
    ],
    doorPos: { x: -7.5, z: 2.5, orientation: 'NS' },
    trigger: { minX: -8.6, maxX: -6.4, minZ: 0.5, maxZ: 4.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: -7.5, z: 2.5 },
      { x: -14, z: 2.5 },
      { x: -14, z: 14 },
    ],
  },
  {
    doorId: 'D5',
    from: 'HUB',
    to: 'MEDICAL',
    rects: [{ minX: -2.2, maxX: 2.2, minZ: 5.5, maxZ: 11.5 }],
    doorPos: { x: 0, z: 8.5, orientation: 'EW' },
    trigger: { minX: -2.2, maxX: 2.2, minZ: 7.4, maxZ: 9.6 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 0, z: 8.5 },
      { x: 0, z: 15.5 },
    ],
  },
  {
    doorId: 'D6',
    from: 'SECURITY',
    to: 'POWER',
    rects: [{ minX: 16.0, maxX: 19.6, minZ: -9.5, maxZ: 9.5 }],
    doorPos: { x: 17.8, z: 0, orientation: 'EW' },
    trigger: { minX: 16.0, maxX: 19.6, minZ: -1.1, maxZ: 1.1 },
    waypoints: [
      { x: 14, z: -14 },
      { x: 17.8, z: -8 },
      { x: 17.8, z: 0 },
      { x: 17.8, z: 8 },
      { x: 14, z: 14 },
    ],
  },
  {
    doorId: 'D7',
    from: 'LAB',
    to: 'MEDICAL',
    rects: [{ minX: -9.5, maxX: -4.5, minZ: 13.5, maxZ: 17.5 }],
    doorPos: { x: -7, z: 15.5, orientation: 'NS' },
    trigger: { minX: -8.1, maxX: -5.9, minZ: 13.5, maxZ: 17.5 },
    waypoints: [
      { x: -14, z: 14 },
      { x: -7, z: 15.5 },
      { x: 0, z: 15.5 },
    ],
  },
  {
    doorId: 'D8',
    from: 'CONTROL',
    to: 'SECURITY',
    rects: [{ minX: -9.5, maxX: 9.5, minZ: -16, maxZ: -12 }],
    doorPos: { x: 0, z: -14, orientation: 'NS' },
    trigger: { minX: -1.1, maxX: 1.1, minZ: -16, maxZ: -12 },
    waypoints: [
      { x: -14, z: -14 },
      { x: 0, z: -14 },
      { x: 14, z: -14 },
    ],
  },
];

export const MISSION_TERMINALS_3D: MissionTerminal3D[] = [
  { missionId: 'HUB_RELAY_SYNC', roomId: 'HUB', x: 0, z: -3.2, interactRadius: 2.5, color: '#22D3EE' },
  { missionId: 'CONTROL_OVERRIDE_MATRIX', roomId: 'CONTROL', x: -15.5, z: -16.2, interactRadius: 2.6, color: '#38BDF8' },
  { missionId: 'CONTROL_CLOCK_CALIBRATION', roomId: 'CONTROL', x: -11.5, z: -16.2, interactRadius: 2.6, color: '#22D3EE' },
  { missionId: 'POWER_CIRCUIT_STABILIZER', roomId: 'POWER', x: 15.5, z: 16.0, interactRadius: 2.6, color: '#F59E0B' },
  { missionId: 'POWER_BREAKER_SEQUENCE', roomId: 'POWER', x: 11.5, z: 16.0, interactRadius: 2.6, color: '#FACC15' },
  { missionId: 'SECURITY_ACCESS_SWEEP', roomId: 'SECURITY', x: 14.5, z: -16.5, interactRadius: 2.6, color: '#A78BFA' },
  { missionId: 'LAB_COOLANT_SYNTHESIS', roomId: 'LAB', x: -15.5, z: 16.2, interactRadius: 2.6, color: '#10B981' },
  { missionId: 'LAB_SAMPLE_ROUTING', roomId: 'LAB', x: -11.5, z: 16.2, interactRadius: 2.6, color: '#34D399' },
  { missionId: 'MEDICAL_BIO_FILTER_PURGE', roomId: 'MEDICAL', x: 0, z: 17.8, interactRadius: 2.6, color: '#FB7185' },
];

export const ALL_WALKABLE_RECTS_3D: FloorRect[] = [
  ...Object.values(ROOM_LAYOUTS_3D).map((r) => r.bounds),
  ...CORRIDOR_LAYOUTS_3D.flatMap((c) => c.rects),
];

export function pointInRect(x: number, z: number, rect: FloorRect, inset = 0): boolean {
  return (
    x >= rect.minX + inset &&
    x <= rect.maxX - inset &&
    z >= rect.minZ + inset &&
    z <= rect.maxZ - inset
  );
}

/**
 * Checks whether (x, z) is inside any walkable room or corridor floor rect
 * and NOT blocked by a sealed Bulkhead Lock door barrier.
 */
export function isPositionWalkable3D(
  x: number,
  z: number,
  lockedRooms: ReadonlySet<RoomId> = new Set(),
  inset = 0.25
): boolean {
  // Check locked door laser barriers first
  if (lockedRooms.size > 0) {
    for (const c of CORRIDOR_LAYOUTS_3D) {
      if (lockedRooms.has(c.from) || lockedRooms.has(c.to)) {
        if (pointInRect(x, z, c.trigger, -0.25)) {
          return false;
        }
      }
    }
  }
  return ALL_WALKABLE_RECTS_3D.some((r) => pointInRect(x, z, r, inset));
}

export function getRoomAtPosition3D(x: number, z: number): RoomId | null {
  for (const room of Object.values(ROOM_LAYOUTS_3D)) {
    if (pointInRect(x, z, room.bounds, 0)) {
      return room.roomId;
    }
  }
  return null;
}

export function getNearestDoorId3D(x: number, z: number): DoorId | null {
  let best: DoorId | null = null;
  let bestDist = Infinity;
  for (const c of CORRIDOR_LAYOUTS_3D) {
    const dx = x - c.doorPos.x;
    const dz = z - c.doorPos.z;
    const d = dx * dx + dz * dz;
    if (d < bestDist) {
      bestDist = d;
      best = c.doorId;
    }
  }
  return best;
}

export function getCorridorWaypoints3D(
  from: RoomId,
  to: RoomId
): Array<{ x: number; z: number }> {
  for (const c of CORRIDOR_LAYOUTS_3D) {
    if (c.from === from && c.to === to) return c.waypoints;
    if (c.from === to && c.to === from) return [...c.waypoints].reverse();
  }
  return [ROOM_LAYOUTS_3D[to].center];
}

export function findNearbyTerminal3D(
  x: number,
  z: number
): MissionTerminal3D | null {
  let best: MissionTerminal3D | null = null;
  let bestDistSq = Infinity;
  for (const t of MISSION_TERMINALS_3D) {
    const dx = x - t.x;
    const dz = z - t.z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= t.interactRadius * t.interactRadius && dSq < bestDistSq) {
      bestDistSq = dSq;
      best = t;
    }
  }
  return best;
}

export function isNearEmergencyButton3D(x: number, z: number): boolean {
  const dx = x - EMERGENCY_BUTTON_3D.x;
  const dz = z - EMERGENCY_BUTTON_3D.z;
  return dx * dx + dz * dz <= EMERGENCY_BUTTON_3D.interactRadius * EMERGENCY_BUTTON_3D.interactRadius;
}

export function isNearCctvConsole3D(x: number, z: number): boolean {
  const dx = x - CCTV_CONSOLE_3D.x;
  const dz = z - CCTV_CONSOLE_3D.z;
  return dx * dx + dz * dz <= CCTV_CONSOLE_3D.interactRadius * CCTV_CONSOLE_3D.interactRadius;
}

export function isNearTechDesk3D(x: number, z: number): boolean {
  const dx = x - CONTROL_TECH_DESK_3D.x;
  const dz = z - CONTROL_TECH_DESK_3D.z;
  return dx * dx + dz * dz <= CONTROL_TECH_DESK_3D.interactRadius * CONTROL_TECH_DESK_3D.interactRadius;
}

export function findNearbyVent3D(x: number, z: number): VentLocation3D | null {
  let best: VentLocation3D | null = null;
  let bestDistSq = Infinity;
  for (const v of VENT_LOCATIONS_3D) {
    const dx = x - v.x;
    const dz = z - v.z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= v.interactRadius * v.interactRadius && dSq < bestDistSq) {
      bestDistSq = dSq;
      best = v;
    }
  }
  return best;
}

export function findNearbyShard3D(
  x: number,
  z: number,
  shards: readonly DataShard3D[],
  interactRadius = 2.4
): DataShard3D | null {
  let best: DataShard3D | null = null;
  let bestDistSq = Infinity;
  const rSq = interactRadius * interactRadius;
  for (const s of shards) {
    const dx = x - s.x;
    const dz = z - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= rSq && dSq < bestDistSq) {
      bestDistSq = dSq;
      best = s;
    }
  }
  return best;
}

/**
 * Slides movement smoothly along walls (tries full move, then X-only, then Z-only).
 */
export function resolveSlidePosition3D(
  curX: number,
  curZ: number,
  targetX: number,
  targetZ: number,
  lockedRooms: ReadonlySet<RoomId> = new Set()
): { x: number; z: number; blocked: boolean } {
  if (isPositionWalkable3D(targetX, targetZ, lockedRooms)) {
    return { x: targetX, z: targetZ, blocked: false };
  }
  if (isPositionWalkable3D(targetX, curZ, lockedRooms)) {
    return { x: targetX, z: curZ, blocked: true };
  }
  if (isPositionWalkable3D(curX, targetZ, lockedRooms)) {
    return { x: curX, z: targetZ, blocked: true };
  }
  return { x: curX, z: curZ, blocked: true };
}
