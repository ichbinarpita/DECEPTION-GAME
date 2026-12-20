import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';
import { COLORS } from '../theme';

interface IconProps {
  size?: number;
  color?: string;
}

export function IconMic({ size = 16, color = COLORS.text }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="2" width="6" height="12" rx="3" stroke={color} strokeWidth={2} />
      <Path d="M5 10a7 7 0 0 0 14 0" stroke={color} strokeWidth={2} strokeLinecap="square" />
      <Line x1="12" y1="17" x2="12" y2="21" stroke={color} strokeWidth={2} />
      <Line x1="8" y1="21" x2="16" y2="21" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconMicOff({ size = 16, color = COLORS.textMuted }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="2" width="6" height="12" rx="3" stroke={color} strokeWidth={2} />
      <Path d="M5 10a7 7 0 0 0 14 0" stroke={color} strokeWidth={2} />
      <Line x1="3" y1="3" x2="21" y2="21" stroke={COLORS.crimson} strokeWidth={2} />
    </Svg>
  );
}

export function IconSpeaker({ size = 16, color = COLORS.text }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M11 5L6 9H2v6h4l5 4V5z" stroke={color} strokeWidth={2} strokeLinejoin="miter" />
      <Path d="M15.5 8.5a5 5 0 0 1 0 7" stroke={color} strokeWidth={2} />
      <Path d="M18.5 5.5a9 9 0 0 1 0 13" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconSpeakerOff({ size = 16, color = COLORS.textMuted }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M11 5L6 9H2v6h4l5 4V5z" stroke={color} strokeWidth={2} />
      <Line x1="16" y1="9" x2="22" y2="15" stroke={COLORS.crimson} strokeWidth={2} />
      <Line x1="22" y1="9" x2="16" y2="15" stroke={COLORS.crimson} strokeWidth={2} />
    </Svg>
  );
}

export function IconRadar({ size = 16, color = COLORS.emerald }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="4.5" stroke={color} strokeWidth={1.4} opacity={0.65} />
      <Line x1="12" y1="12" x2="18" y2="6" stroke={color} strokeWidth={2} />
      <Circle cx="12" cy="12" r="1.5" fill={color} />
    </Svg>
  );
}

export function IconTerminal({ size = 16, color = COLORS.amber }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="4" width="20" height="16" rx="1" stroke={color} strokeWidth={2} />
      <Polyline points="6,9 10,12 6,15" stroke={color} strokeWidth={2} />
      <Line x1="12" y1="15" x2="17" y2="15" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconShield({ size = 16, color = COLORS.emerald }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2L4 5v6c0 5.25 3.4 9.74 8 11 4.6-1.26 8-5.75 8-11V5l-8-3z" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconLock({ size = 16, color = COLORS.crimson }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="5" y="11" width="14" height="10" stroke={color} strokeWidth={2} />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconKey({ size = 16, color = COLORS.amber }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="8" cy="12" r="4" stroke={color} strokeWidth={2} />
      <Line x1="12" y1="12" x2="22" y2="12" stroke={color} strokeWidth={2} />
      <Line x1="18" y1="12" x2="18" y2="16" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconUsers({ size = 16, color = COLORS.text }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="9" cy="8" r="3.5" stroke={color} strokeWidth={2} />
      <Path d="M2 20c0-3.5 3.2-6 7-6s7 2.5 7 6" stroke={color} strokeWidth={2} />
      <Circle cx="17" cy="9" r="2.5" stroke={color} strokeWidth={1.8} />
      <Path d="M17 14c2.8 0 5 1.8 5 4.5" stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

export function IconBot({ size = 16, color = COLORS.amber }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="7" width="16" height="12" stroke={color} strokeWidth={2} />
      <Line x1="12" y1="3" x2="12" y2="7" stroke={color} strokeWidth={2} />
      <Circle cx="9" cy="13" r="1.4" fill={color} />
      <Circle cx="15" cy="13" r="1.4" fill={color} />
    </Svg>
  );
}

export function IconEye({ size = 16, color = COLORS.emerald }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" stroke={color} strokeWidth={2} />
      <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconAlert({ size = 16, color = COLORS.crimson }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3L2 20h20L12 3z" stroke={color} strokeWidth={2} />
      <Line x1="12" y1="9" x2="12" y2="14" stroke={color} strokeWidth={2} />
      <Circle cx="12" cy="17" r="1" fill={color} />
    </Svg>
  );
}

export function IconCamera({ size = 16, color = COLORS.emerald }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="7" width="14" height="10" stroke={color} strokeWidth={2} />
      <Path d="M16 10l6-3v10l-6-3v-4z" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconLink({ size = 16, color = COLORS.crimson }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M10 14l4-4" stroke={color} strokeWidth={2} />
      <Path d="M14 7l1.5-1.5a4 4 0 0 1 5.5 5.5L19.5 12.5" stroke={color} strokeWidth={2} />
      <Path d="M10 17l-1.5 1.5a4 4 0 0 1-5.5-5.5L4.5 11.5" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconCheck({ size = 16, color = COLORS.emerald }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline points="4,13 9,18 20,6" stroke={color} strokeWidth={2.4} />
    </Svg>
  );
}

export function IconClose({ size = 16, color = COLORS.textMuted }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="5" y1="5" x2="19" y2="19" stroke={color} strokeWidth={2} />
      <Line x1="19" y1="5" x2="5" y2="19" stroke={color} strokeWidth={2} />
    </Svg>
  );
}

export function IconSettings({ size = 16, color = COLORS.text }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3.2" stroke={color} strokeWidth={2} />
      <Circle cx="12" cy="12" r="8" stroke={color} strokeWidth={1.6} strokeDasharray="3,3" />
    </Svg>
  );
}
