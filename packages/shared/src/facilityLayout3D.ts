import type {
  AvatarId,
  CompanionPetId,
  CosmeticHeadgearId,
  MapId,
  RoomId,
  VisorTintId,
} from './types.js';
import { findShortestPath, type DoorId } from './facilityGraph.js';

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

export interface CctvMount3D {
  x: number;
  z: number;
  lookX: number;
  lookZ: number;
}

export interface MapLayout3D {
  mapId: MapId;
  rooms: Partial<Record<RoomId, RoomLayout3D>>;
  corridors: CorridorLayout3D[];
  terminals: MissionTerminal3D[];
  vents: VentLocation3D[];
  cctvRooms: RoomId[];
  cctvMounts: Partial<Record<RoomId, CctvMount3D>>;
  emergencyButton: { roomId: RoomId; x: number; z: number; interactRadius: number };
  cctvConsole: { roomId: RoomId; x: number; z: number; interactRadius: number };
  techDesk: { roomId: RoomId; x: number; z: number; interactRadius: number };
  walkableRects: FloorRect[];
  worldBounds: FloorRect;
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

export const CCTV_CAMERA_MOUNTS_3D: Record<'HUB' | 'POWER' | 'LAB', CctvMount3D> = {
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

export const ROOM_LAYOUTS_3D: Record<
  'HUB' | 'CONTROL' | 'SECURITY' | 'LAB' | 'POWER' | 'MEDICAL',
  RoomLayout3D
> = {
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

// =========================================================================
// Sprint 11B: Vast 10-Room / 14-Door Mega-Map — AEGIS_ORBITAL_STATION
// (~2.2x walkable footprint, N/S/E/W wings, airlock corridors & loops)
// =========================================================================

export const AEGIS_ROOM_LAYOUTS_3D: Record<RoomId, RoomLayout3D> = {
  HUB: {
    roomId: 'HUB',
    label: 'HUB',
    color: '#22D3EE',
    bounds: { minX: -7, maxX: 7, minZ: -6, maxZ: 6 },
    center: { x: 0, z: 0 },
  },
  CONTROL: {
    roomId: 'CONTROL',
    label: 'CONTROL',
    color: '#38BDF8',
    bounds: { minX: -22, maxX: -10, minZ: -18, maxZ: -7 },
    center: { x: -16, z: -12.5 },
  },
  SECURITY: {
    roomId: 'SECURITY',
    label: 'SECURITY',
    color: '#A78BFA',
    bounds: { minX: 10, maxX: 22, minZ: -18, maxZ: -7 },
    center: { x: 16, z: -12.5 },
  },
  OBSERVATION: {
    roomId: 'OBSERVATION',
    label: 'OBSERVATION',
    color: '#67E8F9',
    bounds: { minX: -8, maxX: 8, minZ: -30, maxZ: -19 },
    center: { x: 0, z: -24.5 },
  },
  COMMS: {
    roomId: 'COMMS',
    label: 'COMMS',
    color: '#60A5FA',
    bounds: { minX: -34, maxX: -24, minZ: -6, maxZ: 6 },
    center: { x: -29, z: 0 },
  },
  CARGO: {
    roomId: 'CARGO',
    label: 'CARGO',
    color: '#D99B26',
    bounds: { minX: 24, maxX: 34, minZ: -6, maxZ: 6 },
    center: { x: 29, z: 0 },
  },
  LAB: {
    roomId: 'LAB',
    label: 'LAB',
    color: '#10B981',
    bounds: { minX: -22, maxX: -10, minZ: 8, maxZ: 19 },
    center: { x: -16, z: 13.5 },
  },
  POWER: {
    roomId: 'POWER',
    label: 'POWER',
    color: '#F59E0B',
    bounds: { minX: 10, maxX: 22, minZ: 8, maxZ: 19 },
    center: { x: 16, z: 13.5 },
  },
  MEDICAL: {
    roomId: 'MEDICAL',
    label: 'MEDICAL',
    color: '#FB7185',
    bounds: { minX: -6, maxX: 6, minZ: 12, maxZ: 22 },
    center: { x: 0, z: 17 },
  },
  QUARTERS: {
    roomId: 'QUARTERS',
    label: 'QUARTERS',
    color: '#F4A261',
    bounds: { minX: -8, maxX: 8, minZ: 25, maxZ: 34 },
    center: { x: 0, z: 29.5 },
  },
};

export const AEGIS_CORRIDOR_LAYOUTS_3D: CorridorLayout3D[] = [
  {
    doorId: 'D1',
    from: 'CONTROL',
    to: 'HUB',
    rects: [
      { minX: -18, maxX: -14, minZ: -7.5, maxZ: -1.5 },
      { minX: -18, maxX: -6.5, minZ: -4.5, maxZ: -0.5 },
    ],
    doorPos: { x: -8.5, z: -2.5, orientation: 'NS' },
    trigger: { minX: -9.6, maxX: -7.4, minZ: -4.5, maxZ: -0.5 },
    waypoints: [
      { x: -16, z: -12.5 },
      { x: -16, z: -2.5 },
      { x: -8.5, z: -2.5 },
      { x: 0, z: 0 },
    ],
  },
  {
    doorId: 'D2',
    from: 'HUB',
    to: 'POWER',
    rects: [
      { minX: 6.5, maxX: 18, minZ: 0.5, maxZ: 4.5 },
      { minX: 14, maxX: 18, minZ: 0.5, maxZ: 8.5 },
    ],
    doorPos: { x: 8.5, z: 2.5, orientation: 'NS' },
    trigger: { minX: 7.4, maxX: 9.6, minZ: 0.5, maxZ: 4.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 8.5, z: 2.5 },
      { x: 16, z: 2.5 },
      { x: 16, z: 13.5 },
    ],
  },
  {
    doorId: 'D3',
    from: 'HUB',
    to: 'SECURITY',
    rects: [
      { minX: 6.5, maxX: 18, minZ: -4.5, maxZ: -0.5 },
      { minX: 14, maxX: 18, minZ: -7.5, maxZ: -0.5 },
    ],
    doorPos: { x: 8.5, z: -2.5, orientation: 'NS' },
    trigger: { minX: 7.4, maxX: 9.6, minZ: -4.5, maxZ: -0.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 8.5, z: -2.5 },
      { x: 16, z: -2.5 },
      { x: 16, z: -12.5 },
    ],
  },
  {
    doorId: 'D4',
    from: 'HUB',
    to: 'LAB',
    rects: [
      { minX: -18, maxX: -6.5, minZ: 0.5, maxZ: 4.5 },
      { minX: -18, maxX: -14, minZ: 0.5, maxZ: 8.5 },
    ],
    doorPos: { x: -8.5, z: 2.5, orientation: 'NS' },
    trigger: { minX: -9.6, maxX: -7.4, minZ: 0.5, maxZ: 4.5 },
    waypoints: [
      { x: 0, z: 0 },
      { x: -8.5, z: 2.5 },
      { x: -16, z: 2.5 },
      { x: -16, z: 13.5 },
    ],
  },
  {
    doorId: 'D5',
    from: 'HUB',
    to: 'MEDICAL',
    rects: [{ minX: -2.2, maxX: 2.2, minZ: 5.5, maxZ: 12.5 }],
    doorPos: { x: 0, z: 9.0, orientation: 'EW' },
    trigger: { minX: -2.2, maxX: 2.2, minZ: 7.9, maxZ: 10.1 },
    waypoints: [
      { x: 0, z: 0 },
      { x: 0, z: 9.0 },
      { x: 0, z: 17 },
    ],
  },
  {
    doorId: 'D6',
    from: 'SECURITY',
    to: 'CARGO',
    rects: [
      { minX: 21.5, maxX: 30, minZ: -14.5, maxZ: -10.5 },
      { minX: 26, maxX: 30, minZ: -14.5, maxZ: -5.5 },
    ],
    doorPos: { x: 28, z: -8.5, orientation: 'EW' },
    trigger: { minX: 26, maxX: 30, minZ: -9.6, maxZ: -7.4 },
    waypoints: [
      { x: 16, z: -12.5 },
      { x: 28, z: -12.5 },
      { x: 28, z: -8.5 },
      { x: 29, z: 0 },
    ],
  },
  {
    doorId: 'D7',
    from: 'LAB',
    to: 'MEDICAL',
    rects: [{ minX: -10.5, maxX: -5.5, minZ: 14, maxZ: 18 }],
    doorPos: { x: -8.0, z: 16.0, orientation: 'NS' },
    trigger: { minX: -9.1, maxX: -6.9, minZ: 14, maxZ: 18 },
    waypoints: [
      { x: -16, z: 13.5 },
      { x: -8.0, z: 16.0 },
      { x: 0, z: 17 },
    ],
  },
  {
    doorId: 'D8',
    from: 'CONTROL',
    to: 'SECURITY',
    rects: [{ minX: -10.5, maxX: 10.5, minZ: -16, maxZ: -12 }],
    doorPos: { x: 0, z: -14.0, orientation: 'NS' },
    trigger: { minX: -1.1, maxX: 1.1, minZ: -16, maxZ: -12 },
    waypoints: [
      { x: -16, z: -12.5 },
      { x: 0, z: -14.0 },
      { x: 16, z: -12.5 },
    ],
  },
  {
    doorId: 'D9',
    from: 'CONTROL',
    to: 'COMMS',
    rects: [
      { minX: -30, maxX: -21.5, minZ: -14.5, maxZ: -10.5 },
      { minX: -30, maxX: -26, minZ: -14.5, maxZ: -5.5 },
    ],
    doorPos: { x: -28, z: -8.5, orientation: 'EW' },
    trigger: { minX: -30, maxX: -26, minZ: -9.6, maxZ: -7.4 },
    waypoints: [
      { x: -16, z: -12.5 },
      { x: -28, z: -12.5 },
      { x: -28, z: -8.5 },
      { x: -29, z: 0 },
    ],
  },
  {
    doorId: 'D10',
    from: 'CONTROL',
    to: 'OBSERVATION',
    rects: [
      { minX: -18, maxX: -14, minZ: -26.5, maxZ: -17.5 },
      { minX: -18, maxX: -7.5, minZ: -26.5, maxZ: -22.5 },
    ],
    doorPos: { x: -10.5, z: -24.5, orientation: 'NS' },
    trigger: { minX: -11.6, maxX: -9.4, minZ: -26.5, maxZ: -22.5 },
    waypoints: [
      { x: -16, z: -12.5 },
      { x: -16, z: -24.5 },
      { x: -10.5, z: -24.5 },
      { x: 0, z: -24.5 },
    ],
  },
  {
    doorId: 'D11',
    from: 'SECURITY',
    to: 'OBSERVATION',
    rects: [
      { minX: 14, maxX: 18, minZ: -26.5, maxZ: -17.5 },
      { minX: 7.5, maxX: 18, minZ: -26.5, maxZ: -22.5 },
    ],
    doorPos: { x: 10.5, z: -24.5, orientation: 'NS' },
    trigger: { minX: 9.4, maxX: 11.6, minZ: -26.5, maxZ: -22.5 },
    waypoints: [
      { x: 16, z: -12.5 },
      { x: 16, z: -24.5 },
      { x: 10.5, z: -24.5 },
      { x: 0, z: -24.5 },
    ],
  },
  {
    doorId: 'D12',
    from: 'COMMS',
    to: 'LAB',
    rects: [
      { minX: -30, maxX: -26, minZ: 5.5, maxZ: 15.5 },
      { minX: -30, maxX: -21.5, minZ: 11.5, maxZ: 15.5 },
    ],
    doorPos: { x: -28, z: 9.0, orientation: 'EW' },
    trigger: { minX: -30, maxX: -26, minZ: 7.9, maxZ: 10.1 },
    waypoints: [
      { x: -29, z: 0 },
      { x: -28, z: 9.0 },
      { x: -28, z: 13.5 },
      { x: -16, z: 13.5 },
    ],
  },
  {
    doorId: 'D13',
    from: 'POWER',
    to: 'CARGO',
    rects: [
      { minX: 21.5, maxX: 30, minZ: 11.5, maxZ: 15.5 },
      { minX: 26, maxX: 30, minZ: 5.5, maxZ: 15.5 },
    ],
    doorPos: { x: 28, z: 9.0, orientation: 'EW' },
    trigger: { minX: 26, maxX: 30, minZ: 7.9, maxZ: 10.1 },
    waypoints: [
      { x: 16, z: 13.5 },
      { x: 28, z: 13.5 },
      { x: 28, z: 9.0 },
      { x: 29, z: 0 },
    ],
  },
  {
    doorId: 'D14',
    from: 'MEDICAL',
    to: 'QUARTERS',
    rects: [{ minX: -2.4, maxX: 2.4, minZ: 21.5, maxZ: 25.5 }],
    doorPos: { x: 0, z: 23.5, orientation: 'EW' },
    trigger: { minX: -2.4, maxX: 2.4, minZ: 22.4, maxZ: 24.6 },
    waypoints: [
      { x: 0, z: 17 },
      { x: 0, z: 23.5 },
      { x: 0, z: 29.5 },
    ],
  },
];

export const AEGIS_MISSION_TERMINALS_3D: MissionTerminal3D[] = [
  { missionId: 'HUB_RELAY_SYNC', roomId: 'HUB', x: 0, z: -3.6, interactRadius: 2.5, color: '#22D3EE' },
  { missionId: 'CONTROL_OVERRIDE_MATRIX', roomId: 'CONTROL', x: -18.0, z: -15.6, interactRadius: 2.6, color: '#38BDF8' },
  { missionId: 'CONTROL_CLOCK_CALIBRATION', roomId: 'CONTROL', x: -13.0, z: -15.6, interactRadius: 2.6, color: '#22D3EE' },
  { missionId: 'POWER_CIRCUIT_STABILIZER', roomId: 'POWER', x: 18.8, z: 16.5, interactRadius: 2.6, color: '#F59E0B' },
  { missionId: 'POWER_BREAKER_SEQUENCE', roomId: 'POWER', x: 12.8, z: 16.5, interactRadius: 2.6, color: '#FACC15' },
  { missionId: 'SECURITY_ACCESS_SWEEP', roomId: 'SECURITY', x: 16.8, z: -15.5, interactRadius: 2.6, color: '#A78BFA' },
  { missionId: 'LAB_COOLANT_SYNTHESIS', roomId: 'LAB', x: -18.2, z: 16.2, interactRadius: 2.6, color: '#10B981' },
  { missionId: 'LAB_SAMPLE_ROUTING', roomId: 'LAB', x: -13.0, z: 16.2, interactRadius: 2.6, color: '#34D399' },
  { missionId: 'MEDICAL_BIO_FILTER_PURGE', roomId: 'MEDICAL', x: 0, z: 19.6, interactRadius: 2.6, color: '#FB7185' },
  { missionId: 'CARGO_MANIFEST_AUDIT', roomId: 'CARGO', x: 26.8, z: -3.4, interactRadius: 2.6, color: '#D99B26' },
  { missionId: 'CARGO_CRANE_ALIGNMENT', roomId: 'CARGO', x: 31.2, z: 3.4, interactRadius: 2.6, color: '#F59E0B' },
  { missionId: 'OBSERVATION_STAR_LOCK', roomId: 'OBSERVATION', x: 0, z: -27.4, interactRadius: 2.8, color: '#67E8F9' },
  { missionId: 'COMMS_DISH_UPLINK', roomId: 'COMMS', x: -31.0, z: 0, interactRadius: 2.7, color: '#60A5FA' },
  { missionId: 'QUARTERS_LIFE_SUPPORT', roomId: 'QUARTERS', x: 4.8, z: 31.2, interactRadius: 2.7, color: '#F4A261' },
];

export const AEGIS_VENT_LOCATIONS_3D: VentLocation3D[] = [
  { roomId: 'POWER', x: 20.2, z: 10.6, interactRadius: 2.5, linkedRooms: ['LAB', 'CARGO', 'COMMS'] },
  { roomId: 'LAB', x: -20.2, z: 10.6, interactRadius: 2.5, linkedRooms: ['POWER', 'CARGO', 'COMMS'] },
  { roomId: 'CARGO', x: 31.8, z: -3.6, interactRadius: 2.5, linkedRooms: ['POWER', 'LAB', 'COMMS'] },
  { roomId: 'COMMS', x: -31.8, z: 3.6, interactRadius: 2.5, linkedRooms: ['POWER', 'LAB', 'CARGO'] },
];

export const AEGIS_CCTV_CAMERA_ROOMS: RoomId[] = [
  'HUB',
  'POWER',
  'LAB',
  'CARGO',
  'OBSERVATION',
];

export const AEGIS_CCTV_CAMERA_MOUNTS_3D: Partial<Record<RoomId, CctvMount3D>> = {
  HUB: { x: 5.8, z: -4.8, lookX: 0, lookZ: 0 },
  POWER: { x: 11.4, z: 9.4, lookX: 16, lookZ: 13.5 },
  LAB: { x: -11.4, z: 9.4, lookX: -16, lookZ: 13.5 },
  CARGO: { x: 25.4, z: -4.6, lookX: 29, lookZ: 0 },
  OBSERVATION: { x: 6.4, z: -20.5, lookX: 0, lookZ: -24.5 },
};

const AEGIS_WALKABLE_RECTS_3D: FloorRect[] = [
  ...Object.values(AEGIS_ROOM_LAYOUTS_3D).map((r) => r.bounds),
  ...AEGIS_CORRIDOR_LAYOUTS_3D.flatMap((c) => c.rects),
];

const STANDARD_LAYOUT_3D: MapLayout3D = {
  mapId: 'LAST_FACILITY',
  rooms: ROOM_LAYOUTS_3D,
  corridors: CORRIDOR_LAYOUTS_3D,
  terminals: MISSION_TERMINALS_3D,
  vents: VENT_LOCATIONS_3D,
  cctvRooms: CCTV_CAMERA_ROOMS,
  cctvMounts: CCTV_CAMERA_MOUNTS_3D,
  emergencyButton: { ...EMERGENCY_BUTTON_3D },
  cctvConsole: { ...CCTV_CONSOLE_3D },
  techDesk: { ...CONTROL_TECH_DESK_3D },
  walkableRects: ALL_WALKABLE_RECTS_3D,
  worldBounds: { minX: -22, maxX: 22, minZ: -22, maxZ: 22 },
};

const CRYO_LAYOUT_3D: MapLayout3D = {
  ...STANDARD_LAYOUT_3D,
  mapId: 'CRYO_STATION_ZERO',
};

const AEGIS_LAYOUT_3D: MapLayout3D = {
  mapId: 'AEGIS_ORBITAL_STATION',
  rooms: AEGIS_ROOM_LAYOUTS_3D,
  corridors: AEGIS_CORRIDOR_LAYOUTS_3D,
  terminals: AEGIS_MISSION_TERMINALS_3D,
  vents: AEGIS_VENT_LOCATIONS_3D,
  cctvRooms: AEGIS_CCTV_CAMERA_ROOMS,
  cctvMounts: AEGIS_CCTV_CAMERA_MOUNTS_3D,
  emergencyButton: { roomId: 'HUB', x: 0, z: 0.8, interactRadius: 2.9 },
  cctvConsole: { roomId: 'SECURITY', x: 13.0, z: -13.6, interactRadius: 3.0 },
  techDesk: { roomId: 'CONTROL', x: -16.0, z: -13.6, interactRadius: 3.2 },
  walkableRects: AEGIS_WALKABLE_RECTS_3D,
  worldBounds: { minX: -36, maxX: 36, minZ: -32, maxZ: 36 },
};

export function getMapLayout3D(mapId: MapId = 'LAST_FACILITY'): MapLayout3D {
  if (mapId === 'AEGIS_ORBITAL_STATION') return AEGIS_LAYOUT_3D;
  if (mapId === 'CRYO_STATION_ZERO') return CRYO_LAYOUT_3D;
  return STANDARD_LAYOUT_3D;
}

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
  inset = 0.25,
  mapId: MapId = 'LAST_FACILITY'
): boolean {
  const layout = getMapLayout3D(mapId);
  if (lockedRooms.size > 0) {
    for (const c of layout.corridors) {
      if (lockedRooms.has(c.from) || lockedRooms.has(c.to)) {
        if (pointInRect(x, z, c.trigger, -0.25)) {
          return false;
        }
      }
    }
  }
  return layout.walkableRects.some((r) => pointInRect(x, z, r, inset));
}

