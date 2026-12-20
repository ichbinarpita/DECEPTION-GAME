import type { RoomId } from './types.js';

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

export type DoorId = (typeof FACILITY_GRAPH.edges)[number]['doorId'];

export interface FacilityEdge {
  doorId: DoorId;
  from: RoomId;
  to: RoomId;
}

export const ROOM_MISSIONS: Record<RoomId, readonly string[]> = {
  HUB: ['HUB_RELAY_SYNC'],
  CONTROL: ['CONTROL_OVERRIDE_MATRIX', 'CONTROL_CLOCK_CALIBRATION'],
  POWER: ['POWER_CIRCUIT_STABILIZER', 'POWER_BREAKER_SEQUENCE'],
  SECURITY: ['SECURITY_ACCESS_SWEEP'],
  LAB: ['LAB_COOLANT_SYNTHESIS', 'LAB_SAMPLE_ROUTING'],
  MEDICAL: ['MEDICAL_BIO_FILTER_PURGE'],
};

const adjacencyMap = new Map<RoomId, Array<{ room: RoomId; doorId: DoorId }>>();
for (const node of FACILITY_GRAPH.nodes) {
  adjacencyMap.set(node, []);
}
for (const edge of FACILITY_GRAPH.edges) {
  adjacencyMap.get(edge.from)!.push({ room: edge.to, doorId: edge.doorId });
  adjacencyMap.get(edge.to)!.push({ room: edge.from, doorId: edge.doorId });
}

export function getAdjacentRooms(room: RoomId): ReadonlyArray<{ room: RoomId; doorId: DoorId }> {
  return adjacencyMap.get(room) ?? [];
}

export function getDoorBetween(from: RoomId, to: RoomId): DoorId | null {
  const neighbor = adjacencyMap.get(from)?.find((n) => n.room === to);
  return neighbor ? neighbor.doorId : null;
}

export function areRoomsAdjacent(from: RoomId, to: RoomId): boolean {
  return getDoorBetween(from, to) !== null;
}

export function getDoorEndpoints(doorId: DoorId): FacilityEdge | undefined {
  return FACILITY_GRAPH.edges.find((e) => e.doorId === doorId);
}

/**
 * BFS shortest path excluding the start room (returns ordered next rooms to traverse).
 */
export function findShortestPath(from: RoomId, to: RoomId): RoomId[] {
  if (from === to) return [];
  const queue: RoomId[][] = [[from]];
  const visited = new Set<RoomId>([from]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1]!;
    for (const neighbor of getAdjacentRooms(current)) {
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
