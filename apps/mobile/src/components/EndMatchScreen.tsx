import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ROLE_TO_TEAM, type ClientMatchSnapshot, type TruthTimelinePayload } from '@deception/shared';
import { CharacterStage3D } from '../arena3d/CharacterStage3D';
import type { StageCharacterInput } from '../arena3d/CharacterStageScene3D';
import { COLORS, FONTS, ROLE_INFO } from '../theme';
import { IconCheck, IconShield } from './GameIcons';
import { TruthTimeline } from './TruthTimeline';

interface EndMatchScreenProps {
  snapshot: ClientMatchSnapshot;
  timeline: TruthTimelinePayload | null;
  isHost: boolean;
  onRematch: () => void;
  onReturnHome: () => void;
}

export function EndMatchScreen({
  snapshot,
  timeline,
  isHost,
  onRematch,
  onReturnHome,
}: EndMatchScreenProps) {
  const playerName = (pid: string) =>
    snapshot.publicPlayers.find((p) => p.playerId === pid)?.displayName ?? pid;

  const winnerColor =
    timeline?.winningTeam === 'SABOTEUR'
      ? COLORS.crimson
      : timeline?.winningTeam === 'NEUTRAL'
      ? COLORS.amber
      : COLORS.emerald;

  const squad3D = useMemo<StageCharacterInput[]>(() => {
    return snapshot.publicPlayers.map((p) => {
      const role = timeline?.roles[p.playerId];
      const team = role ? ROLE_TO_TEAM[role] : 'CREW';
      const isWinner = timeline ? team === timeline.winningTeam : !p.isContained;
      return {
        id: p.playerId,
        displayName: p.displayName,
        color: p.avatarColor ?? '#2EC4B6',
        headgear: p.headgear,
        visorTint: p.visorTint,
        pet: p.pet,
        isWinner,
        isContained: !isWinner,
      };
    });
  }, [snapshot.publicPlayers, timeline]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Live Orbiting 3D Victory & Containment Showcase */}
      <View style={[styles.stageFrame, { borderColor: winnerColor }]}>
        <CharacterStage3D
          mode="ENDGAME"
          height={210}
          accentColor={winnerColor}
          squad={squad3D}
        />
        <View style={styles.stageBanner}>
          <Text style={styles.kicker}>CASE CLOSED // GROUND TRUTH DECLASSIFIED</Text>
          <Text style={[styles.winTitle, { color: winnerColor }]}>
            {timeline ? `${timeline.winningTeam} VICTORY` : 'DECRYPTING OUTCOME...'}
          </Text>
          <Text style={styles.winReason}>
            {timeline?.winReason.replace(/_/g, ' ') ?? ''}
          </Text>
        </View>
      </View>

      {isHost ? (
        <Pressable style={styles.rematchBtn} onPress={onRematch}>
          <IconCheck size={16} color="#0A0B0D" />
          <Text style={styles.rematchBtnText}>REMATCH // KEEP SQUAD</Text>
        </Pressable>
      ) : (
        <View style={styles.waitingBox}>
          <Text style={styles.waitingText}>
            AWAITING HOST DEPLOYMENT ORDER...
          </Text>
        </View>
      )}

      {timeline && (
        <>
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <IconShield size={14} color={COLORS.amber} />
              <Text style={styles.cardTitle}>REVEALED OPERATIVE ROLES</Text>
            </View>
            {Object.entries(timeline.roles).map(([pid, roleId]) => {
              const info = ROLE_INFO[roleId];
              return (
                <View key={pid} style={styles.roleRow}>
                  <Text style={styles.playerName}>{playerName(pid)}</Text>
                  <Text style={[styles.roleTag, { color: info.accent }]}>
                    {info.label.toUpperCase()}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>DEDUCTION ARCHETYPE AWARDS</Text>
            {timeline.awards.length === 0 ? (
              <Text style={styles.empty}>No awards triggered this operation.</Text>
            ) : (
              timeline.awards.map((a, idx) => (
                <View key={`${a.playerId}_${idx}`} style={styles.awardBox}>
                  <Text style={styles.awardTitle}>
                    [{a.title.toUpperCase()}] — {playerName(a.playerId)}
                  </Text>
                  <Text style={styles.awardReason}>{a.reason}</Text>
                </View>
              ))
            )}
          </View>

          <TruthTimeline snapshot={snapshot} timeline={timeline} />
        </>
      )}

      <Pressable style={styles.homeBtn} onPress={onReturnHome}>
        <Text style={styles.homeBtnText}>RETURN TO COMMAND</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10, paddingBottom: 28 },
  stageFrame: {
    backgroundColor: COLORS.glass,
    borderWidth: 1.5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  stageBanner: {
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.glassBorder,
    alignItems: 'center',
    gap: 2,
    backgroundColor: COLORS.glassStrong,
  },
  kicker: { color: COLORS.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, letterSpacing: 1.4 },
  winTitle: { fontSize: 28, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 1.8 },
  winReason: { color: COLORS.textMuted, fontSize: 10.5, fontFamily: FONTS.mono },
  rematchBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: COLORS.emerald,
    borderRadius: 3,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rematchBtnText: { color: '#0A0B0D', fontFamily: FONTS.mono, fontWeight: '800', fontSize: 12.5, letterSpacing: 1.2 },
  waitingBox: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 3,
    paddingVertical: 11,
    alignItems: 'center',
  },
  waitingText: { color: COLORS.textMuted, fontSize: 11, fontFamily: FONTS.mono },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.amber,
    borderRadius: 3,
    padding: 12,
    gap: 8,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { color: COLORS.text, fontFamily: FONTS.mono, fontWeight: '700', fontSize: 11.5, letterSpacing: 1 },
  roleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.glassBorder,
  },
  playerName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  roleTag: { fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700' },
  awardBox: {
    backgroundColor: COLORS.amberBg,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.amber,
    borderRadius: 2,
    padding: 9,
    gap: 2,
  },
  awardTitle: { color: COLORS.amber, fontFamily: FONTS.mono, fontWeight: '700', fontSize: 11 },
  awardReason: { color: COLORS.textMuted, fontSize: 11 },
  empty: { color: COLORS.textDim, fontSize: 12 },
  homeBtn: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 3,
    paddingVertical: 12,
    alignItems: 'center',
  },
  homeBtnText: { color: COLORS.textMuted, fontFamily: FONTS.mono, fontWeight: '700', fontSize: 11.5, letterSpacing: 1.2 },
});
