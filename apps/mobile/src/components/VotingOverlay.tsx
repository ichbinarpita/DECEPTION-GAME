import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot } from '@deception/shared';
import { COLORS, formatCountdown } from '../theme';
import { AgentAvatar } from './AgentAvatar';

interface VotingOverlayProps {
  snapshot: ClientMatchSnapshot;
  myVoteTarget: string | 'SKIP' | null;
  medicShieldTarget: string | null;
  onCastVote: (targetPlayerId: string | 'SKIP') => void;
  onMedicShield: (targetPlayerId: string) => void;
}

export function VotingOverlay({
  snapshot,
  myVoteTarget,
  medicShieldTarget,
  onCastVote,
  onMedicShield,
}: VotingOverlayProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  const [revealStep, setRevealStep] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const isVoting = snapshot.phase === 'VOTING';
  const resolution = snapshot.lastVoteResolution ?? null;
  const totalVotes = resolution
    ? Object.values(resolution.tallies).reduce((a, b) => a + b, 0)
    : 0;

  // Sequential dramatic vote reveal during RESOLUTION (~2.5s chip animation)
  useEffect(() => {
    if (isVoting || !resolution) {
      setRevealStep(0);
      return;
    }
    setRevealStep(0);
    const stepCount = Math.max(1, totalVotes);
    const intervalMs = Math.max(280, Math.floor(2200 / (stepCount + 1)));
    let current = 0;
    const id = setInterval(() => {
      current += 1;
      setRevealStep(current);
      if (current >= stepCount + 1) {
        clearInterval(id);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [isVoting, resolution?.round, totalVotes]);

  const isMedic = snapshot.myState.role === 'MEDIC' && !snapshot.myState.isContained;
  const canVote = isVoting && !snapshot.myState.isContained && myVoteTarget === null;

  const showStamp = !isVoting && resolution && revealStep >= totalVotes + 1;
  const skipTally = resolution?.tallies.SKIP ?? 0;

  // Allocate revealed vote chips across targets sequentially
  const revealedFor = (key: string): number => {
    if (!resolution) return 0;
    let remaining = revealStep;
    for (const [k, count] of Object.entries(resolution.tallies)) {
      const shown = Math.min(count, Math.max(0, remaining));
      if (k === key) return shown;
      remaining -= count;
    }
    return 0;
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerCard}>
        <Text style={styles.kicker}>
          {isVoting ? 'SECRET CONTAINMENT VOTE' : 'BALLOT REVEAL SEQUENCE'}
        </Text>
        <Text style={styles.timer}>
          {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
        </Text>
        <Text style={styles.sub}>
          {snapshot.myState.isContained
            ? 'Contained players cannot vote.'
            : myVoteTarget && isVoting
            ? `Vote locked: ${
                myVoteTarget === 'SKIP'
                  ? 'SKIP'
                  : snapshot.publicPlayers.find((p) => p.playerId === myVoteTarget)
                      ?.displayName ?? myVoteTarget
              }`
            : isVoting
            ? 'Ties result in NO CONTAINMENT.'
            : 'Counting encrypted ballots...'}
        </Text>
      </View>

      {/* Dramatic Verdict Stamp */}
      {showStamp && resolution && (
        <View
          style={[
            styles.stampBox,
            {
              borderColor:
                resolution.outcome === 'CONTAINED'
                  ? COLORS.crimson
                  : resolution.outcome === 'MEDIC_SHIELD_OVERRIDE'
                  ? COLORS.emerald
                  : COLORS.amber,
            },
          ]}
        >
          <Text
            style={[
              styles.stampTitle,
              {
                color:
                  resolution.outcome === 'CONTAINED'
                    ? COLORS.crimson
                    : resolution.outcome === 'MEDIC_SHIELD_OVERRIDE'
                    ? COLORS.emerald
                    : COLORS.amber,
              },
            ]}
          >
            {resolution.outcome === 'CONTAINED'
              ? `CONTAINED: ${
                  snapshot.publicPlayers.find(
                    (p) => p.playerId === resolution.containedPlayerId
                  )?.displayName ?? ''
                }`
              : resolution.outcome === 'MEDIC_SHIELD_OVERRIDE'
              ? 'CONTAINMENT OVERRIDE DETECTED!'
              : 'TIE — NO CONTAINMENT'}
          </Text>
          {resolution.alertMessage && (
            <Text style={styles.stampSub}>{resolution.alertMessage}</Text>
          )}
        </View>
      )}

      <View style={styles.grid}>
        {snapshot.publicPlayers.map((p) => {
          const isSelected = myVoteTarget === p.playerId;
          const isShielded = medicShieldTarget === p.playerId;
          const chipsShown = !isVoting ? revealedFor(p.playerId) : 0;
          return (
            <View
              key={p.playerId}
              style={[
                styles.playerCard,
                p.isContained && styles.containedCard,
                isSelected && styles.selectedCard,
              ]}
            >
              <View style={styles.rowBetween}>
                <View style={styles.playerLeft}>
                  <AgentAvatar avatarId={p.avatarId} color={p.avatarColor} size={30} />
                  <Text style={styles.playerName}>{p.displayName}</Text>
                </View>
                <Text
                  style={[
                    styles.statusPill,
                    { color: p.isContained ? COLORS.violet : COLORS.emerald },
                  ]}
                >
                  {p.isContained ? 'CONTAINED' : p.isConnected ? 'ACTIVE' : 'OFFLINE'}
                </Text>
              </View>

              {/* Animated Revealed Ballot Chips */}
              {!isVoting && chipsShown > 0 && (
                <View style={styles.chipRow}>
                  {Array.from({ length: chipsShown }).map((_, idx) => (
                    <View key={idx} style={styles.voteChip}>
                      <Text style={styles.voteChipText}>VOTE</Text>
                    </View>
                  ))}
                </View>
              )}

              {!p.isContained && isVoting && (
                <View style={styles.btnRow}>
                  <Pressable
                    disabled={!canVote}
                    style={[
                      styles.voteBtn,
                      !canVote && styles.disabledBtn,
                      isSelected && styles.voteBtnSelected,
                    ]}
                    onPress={() => onCastVote(p.playerId)}
                  >
                    <Text style={styles.voteBtnText}>
                      {isSelected ? '✓ Voted' : 'Vote'}
                    </Text>
                  </Pressable>

                  {isMedic && !medicShieldTarget && (
                    <Pressable
                      style={styles.shieldBtn}
                      onPress={() => onMedicShield(p.playerId)}
                    >
                      <Text style={styles.shieldBtnText}>🛡 Shield</Text>
                    </Pressable>
                  )}
                  {isShielded && (
                    <Text style={styles.shieldedTag}>🛡 SHIELDED</Text>
                  )}
                </View>
              )}
            </View>
          );
        })}
      </View>

      {isVoting && !snapshot.myState.isContained && (
        <Pressable
          disabled={!canVote}
          style={[
            styles.skipBtn,
            myVoteTarget === 'SKIP' && styles.selectedCard,
            !canVote && styles.disabledBtn,
          ]}
          onPress={() => onCastVote('SKIP')}
        >
          <Text style={styles.skipText}>
            {myVoteTarget === 'SKIP' ? '✓ Voted SKIP' : 'Vote SKIP (No Containment)'}
          </Text>
        </Pressable>
      )}

      {!isVoting && skipTally > 0 && (
        <View style={styles.skipRevealCard}>
          <Text style={styles.skipText}>
            SKIP Ballots: {revealedFor('SKIP')} / {skipTally}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10, paddingBottom: 24 },
  headerCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  kicker: { color: COLORS.amber, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  timer: { color: COLORS.text, fontSize: 30, fontWeight: '900' },
  sub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
  stampBox: {
    borderWidth: 2,
    borderRadius: 14,
    backgroundColor: COLORS.glassStrong,
    padding: 12,
    alignItems: 'center',
    gap: 3,
  },
  stampTitle: { fontSize: 17, fontWeight: '900', letterSpacing: 1 },
  stampSub: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  grid: { gap: 8 },
  playerCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  playerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  containedCard: { opacity: 0.55 },
  selectedCard: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  playerName: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  statusPill: { fontSize: 10, fontWeight: '800' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  voteChip: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  voteChipText: { color: COLORS.crimson, fontSize: 9, fontWeight: '900' },
  btnRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  voteBtn: {
    flex: 1,
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
  },
  voteBtnSelected: { backgroundColor: COLORS.cyanBg, borderColor: COLORS.cyan },
  voteBtnText: { color: COLORS.text, fontWeight: '800', fontSize: 12 },
  shieldBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 9,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  shieldBtnText: { color: COLORS.emerald, fontWeight: '800', fontSize: 12 },
  shieldedTag: { color: COLORS.emerald, fontWeight: '800', fontSize: 11 },
  skipBtn: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  skipRevealCard: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  skipText: { color: COLORS.amber, fontWeight: '800', fontSize: 13 },
  disabledBtn: { opacity: 0.5 },
});
