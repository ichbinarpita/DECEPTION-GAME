import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot } from '@deception/shared';
import { COLORS, formatCountdown } from '../theme';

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
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const isVoting = snapshot.phase === 'VOTING';
  const isMedic = snapshot.myState.role === 'MEDIC' && !snapshot.myState.isContained;
  const canVote = isVoting && !snapshot.myState.isContained && myVoteTarget === null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerCard}>
        <Text style={styles.kicker}>
          {isVoting ? 'SECRET CONTAINMENT VOTE' : 'VOTE RESOLUTION'}
        </Text>
        <Text style={styles.timer}>
          {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
        </Text>
        <Text style={styles.sub}>
          {snapshot.myState.isContained
            ? 'Contained players cannot vote.'
            : myVoteTarget
            ? `Vote locked: ${
                myVoteTarget === 'SKIP'
                  ? 'SKIP'
                  : snapshot.publicPlayers.find((p) => p.playerId === myVoteTarget)
                      ?.displayName ?? myVoteTarget
              }`
            : 'Ties result in NO CONTAINMENT.'}
        </Text>
      </View>

      <View style={styles.grid}>
        {snapshot.publicPlayers.map((p) => {
          const isSelected = myVoteTarget === p.playerId;
          const isShielded = medicShieldTarget === p.playerId;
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
                <Text style={styles.playerName}>{p.displayName}</Text>
                <Text
                  style={[
                    styles.statusPill,
                    { color: p.isContained ? COLORS.violet : COLORS.emerald },
                  ]}
                >
                  {p.isContained ? 'CONTAINED' : p.isConnected ? 'ACTIVE' : 'OFFLINE'}
                </Text>
              </View>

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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingBottom: 24 },
  headerCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    gap: 4,
  },
  kicker: { color: COLORS.amber, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  timer: { color: COLORS.text, fontSize: 32, fontWeight: '900' },
  sub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
  grid: { gap: 8 },
  playerCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  containedCard: { opacity: 0.55 },
  selectedCard: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  playerName: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  statusPill: { fontSize: 10, fontWeight: '800' },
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
    paddingVertical: 13,
    alignItems: 'center',
  },
  skipText: { color: COLORS.amber, fontWeight: '800', fontSize: 13 },
  disabledBtn: { opacity: 0.5 },
});
