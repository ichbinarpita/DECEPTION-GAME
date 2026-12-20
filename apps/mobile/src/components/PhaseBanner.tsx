import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import type { Phase } from '@deception/shared';
import { COLORS } from '../theme';

const PHASE_COPY: Partial<Record<Phase, { title: string; sub: string; color: string }>> = {
  BRIEFING: { title: 'BRIEFING', sub: 'Review your classified role', color: COLORS.violet },
  MISSION: { title: 'MISSION PHASE', sub: 'Move, complete tasks, watch doors', color: COLORS.cyan },
  EVIDENCE: { title: 'EVIDENCE SYNC', sub: 'New telemetry delivered to Case File', color: COLORS.emerald },
  DISCUSSION: { title: 'DISCUSSION', sub: 'Pin clues, cross-reference, expose lies', color: COLORS.amber },
  VOTING: { title: 'SECRET VOTE', sub: 'Contain the Saboteur or SKIP', color: COLORS.crimson },
  RESOLUTION: { title: 'RESOLUTION', sub: 'Counting containment ballots...', color: COLORS.crimson },
  ENDED: { title: 'CASE CLOSED', sub: 'Ground Truth Timeline unlocked', color: COLORS.cyan },
};

export function PhaseBanner({ phase, round }: { phase: Phase; round: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.88)).current;

  useEffect(() => {
    opacity.setValue(0);
    scale.setValue(0.88);
    Animated.sequence([
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, friction: 6, useNativeDriver: true }),
      ]),
      Animated.delay(700),
      Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start();
  }, [phase, round, opacity, scale]);

  const info = PHASE_COPY[phase];
  if (!info) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.banner,
        {
          borderColor: info.color,
          opacity,
          transform: [{ scale }],
        },
      ]}
    >
      <Text style={[styles.kicker, { color: info.color }]}>ROUND {round}</Text>
      <Text style={styles.title}>{info.title}</Text>
      <Text style={styles.sub}>{info.sub}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: '32%',
    left: 22,
    right: 22,
    zIndex: 50,
    backgroundColor: 'rgba(6,10,19,0.95)',
    borderWidth: 2,
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 4,
  },
  kicker: { fontSize: 10, fontWeight: '900', letterSpacing: 2 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '900', letterSpacing: 1.5 },
  sub: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
});
