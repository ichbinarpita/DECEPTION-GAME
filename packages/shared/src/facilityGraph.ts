import type { MapId, RoomId } from './types.js';

export type DoorId =
  | 'D1'
  | 'D2'
  | 'D3'
  | 'D4'
  | 'D5'
  | 'D6'
  | 'D7'
  | 'D8'
  | 'D9'
  | 'D10'
  | 'D11'
  | 'D12'
  | 'D13'
  | 'D14';

export interface FacilityEdge {
  doorId: DoorId;
  from: RoomId;
  to: RoomId;
}

export const ALL_ROOM_IDS: readonly RoomId[] = [
  'HUB',
  'CONTROL',
  'POWER',
  'SECURITY',
  'LAB',
  'MEDICAL',
  'CARGO',
  'OBSERVATION',
  'COMMS',
  'QUARTERS',
] as const;

export const FACILITY_GRAPH = {
  transitDurationMs: 3500,
  proximityMeetThresholdMs: 4000,
  nodes: ['HUB', 'CONTROL', 'POWER', 'SECURITY', 'LAB', 'MEDICAL'] as const,
  edges: [
    { doorId: 'D1', from: 'CONTROL', to: 'HUB' },
    { doorId: 'D2', from: 'HUB', to: 'POWER' },
    { doorId: 'D3', from: 'HUB', to: 'SECURITY' },
    { doorId: 'D4', from: 'HUB', to: 'LAB' },
    { doorId: 'D5', from: 'HUB', to: 'MEDICAL' },
    { doorId: 'D6', from: 'SECURITY', to: 'POWER' },
    { doorId: 'D7', from: 'LAB', to: 'MEDICAL' },
    { doorId: 'D8', from: 'CONTROL', to: 'SECURITY' },
  ] as const,
} as const;

export const AEGIS_GRAPH = {
  transitDurationMs: 3500,
  proximityMeetThresholdMs: 4000,
  nodes: [
    'HUB',
    'CONTROL',
    'POWER',
    'SECURITY',
    'LAB',
    'MEDICAL',
    'CARGO',
    'OBSERVATION',
    'COMMS',
    'QUARTERS',
  ] as const,
  edges: [
    { doorId: 'D1', from: 'CONTROL', to: 'HUB' },
    { doorId: 'D2', from: 'HUB', to: 'POWER' },
    { doorId: 'D3', from: 'HUB', to: 'SECURITY' },
    { doorId: 'D4', from: 'HUB', to: 'LAB' },
    { doorId: 'D5', from: 'HUB', to: 'MEDICAL' },
    { doorId: 'D6', from: 'SECURITY', to: 'CARGO' },
    { doorId: 'D7', from: 'LAB', to: 'MEDICAL' },
    { doorId: 'D8', from: 'CONTROL', to: 'SECURITY' },
    { doorId: 'D9', from: 'CONTROL', to: 'COMMS' },
    { doorId: 'D10', from: 'CONTROL', to: 'OBSERVATION' },
    { doorId: 'D11', from: 'SECURITY', to: 'OBSERVATION' },
    { doorId: 'D12', from: 'COMMS', to: 'LAB' },
    { doorId: 'D13', from: 'POWER', to: 'CARGO' },
    { doorId: 'D14', from: 'MEDICAL', to: 'QUARTERS' },
  ] as const,
} as const;

export const ROOM_MISSIONS: Record<RoomId, readonly string[]> = {
  HUB: ['HUB_RELAY_SYNC'],
  CONTROL: ['CONTROL_OVERRIDE_MATRIX', 'CONTROL_CLOCK_CALIBRATION'],
  POWER: ['POWER_CIRCUIT_STABILIZER', 'POWER_BREAKER_SEQUENCE'],
  SECURITY: ['SECURITY_ACCESS_SWEEP'],
  LAB: ['LAB_COOLANT_SYNTHESIS', 'LAB_SAMPLE_ROUTING'],
  MEDICAL: ['MEDICAL_BIO_FILTER_PURGE'],
  CARGO: ['CARGO_MANIFEST_AUDIT', 'CARGO_CRANE_ALIGNMENT'],
  OBSERVATION: ['OBSERVATION_STAR_LOCK'],
  COMMS: ['COMMS_DISH_UPLINK'],
  QUARTERS: ['QUARTERS_LIFE_SUPPORT'],
};

export interface MapTopology {
  mapId: MapId;
  nodes: readonly RoomId[];
  edges: readonly FacilityEdge[];
  transitDurationMs: number;
  proximityMeetThresholdMs: number;
  roomMissions: Partial<Record<RoomId, readonly string[]>>;
  allMissionIds: string[];
  adjacency: Map<RoomId, Array<{ room: RoomId; doorId: DoorId }>>;
}

