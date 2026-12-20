import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot } from '@deception/shared';
import { COLORS, ROLE_INFO, formatCountdown } from '../theme';

interface RoleBriefingModalProps {
  snapshot: ClientMatchSnapshot;
}

export function RoleBriefingModal({ snapshot }: RoleBriefingModalProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const { role, team } = snapshot.myState;
  const info = ROLE_INFO[role];
  const teamColor =
    team === 'SABOTEUR'
      ? COLORS.crimson
      : team === 'NEUTRAL'
      ? COLORS.amber
      : COLORS.cyan;

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { borderColor: teamColor }]}>
        <Text style={styles.kicker}>CLASSIFIED BRIEFING</Text>
        <View style={[styles.teamPill, { backgroundColor: `${teamColor}22`, borderColor: teamColor }]}>
          <Text style={[styles.teamText, { color: teamColor }]}>TEAM: {team}</Text>
        </View>
        <Text style={styles.roleTitle}>{info.label}</Text>
        <Text style={styles.ability}>{info.ability}</Text>
        <View style={styles.divider} />
        <Text style={styles.meta}>Preset: {snapshot.preset}</Text>
        <Text style={styles.meta}>Starting Room: {snapshot.myState.currentRoom}</Text>
        <Text style={styles.countdown}>
          Round 1 begins in {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: {
    width: '100%',
    backgroundColor: COLORS.glassStrong,
    borderWidth: 2,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  kicker: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  teamPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  teamText: { fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  roleTitle: { color: COLORS.text, fontSize: 30, fontWeight: '900' },
  ability: { color: COLORS.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  divider: {
    width: '100%',
    height: 1,
    backgroundColor: COLORS.glassBorder,
    marginVertical: 4,
  },
  meta: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  countdown: { color: COLORS.amber, fontSize: 16, fontWeight: '800', marginTop: 6 },
});
