import React from 'react';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import type { AvatarId } from '@deception/shared';

interface AgentAvatarProps {
  avatarId?: AvatarId;
  color?: string;
  size?: number;
}

/**
 * 8 crisp built-in geometric tactical SVG avatars.
 * Zero external image dependencies — works identically on Web & Android Expo Go.
 */
export function AgentAvatar({
  avatarId = 'VISOR',
  color = '#22D3EE',
  size = 32,
}: AgentAvatarProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Circle cx={20} cy={20} r={19} fill="#0B1220" stroke={color} strokeWidth={2} />
      {avatarId === 'VISOR' && (
        <G>
          <Circle cx={20} cy={20} r={10} fill="none" stroke={color} strokeWidth={1.8} />
          <Rect x={11} y={16} width={18} height={7} rx={3} fill={color} />
          <Line x1={14} y1={19.5} x2={26} y2={19.5} stroke="#060A13" strokeWidth={1.8} />
        </G>
      )}
      {avatarId === 'RADAR' && (
        <G>
          <Circle cx={20} cy={20} r={11} fill="none" stroke={color} strokeWidth={1.6} />
          <Circle cx={20} cy={20} r={6} fill="none" stroke={color} strokeWidth={1.5} />
          <Line x1={20} y1={20} x2={28} y2={12} stroke={color} strokeWidth={2.4} />
          <Circle cx={20} cy={20} r={2.5} fill={color} />
        </G>
      )}
      {avatarId === 'PRISM' && (
        <G>
          <Polygon points="20,7 32,29 8,29" fill="none" stroke={color} strokeWidth={2} />
          <Polygon points="20,13 26,26 14,26" fill={color} />
        </G>
      )}
      {avatarId === 'SHIELD' && (
        <G>
          <Path
            d="M20 7 L31 12 L29 24 L20 33 L11 24 L9 12 Z"
            fill="none"
            stroke={color}
            strokeWidth={2}
          />
          <Path d="M20 12 L26 15 L25 22 L20 27 L15 22 L14 15 Z" fill={color} />
        </G>
      )}
      {avatarId === 'CIRCUIT' && (
        <G>
          <Rect x={12} y={12} width={16} height={16} rx={3} fill="none" stroke={color} strokeWidth={2} />
          <Circle cx={20} cy={20} r={4} fill={color} />
          <Line x1={20} y1={6} x2={20} y2={12} stroke={color} strokeWidth={2} />
          <Line x1={20} y1={28} x2={20} y2={34} stroke={color} strokeWidth={2} />
          <Line x1={6} y1={20} x2={12} y2={20} stroke={color} strokeWidth={2} />
          <Line x1={28} y1={20} x2={34} y2={20} stroke={color} strokeWidth={2} />
        </G>
      )}
      {avatarId === 'GHOST' && (
        <G>
          <Path
            d="M11 29 V19 A9 9 0 0 1 29 19 V29 L25 26 L20 29 L15 26 Z"
            fill="none"
            stroke={color}
            strokeWidth={2}
          />
          <Circle cx={16.5} cy={18.5} r={2.2} fill={color} />
          <Circle cx={23.5} cy={18.5} r={2.2} fill={color} />
        </G>
      )}
      {avatarId === 'NOVA' && (
        <G>
          <Polygon
            points="20,6 23,15 33,15 25,21 28,31 20,25 12,31 15,21 7,15 17,15"
            fill={color}
          />
        </G>
      )}
      {avatarId === 'VEX' && (
        <G>
          <Polygon points="20,7 33,20 20,33 7,20" fill="none" stroke={color} strokeWidth={2} />
          <Polygon points="20,13 27,20 20,27 13,20" fill={color} />
        </G>
      )}
    </Svg>
  );
}
