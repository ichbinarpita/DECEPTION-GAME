import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import {
  getMapLayout3D,
  type MapId,
  type RoomId,
} from '@deception/shared';
import { COLORS } from '../theme';

interface RadarMinimapProps {
  localX: number;
  localZ: number;
  mapId?: MapId;
  nextTaskMissionId?: string | null;
  blackoutActive?: boolean;
  size?: number;
}

/**
 * Compact translucent live radar minimap floated in the top-right corner
 * of the full-screen 3D Arena. Auto-scales bounds for 6-room & 10-room maps!
 */
export function RadarMinimap({
  localX,
  localZ,
  mapId = 'LAST_FACILITY',
  nextTaskMissionId,
  blackoutActive = false,
  size = 86,
}: RadarMinimapProps) {
  const layout = getMapLayout3D(mapId);
  const { minX, maxX, minZ, maxZ } = layout.worldBounds;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const offsetX = minX - (span - (maxX - minX)) / 2;
  const offsetZ = minZ - (span - (maxZ - minZ)) / 2;
  const toX = (val: number) => ((val - offsetX) / span) * size;
  const toZ = (val: number) => ((val - offsetZ) / span) * size;

  const nextTerminal = nextTaskMissionId
    ? layout.terminals.find((t) => t.missionId === nextTaskMissionId) ?? null
    : null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderColor: blackoutActive
            ? 'rgba(244,63,94,0.75)'
            : 'rgba(34,211,238,0.45)',
        },
      ]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Corridor connectors */}
        {layout.corridors.flatMap((cor) =>
          cor.rects.map((r, idx) => (
            <Rect
              key={`${cor.doorId}_${idx}`}
              x={toX(r.minX)}
              y={toZ(r.minZ)}
              width={Math.max(1.5, ((r.maxX - r.minX) / span) * size)}
              height={Math.max(1.5, ((r.maxZ - r.minZ) / span) * size)}
              fill="rgba(51,65,85,0.42)"
            />
          ))
        )}

        {(Object.keys(layout.rooms) as RoomId[]).map((rid) => {
          const room = layout.rooms[rid];
          if (!room) return null;
          const b = room.bounds;
          const x = toX(b.minX);
          const y = toZ(b.minZ);
          const w = ((b.maxX - b.minX) / span) * size;
          const h = ((b.maxZ - b.minZ) / span) * size;
          return (
            <Rect
              key={rid}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={1.5}
              fill="rgba(30,41,59,0.78)"
              stroke="rgba(148,163,184,0.48)"
              strokeWidth={0.75}
            />
          );
        })}

        {/* Next Task Beacon */}
        {nextTerminal && (
          <Circle
            cx={toX(nextTerminal.x)}
            cy={toZ(nextTerminal.z)}
            r={3.8}
            fill="rgba(16,185,129,0.35)"
            stroke={COLORS.emerald}
            strokeWidth={1.1}
          />
        )}

        {/* Local Player Dot */}
        <Circle
          cx={toX(localX)}
          cy={toZ(localZ)}
          r={4.2}
          fill="rgba(34,211,238,0.3)"
        />
        <Circle
          cx={toX(localX)}
          cy={toZ(localZ)}
          r={2.2}
          fill={COLORS.cyan}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 12,
    borderWidth: 1.2,
    backgroundColor: 'rgba(6,10,19,0.72)',
    overflow: 'hidden',
  },
});