function buildAdjacency(
  nodes: readonly RoomId[],
  edges: readonly FacilityEdge[]
): Map<RoomId, Array<{ room: RoomId; doorId: DoorId }>> {
  const map = new Map<RoomId, Array<{ room: RoomId; doorId: DoorId }>>();
  for (const node of nodes) {
    map.set(node, []);
  }
  for (const edge of edges) {
    map.get(edge.from)!.push({ room: edge.to, doorId: edge.doorId });
    map.get(edge.to)!.push({ room: edge.from, doorId: edge.doorId });
  }
  return map;
}

const STANDARD_ADJ = buildAdjacency(FACILITY_GRAPH.nodes, FACILITY_GRAPH.edges);
const AEGIS_ADJ = buildAdjacency(AEGIS_GRAPH.nodes, AEGIS_GRAPH.edges);

function buildMissionSubset(nodes: readonly RoomId[]): Partial<Record<RoomId, readonly string[]>> {
  const subset: Partial<Record<RoomId, readonly string[]>> = {};
  for (const r of nodes) {
    subset[r] = ROOM_MISSIONS[r];
  }
  return subset;
}

const STANDARD_MISSIONS = buildMissionSubset(FACILITY_GRAPH.nodes);
const AEGIS_MISSIONS = buildMissionSubset(AEGIS_GRAPH.nodes);

const STANDARD_TOPOLOGY: MapTopology = {
  mapId: 'LAST_FACILITY',
  nodes: FACILITY_GRAPH.nodes,
  edges: FACILITY_GRAPH.edges,
  transitDurationMs: FACILITY_GRAPH.transitDurationMs,
  proximityMeetThresholdMs: FACILITY_GRAPH.proximityMeetThresholdMs,
  roomMissions: STANDARD_MISSIONS,
  allMissionIds: Object.values(STANDARD_MISSIONS).flat(),
  adjacency: STANDARD_ADJ,
};

const CRYO_TOPOLOGY: MapTopology = {
  ...STANDARD_TOPOLOGY,
  mapId: 'CRYO_STATION_ZERO',
};

const AEGIS_TOPOLOGY: MapTopology = {
  mapId: 'AEGIS_ORBITAL_STATION',
  nodes: AEGIS_GRAPH.nodes,
  edges: AEGIS_GRAPH.edges,
  transitDurationMs: AEGIS_GRAPH.transitDurationMs,
  proximityMeetThresholdMs: AEGIS_GRAPH.proximityMeetThresholdMs,
  roomMissions: AEGIS_MISSIONS,
  allMissionIds: Object.values(AEGIS_MISSIONS).flat(),
  adjacency: AEGIS_ADJ,
};

export function getMapTopology(mapId: MapId = 'LAST_FACILITY'): MapTopology {
  if (mapId === 'AEGIS_ORBITAL_STATION') return AEGIS_TOPOLOGY;
  if (mapId === 'CRYO_STATION_ZERO') return CRYO_TOPOLOGY;
  return STANDARD_TOPOLOGY;
}

export function getAdjacentRooms(
  room: RoomId,
  mapId: MapId = 'LAST_FACILITY'
): ReadonlyArray<{ room: RoomId; doorId: DoorId }> {
  return getMapTopology(mapId).adjacency.get(room) ?? [];
}

export function getDoorBetween(
  from: RoomId,
  to: RoomId,
  mapId: MapId = 'LAST_FACILITY'
): DoorId | null {
  const neighbor = getAdjacentRooms(from, mapId).find((n) => n.room === to);
  return neighbor ? neighbor.doorId : null;
}

export function areRoomsAdjacent(
  from: RoomId,
  to: RoomId,
  mapId: MapId = 'LAST_FACILITY'
): boolean {
  return getDoorBetween(from, to, mapId) !== null;
}

export function getDoorEndpoints(
  doorId: DoorId,
  mapId: MapId = 'LAST_FACILITY'
): FacilityEdge | undefined {
  return getMapTopology(mapId).edges.find((e) => e.doorId === doorId);
}

/**
 * BFS shortest path excluding the start room (returns ordered next rooms to traverse).
 */
export function findShortestPath(
  from: RoomId,
  to: RoomId,
  mapId: MapId = 'LAST_FACILITY'
): RoomId[] {
  if (from === to) return [];
  const queue: RoomId[][] = [[from]];
  const visited = new Set<RoomId>([from]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1]!;
    for (const neighbor of getAdjacentRooms(current, mapId)) {
      if (neighbor.room === to) {
        return [...path.slice(1), neighbor.room];
      }
      if (!visited.has(neighbor.room)) {
        visited.add(neighbor.room);
        queue.push([...path, neighbor.room]);
      }
    }
  }
  return [];
}
