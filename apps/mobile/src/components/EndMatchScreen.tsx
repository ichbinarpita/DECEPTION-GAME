import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot, TruthTimelinePayload } from '@deception/shared';
import { COLORS, ROLE_INFO } from '../theme';

interface EndMatchScreenProps {
  snapshot: ClientMatchSnapshot;
  timeline: TruthTimelinePayload | null;
  onReturnHome: () => void;
}

export function EndMatchScreen({
  snapshot,
  timeline,
  onReturnHome,
}: EndMatchScreenProps) {
  const playerName = (pid: string) =>
    snapshot.publicPlayers.find((p) => p.playerId === pid)?.displayName ?? pid;

  const winnerColor =
    timeline?.winningTeam === 'SABOTEUR'
      ? COLORS.crimson
      : timeline?.winningTeam === 'NEUTRAL'
      ? COLORS.amber
      : COLORS.cyan;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={[styles.banner, { borderColor: winnerColor }]}>
        <Text style={styles.kicker}>MATCH COMPLETE · GROUND TRUTH REVEAL</Text>
        <Text style={[styles.winTitle, { color: winnerColor }]}>
          {timeline ? `${timeline.winningTeam} VICTORY` : 'LOADING REVEAL...'}
        </Text>
        <Text style={styles.winReason}>
          {timeline?.winReason.replace(/_/g, ' ') ?? ''}
        </Text>
      </View>

      {timeline && (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Revealed Roles</Text>
            {Object.entries(timeline.roles).map(([pid, roleId]) => {
              const info = ROLE_INFO[roleId];
              return (
                <View key={pid} style={styles.roleRow}>
                  <Text style={styles.playerName}>{playerName(pid)}</Text>
                  <Text style={[styles.roleTag, { color: info.accent }]}>
                    {info.label}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Deduction Archetype Awards</Text>
            {timeline.awards.length === 0 ? (
              <Text style={styles.empty}>No awards triggered this match.</Text>
            ) : (
              timeline.awards.map((a, idx) => (
                <View key={`${a.playerId}_${idx}`} style={styles.awardBox}>
                  <Text style={styles.awardTitle}>
                    🏆 {a.title} — {playerName(a.playerId)}
                  </Text>
                  <Text style={styles.awardReason}>{a.reason}</Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Exposed Forgeries ({timeline.forgeriesExposed.length})
            </Text>
            {timeline.forgeriesExposed.length === 0 ? (
              <Text style={styles.empty}>Zero clues were altered this match.</Text>
            ) : (
              timeline.forgeriesExposed.map((f) => (
                <View key={f.clueId} style={styles.forgeryBox}>
                  <Text style={styles.forgeryBy}>
                    Forged by {playerName(f.forgedBy)}
                  </Text>
                  <Text style={styles.forgeryDiff}>
                    Fake: <Text style={{ color: COLORS.crimson }}>{f.fakeValue}</Text>  →  True:{' '}
                    <Text style={{ color: COLORS.emerald }}>{f.actualValue}</Text>
                  </Text>
                </View>
              ))
            )}
          </View>
        </>
      )}

      <Pressable style={styles.homeBtn} onPress={onReturnHome}>
        <Text style={styles.homeBtnText}>Return to Home Hub</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingBottom: 28 },
  banner: {
    backgroundColor: COLORS.glassStrong,
    borderWidth: 2,
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  kicker: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  winTitle: { fontSize: 28, fontWeight: '900' },
  winReason: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  cardTitle: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  roleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148,163,184,0.1)',
  },
  playerName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  roleTag: { fontSize: 12, fontWeight: '800' },
  awardBox: {
    backgroundColor: COLORS.amberBg,
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  awardTitle: { color: COLORS.amber, fontWeight: '800', fontSize: 12 },
  awardReason: { color: COLORS.textMuted, fontSize: 11 },
  forgeryBox: {
    backgroundColor: COLORS.crimsonBg,
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  forgeryBy: { color: COLORS.crimson, fontWeight: '800', fontSize: 12 },
  forgeryDiff: { color: COLORS.text, fontSize: 12 },
  empty: { color: COLORS.textDim, fontSize: 12 },
  homeBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  homeBtnText: { color: '#060A13', fontWeight: '900', fontSize: 14 },
});
