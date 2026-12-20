import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RoomId } from '@deception/shared';
import { EndMatchScreen } from '../src/components/EndMatchScreen';
import { FacilityMap } from '../src/components/FacilityMap';
import { FloatingEmotes } from '../src/components/FloatingEmotes';
import { MissionModal } from '../src/components/MissionModal';
import { PhaseBanner } from '../src/components/PhaseBanner';
import { Pinboard } from '../src/components/Pinboard';
import { RoleBriefingModal } from '../src/components/RoleBriefingModal';
import { VotingOverlay } from '../src/components/VotingOverlay';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS, ROLE_INFO, clueBadgeStyle, formatCountdown } from '../src/theme';

export default function MatchScreen() {
  const router = useRouter();
  const {
    user,
    lobby,
    snapshot,
    truthTimeline,
    chatMessages,
    whisperMessages,
    connected,
    errorBanner,
    alertBanner,
    myVoteTarget,
    medicShieldTarget,
    analystAudited,
    readyToVoteSent,
    colorblindMode,
    soundMuted,
    latestTicker,
    floatingEmotes,
    typingPlayers,
    clearError,
    clearAlert,
    toggleSoundMuted,
    moveToRoom,
    submitTask,
    triggerSabotage,
    triggerDiagnosticPing,
    medicShield,
    analystAudit,
    shareClue,
    forgeClue,
    reactToClue,
    sendChat,
    sendWhisper,
    sendEmote,
    sendTyping,
    castVote,
    markReadyToVote,
    rematchRoom,
    blockUser,
    reportPlayer,
    leaveToHome,
  } = useMatchStore();

  const [nowMs, setNowMs] = useState(Date.now());
  const [activeMission, setActiveMission] = useState<{
    missionId: string;
    room: RoomId;
  } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Auto-navigate all connected players back to Lobby when host triggers 1-Tap Rematch
  useEffect(() => {
    if (!snapshot && lobby && lobby.status === 'LOBBY') {
      router.replace('/lobby');
    }
  }, [snapshot, lobby, router]);

  if (!snapshot) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.muted}>Syncing match snapshot...</Text>
          <Pressable style={styles.backBtn} onPress={() => router.replace('/')}>
            <Text style={styles.backBtnText}>Return Home</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const roleInfo = ROLE_INFO[snapshot.myState.role];
  const sabotageActive = snapshot.activeSabotages.some((s) => s.endsAtMs > nowMs);
  const dangerPulse = sabotageActive ? (Math.sin(nowMs / 180) + 1) / 2 : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View
        style={[
          styles.wrapper,
          sabotageActive && {
            borderWidth: 2,
            borderColor: `rgba(244,63,94,${(0.28 + dangerPulse * 0.65).toFixed(2)})`,
            borderRadius: 12,
          },
        ]}
      >
        {/* Sticky Tactical HUD */}
        <View style={styles.hud}>
          <View style={styles.hudTop}>
            <View style={styles.hudLeft}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: connected ? COLORS.emerald : COLORS.crimson },
                ]}
              />
              <Text style={styles.phasePill}>
                R{snapshot.round}/{snapshot.maxRounds} · {snapshot.phase}
              </Text>
            </View>
            <Text style={[styles.roleChip, { color: roleInfo.accent }]}>
              {roleInfo.label}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable onPress={toggleSoundMuted}>
                <Text style={{ fontSize: 13 }}>{soundMuted ? '🔇' : '🔊'}</Text>
              </Pressable>
              <Text style={styles.clock}>
                {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
              </Text>
            </View>
          </View>

          <View style={styles.progressRow}>
            <Text style={styles.progressLabel}>
              Facility Integrity {snapshot.facilityProgress}%
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.min(100, snapshot.facilityProgress)}%` },
                ]}
              />
            </View>
          </View>
        </View>

        {/* Compact Live Facility Ticker */}
        {latestTicker && (
          <View
            style={{
              backgroundColor:
                latestTicker.kind === 'SABOTAGE' ? COLORS.crimsonBg : 'rgba(11,18,32,0.88)',
              borderWidth: 1,
              borderColor:
                latestTicker.kind === 'SABOTAGE' ? COLORS.crimson : 'rgba(148,163,184,0.2)',
              borderRadius: 8,
              paddingVertical: 4,
              paddingHorizontal: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                color:
                  latestTicker.kind === 'SABOTAGE'
                    ? COLORS.crimson
                    : latestTicker.kind === 'MISSION'
                    ? COLORS.emerald
                    : COLORS.amber,
                fontSize: 10.5,
                fontWeight: '800',
              }}
            >
              ▸ LIVE: {latestTicker.text}
            </Text>
          </View>
        )}

        {errorBanner && (
          <Pressable style={styles.errorBanner} onPress={clearError}>
            <Text style={styles.errorText}>⚠ {errorBanner}</Text>
          </Pressable>
        )}

        {alertBanner && (
          <Pressable style={styles.alertBanner} onPress={clearAlert}>
            <Text style={styles.alertText}>{alertBanner}</Text>
          </Pressable>
        )}

        {/* Phase-Driven Screen Body */}
        <View style={styles.body}>
          {snapshot.phase === 'BRIEFING' && (
            <RoleBriefingModal snapshot={snapshot} />
          )}

          {snapshot.phase === 'MISSION' && (
            <FacilityMap
              snapshot={snapshot}
              colorblindMode={colorblindMode}
              onMove={moveToRoom}
              onOpenMission={(missionId, room) => setActiveMission({ missionId, room })}
              onSabotage={triggerSabotage}
              onDiagnosticPing={triggerDiagnosticPing}
            />
          )}

          {snapshot.phase === 'EVIDENCE' && (
            <ScrollView contentContainerStyle={styles.evidenceWrap}>
              <View style={styles.evidenceHeader}>
                <Text style={styles.evidenceKicker}>EVIDENCE SYNC</Text>
                <Text style={styles.evidenceTitle}>
                  New Pocket Case File Clues
                </Text>
                <Text style={styles.mutedSmall}>
                  Cross-reference these before pinning during Discussion.
                </Text>
              </View>
              {snapshot.myState.privateClues.map((clue) => {
                const badge = clueBadgeStyle(clue.visibleType, colorblindMode);
                return (
                  <View key={clue.clueId} style={styles.evidenceCard}>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.color }]}>
                        {badge.label} · R{clue.round}
                      </Text>
                    </View>
                    <Text style={styles.clueHeadline}>{clue.headline}</Text>
                  </View>
                );
              })}
            </ScrollView>
          )}

          {snapshot.phase === 'DISCUSSION' && (
            <Pinboard
              snapshot={snapshot}
              chatMessages={chatMessages}
              whisperMessages={whisperMessages}
              typingPlayers={typingPlayers}
              analystAudited={analystAudited}
              readyToVoteSent={readyToVoteSent}
              colorblindMode={colorblindMode}
              onShareClue={shareClue}
              onForgeClue={forgeClue}
              onReactToClue={reactToClue}
              onAnalystAudit={analystAudit}
              onSendChat={sendChat}
              onSendWhisper={sendWhisper}
              onSendEmote={sendEmote}
              onTyping={sendTyping}
              onReadyToVote={markReadyToVote}
              onBlockUser={blockUser}
              onReportPlayer={(reportedUserId, category, chatExcerpt) => {
                void reportPlayer(reportedUserId, category, chatExcerpt);
              }}
            />
          )}

          {(snapshot.phase === 'VOTING' || snapshot.phase === 'RESOLUTION') && (
            <VotingOverlay
              snapshot={snapshot}
              myVoteTarget={myVoteTarget}
              medicShieldTarget={medicShieldTarget}
              onCastVote={castVote}
              onMedicShield={medicShield}
            />
          )}

          {snapshot.phase === 'ENDED' && (
            <EndMatchScreen
              snapshot={snapshot}
              timeline={truthTimeline}
              isHost={Boolean(user && lobby && lobby.hostUserId === user.id)}
              onRematch={() => {
                void rematchRoom();
              }}
              onReturnHome={() => {
                leaveToHome();
                router.replace('/');
              }}
            />
          )}
        </View>

        <PhaseBanner phase={snapshot.phase} round={snapshot.round} />
        <FloatingEmotes items={floatingEmotes} />

        <MissionModal
          visible={activeMission !== null}
          missionId={activeMission?.missionId ?? null}
          room={activeMission?.room ?? snapshot.myState.currentRoom}
          onClose={() => setActiveMission(null)}
          onSubmit={submitTask}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  muted: { color: COLORS.textMuted, fontSize: 14 },
  mutedSmall: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
  backBtn: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  backBtnText: { color: '#060A13', fontWeight: '800' },
  wrapper: { flex: 1, paddingHorizontal: 12, paddingTop: 6, gap: 8 },
  hud: {
    backgroundColor: COLORS.glassStrong,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 6,
  },
  hudTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hudLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  phasePill: { color: COLORS.text, fontWeight: '800', fontSize: 12 },
  roleChip: { fontWeight: '800', fontSize: 11 },
  clock: { color: COLORS.amber, fontWeight: '900', fontSize: 13 },
  progressRow: { gap: 3 },
  progressLabel: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
  progressTrack: {
    height: 6,
    borderRadius: 4,
    backgroundColor: 'rgba(148,163,184,0.2)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: COLORS.emerald },
  errorBanner: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  errorText: { color: COLORS.crimson, fontSize: 11, fontWeight: '700' },
  alertBanner: {
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  alertText: { color: COLORS.cyan, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  body: { flex: 1 },
  evidenceWrap: { gap: 10, paddingBottom: 24 },
  evidenceHeader: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  evidenceKicker: { color: COLORS.cyan, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  evidenceTitle: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  evidenceCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  clueHeadline: { color: COLORS.text, fontSize: 13, lineHeight: 18 },
});
