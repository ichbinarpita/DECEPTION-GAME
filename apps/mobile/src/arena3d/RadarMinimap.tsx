import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import {
  MISSION_TERMINALS_3D,
  ROOM_LAYOUTS_3D,
  type RoomId,
} from '@deception/shared';
import { COLORS } from '../theme';

interface RadarMinimapProps {
  localX: number;
  localZ: number;
  nextTaskMissionId?: string | null;
  blackoutActive?: boolean;
  size?: number;
}

const WORLD_MIN = -22;
const WORLD_SPAN = 44;

function toMap(val: number, size: number): number {
  return ((val - WORLD_MIN) / WORLD_SPAN) * size;
}

/**
 * Compact translucent live radar minimap floated in the top-right corner
 * of the full-screen 3D Arena.
 */
export function RadarMinimap({
  localX,
  localZ,
  nextTaskMissionId,
  blackoutActive = false,
  size = 86,
}: RadarMinimapProps) {
  const nextTerminal = nextTaskMissionId
    ? MISSION_TERMINALS_3D.find((t) => t.missionId === nextTaskMissionId) ?? null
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
        {(Object.keys(ROOM_LAYOUTS_3D) as RoomId[]).map((rid) => {
          const b = ROOM_LAYOUTS_3D[rid].bounds;
          const x = toMap(b.minX, size);
          const y = toMap(b.minZ, size);
          const w = ((b.maxX - b.minX) / WORLD_SPAN) * size;
          const h = ((b.maxZ - b.minZ) / WORLD_SPAN) * size;
          return (
            <Rect
              key={rid}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={2}
              fill="rgba(30,41,59,0.7)"
              stroke="rgba(148,163,184,0.45)"
              strokeWidth={0.8}
            />
          );
        })}

        {/* Next Task Beacon */}
        {nextTerminal && (
          <Circle
            cx={toMap(nextTerminal.x, size)}
            cy={toMap(nextTerminal.z, size)}
            r={4.2}
            fill="rgba(16,185,129,0.35)"
            stroke={COLORS.emerald}
            strokeWidth={1.2}
          />
        )}

        {/* Local Player Dot */}
        <Circle
          cx={toMap(localX, size)}
          cy={toMap(localZ, size)}
          r={4.5}
          fill="rgba(34,211,238,0.3)"
        />
        <Circle
          cx={toMap(localX, size)}
          cy={toMap(localZ, size)}
          r={2.5}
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