export function getRoomAtPosition3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): RoomId | null {
  const layout = getMapLayout3D(mapId);
  for (const room of Object.values(layout.rooms)) {
    if (room && pointInRect(x, z, room.bounds, 0)) {
      return room.roomId;
    }
  }
  return null;
}

export function getNearestDoorId3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): DoorId | null {
  const layout = getMapLayout3D(mapId);
  let best: DoorId | null = null;
  let bestDist = Infinity;
  for (const c of layout.corridors) {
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

function getSingleEdgeWaypoints3D(
  from: RoomId,
  to: RoomId,
  mapId: MapId
): Array<{ x: number; z: number }> | null {
  const layout = getMapLayout3D(mapId);
  for (const c of layout.corridors) {
    if (c.from === from && c.to === to) return c.waypoints;
    if (c.from === to && c.to === from) return [...c.waypoints].reverse();
  }
  return null;
}

/**
 * BFS-aware corridor waypoint routing across any single- or multi-hop route
 * on any map (6-room facilities or 10-room AEGIS_ORBITAL_STATION).
 */
export function getCorridorWaypoints3D(
  from: RoomId,
  to: RoomId,
  mapId: MapId = 'LAST_FACILITY'
): Array<{ x: number; z: number }> {
  const direct = getSingleEdgeWaypoints3D(from, to, mapId);
  if (direct) return direct;

  const hops = findShortestPath(from, to, mapId);
  if (hops.length === 0) {
    const layout = getMapLayout3D(mapId);
    const dest = layout.rooms[to];
    return dest ? [dest.center] : [];
  }

  const combined: Array<{ x: number; z: number }> = [];
  let cursor: RoomId = from;
  for (const hop of hops) {
    const seg = getSingleEdgeWaypoints3D(cursor, hop, mapId);
    if (seg) {
      for (const wp of seg) {
        const prev = combined[combined.length - 1];
        if (!prev || Math.hypot(prev.x - wp.x, prev.z - wp.z) > 0.25) {
          combined.push(wp);
        }
      }
    }
    cursor = hop;
  }
  return combined;
}

export function findNearbyTerminal3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): MissionTerminal3D | null {
  const layout = getMapLayout3D(mapId);
  let best: MissionTerminal3D | null = null;
  let bestDistSq = Infinity;
  for (const t of layout.terminals) {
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

export function isNearEmergencyButton3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): boolean {
  const btn = getMapLayout3D(mapId).emergencyButton;
  const dx = x - btn.x;
  const dz = z - btn.z;
  return dx * dx + dz * dz <= btn.interactRadius * btn.interactRadius;
}

export function isNearCctvConsole3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): boolean {
  const c = getMapLayout3D(mapId).cctvConsole;
  const dx = x - c.x;
  const dz = z - c.z;
  return dx * dx + dz * dz <= c.interactRadius * c.interactRadius;
}

export function isNearTechDesk3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): boolean {
  const desk = getMapLayout3D(mapId).techDesk;
  const dx = x - desk.x;
  const dz = z - desk.z;
  return dx * dx + dz * dz <= desk.interactRadius * desk.interactRadius;
}

export function findNearbyVent3D(
  x: number,
  z: number,
  mapId: MapId = 'LAST_FACILITY'
): VentLocation3D | null {
  const layout = getMapLayout3D(mapId);
  let best: VentLocation3D | null = null;
  let bestDistSq = Infinity;
  for (const v of layout.vents) {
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
  lockedRooms: ReadonlySet<RoomId> = new Set(),
  mapId: MapId = 'LAST_FACILITY'
): { x: number; z: number; blocked: boolean } {
  if (isPositionWalkable3D(targetX, targetZ, lockedRooms, 0.25, mapId)) {
    return { x: targetX, z: targetZ, blocked: false };
  }
  if (isPositionWalkable3D(targetX, curZ, lockedRooms, 0.25, mapId)) {
    return { x: targetX, z: curZ, blocked: true };
  }
  if (isPositionWalkable3D(curX, targetZ, lockedRooms, 0.25, mapId)) {
    return { x: curX, z: targetZ, blocked: true };
  }
  return { x: curX, z: curZ, blocked: true };
}
