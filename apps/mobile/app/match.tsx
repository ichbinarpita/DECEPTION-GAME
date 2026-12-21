import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  getMapLayout3D,
  type DataShard3D,
  type MissionTerminal3D,
  type RoomId,
  type VentLocation3D,
} from '@deception/shared';
import { Arena3D } from '../src/arena3d/Arena3D';
import type { NextTaskIndicator } from '../src/arena3d/FacilityScene3D';
import { RadarMinimap } from '../src/arena3d/RadarMinimap';
import { VirtualThumbstick } from '../src/arena3d/VirtualThumbstick';
import { EndMatchScreen } from '../src/components/EndMatchScreen';
import { FacilityMap } from '../src/components/FacilityMap';
import { FloatingEmotes } from '../src/components/FloatingEmotes';
import { MissionModal } from '../src/components/MissionModal';
import { PhaseBanner } from '../src/components/PhaseBanner';
import { Pinboard } from '../src/components/Pinboard';
import { RoleBriefingModal } from '../src/components/RoleBriefingModal';
import { VotingOverlay } from '../src/components/VotingOverlay';
import {
  IconAlert,
  IconCamera,
  IconMic,
  IconMicOff,
  IconRadar,
  IconSettings,
  IconSpeaker,
  IconSpeakerOff,
  IconTerminal,
} from '../src/components/GameIcons';
import { SettingsHub } from '../src/components/SettingsHub';
import {
  graphicsPixelRatioCap,
  joystickSizePx,
  useSettingsStore,
  useThemePalette,
} from '../src/store/settingsStore';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS, ROLE_INFO, clueBadgeStyle, formatCountdown } from '../src/theme';
import { setAmbientMood } from '../src/utils/feedback';
import { startVoiceRecording, stopVoiceRecording } from '../src/utils/voiceChat';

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
    overheadEmotes,
    typingPlayers,
    arenaPositions,
    activeCctvRooms,
    watchingCctvRoom,
    arenaShards,
    clueLinks,
    techDoorLogs,
    selectedAvatarColor,
    selectedHeadgear,
    selectedVisorTint,
    selectedPet,
    cameraMode,
    setCameraMode,
    toggleCctv,
    callEmergencyMeeting,
    useVent,
    scanShard,
    requestTechDoorLogs,
    clearTechDoorLogs,
    linkClues,
    speakingPlayerIds,
    voiceDeafened,
    toggleVoiceDeafened,
    sendVoiceState,
    sendVoiceClip,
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
    sendArenaPosition,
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
  const [viewMode, setViewMode] = useState<'3D' | '2D'>('3D');
  const [moveVec, setMoveVec] = useState({ dx: 0, dz: 0 });
  const [nearbyTerminal, setNearbyTerminal] = useState<MissionTerminal3D | null>(null);
  const [nextTask, setNextTask] = useState<NextTaskIndicator | null>(null);
  const [localPos, setLocalPos] = useState<{ x: number; z: number } | null>(null);
  const [proximity, setProximity] = useState<{
    nearEmergencyButton: boolean;
    nearCctvConsole: boolean;
    nearTechDesk: boolean;
    nearbyVent: VentLocation3D | null;
    nearbyShard: DataShard3D | null;
  }>({
    nearEmergencyButton: false,
    nearCctvConsole: false,
    nearTechDesk: false,
    nearbyVent: null,
    nearbyShard: null,
  });
  const [briefingOrbitActive, setBriefingOrbitActive] = useState(false);
  const [hudPttActive, setHudPttActive] = useState(false);
  const hudPttHeldRef = useRef(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showEmoteWheel, setShowEmoteWheel] = useState(false);
  const [fpsValue, setFpsValue] = useState(60);

  const settings = useSettingsStore();
  const palette = useThemePalette();

  // Dramatic 3-second 3D Spotlight Orbit cutscene on match BRIEFING reveal
  useEffect(() => {
    if (snapshot?.phase === 'BRIEFING') {
      setBriefingOrbitActive(true);
      const t = setTimeout(() => setBriefingOrbitActive(false), 3200);
      return () => clearTimeout(t);
    }
    setBriefingOrbitActive(false);
    return undefined;
  }, [snapshot?.phase]);

  // Always silence ambient facility audio when leaving the match screen
  useEffect(() => {
    return () => setAmbientMood('OFF', true);
  }, []);

  // Sprint 10B: Adaptive ambient facility audio (CALM vs TENSION on sabotage or final 15s Voting)
  useEffect(() => {
    if (!snapshot || snapshot.phase === 'ENDED' || snapshot.phase === 'LOBBY') {
      setAmbientMood('OFF', soundMuted);
      return;
    }
    const sabNow = snapshot.activeSabotages.some((s) => s.endsAtMs > nowMs);
    const voteUrgent =
      snapshot.phase === 'VOTING' && snapshot.phaseEndsAtMs - nowMs <= 15_000;
    setAmbientMood(sabNow || voteUrgent ? 'TENSION' : 'CALM', soundMuted);
  }, [snapshot?.phase, snapshot?.activeSabotages, snapshot?.phaseEndsAtMs, soundMuted, nowMs]);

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
  const isFullScreen3D = snapshot.phase === 'MISSION' && viewMode === '3D';

  const cycleViewMode = () => {
    if (viewMode === '2D') {
      setViewMode('3D');
      setCameraMode('CLOSE');
    } else if (cameraMode === 'CLOSE') {
      setCameraMode('OVERHEAD');
    } else {
      setViewMode('2D');
    }
  };
  const viewModeLabel =
    viewMode === '2D' ? '2D MAP' : cameraMode === 'CLOSE' ? 'CLOSE 3D' : 'OVERHEAD';

  const lockedRooms = snapshot.activeSabotages
    .filter((s) => s.kind === 'BULKHEAD_LOCK' && s.targetRoom && s.endsAtMs > nowMs)
    .map((s) => s.targetRoom!);
  const blackoutActive = snapshot.activeSabotages.some(
    (s) => s.kind === 'SENSOR_BLACKOUT' && s.endsAtMs > nowMs
  );
  const driftActive = snapshot.activeSabotages.some(
    (s) => s.kind === 'TIMESTAMP_DRIFT' && s.endsAtMs > nowMs
  );
  const myPub = snapshot.publicPlayers.find(
    (p) => p.playerId === snapshot.myState.playerId
  );
  const myColor = myPub?.avatarColor ?? selectedAvatarColor;
  const myName = myPub?.displayName ?? user?.displayName ?? 'You';
  const isSab = snapshot.myState.team === 'SABOTEUR' && !snapshot.myState.isContained;
  const mapLayout3d = getMapLayout3D(snapshot.mapId);
  const completedMissionIds = snapshot.myState.completedMissionIds ?? [];
  const completedMissionSet = new Set(completedMissionIds);
  const roomFallbackCenter = mapLayout3d.rooms[snapshot.myState.currentRoom]?.center ?? { x: 0, z: 0 };
  const radarPos = localPos ?? roomFallbackCenter;
  const ventReady = nowMs >= snapshot.myState.ventCooldownEndsAtMs;
  const roleCutsceneAccent =
    snapshot.myState.team === 'SABOTEUR'
      ? '#F43F5E'
      : snapshot.myState.team === 'NEUTRAL'
      ? '#FACC15'
      : '#22D3EE';

  if (isFullScreen3D) {
    return (
      <View style={styles.fullScreenRoot}>
        <Arena3D
          localPlayerId={snapshot.myState.playerId}
          localDisplayName={myName}
          localColor={myColor}
          localHeadgear={myPub?.headgear ?? selectedHeadgear}
          localVisorTint={myPub?.visorTint ?? selectedVisorTint}
          localPet={myPub?.pet ?? selectedPet}
          graphicsQuality={settings.graphicsQuality}
          reducedMotion={settings.reducedMotion}
          pixelRatioCap={graphicsPixelRatioCap(settings.graphicsQuality)}
          showNameplates={settings.showNameplates}
          overheadEmotes={overheadEmotes}
          onFpsSample={setFpsValue}
          initialRoom={snapshot.myState.currentRoom}
          mapId={snapshot.mapId}
          localContained={snapshot.myState.isContained}
          cameraMode={cameraMode}
          fullScreen
          soundMuted={soundMuted}
          assignedMissionIds={snapshot.myState.assignedMissionIds}
          completedMissionIds={completedMissionIds}
          positions={arenaPositions}
          lockedRooms={lockedRooms}
          blackoutActive={blackoutActive}
          driftActive={driftActive}
          activeCctvRooms={activeCctvRooms}
          watchingCctvRoom={watchingCctvRoom}
          shards={arenaShards}
          moveVector={moveVec}
          onPositionSend={sendArenaPosition}
          onNearbyTerminalChange={setNearbyTerminal}
          onNextTaskChange={setNextTask}
          onLocalPositionChange={setLocalPos}
          onProximityChange={setProximity}
        />

        {/* Live CCTV Green/Cyan Scanline Overlay */}
        {watchingCctvRoom && (
          <View pointerEvents="box-none" style={styles.cctvOverlay}>
            <View style={styles.cctvTopBanner}>
              <Text style={styles.cctvRecText}>
                ● LIVE CCTV · {watchingCctvRoom} CAM
              </Text>
              <Text style={styles.cctvSubText}>
                {blackoutActive ? 'SIGNAL DISRUPTED' : 'FEED ENCRYPTED'}
              </Text>
            </View>
            <View style={styles.cctvControlsRow}>
              {mapLayout3d.cctvRooms.map((rid) => (
                <Pressable
                  key={rid}
                  style={[
                    styles.cctvBtn,
                    watchingCctvRoom === rid && styles.cctvBtnActive,
                  ]}
                  onPress={() => toggleCctv(true, rid)}
                >
                  <Text style={styles.cctvBtnText}>{rid}</Text>
                </Pressable>
              ))}
              <Pressable
                style={[styles.cctvBtn, styles.cctvExitBtn]}
                onPress={() => toggleCctv(false)}
              >
                <Text style={[styles.cctvBtnText, { color: COLORS.crimson }]}>
                  EXIT
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Pulsing Sabotage Danger Vignette */}
        {sabotageActive && (
          <View
            pointerEvents="none"
            style={[
              styles.dangerFrame,
              {
                borderColor: `rgba(244,63,94,${(0.28 + dangerPulse * 0.65).toFixed(2)})`,
              },
            ]}
          />
        )}

        {/* Translucent Floating Top HUD + Live Radar Minimap */}
        <SafeAreaView pointerEvents="box-none" style={styles.floatingTopSafe}>
          <View pointerEvents="box-none" style={styles.floatingTopRow}>
            <View style={styles.floatingLeftStack}>
              <View style={styles.floatingHudBar}>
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
                  <Text style={styles.clock}>
                    {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
                  </Text>
                </View>

                <View style={styles.floatingMetaRow}>
                  <Text style={[styles.roleChip, { color: roleInfo.accent }]}>
                    {roleInfo.label}
                  </Text>
                  <View style={styles.miniControls}>
                    {settings.showFps && (
                      <Text style={{ color: palette.verified, fontSize: 9.5, fontWeight: '800' }}>
                        {fpsValue} FPS
                      </Text>
                    )}
                    <Pressable style={styles.camToggleBtn} onPress={cycleViewMode}>
                      <Text style={styles.camToggleText}>{viewModeLabel}</Text>
                    </Pressable>
                    <Pressable onPress={() => setShowSettingsModal(true)}>
                      <IconSettings size={14} color={palette.accent} />
                    </Pressable>
                    <Pressable onPress={toggleSoundMuted}>
                      {soundMuted ? (
                        <IconSpeakerOff size={15} color={COLORS.textMuted} />
                      ) : (
                        <IconSpeaker size={15} color={COLORS.emerald} />
                      )}
                    </Pressable>
                  </View>
                </View>

                <View style={styles.progressRow}>
                  <Text style={styles.progressLabel}>
                    Integrity {snapshot.facilityProgress}%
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

              <View pointerEvents="none" style={styles.floatingBadgesRow}>
                <View style={styles.roomBadgePill}>
                  <Text style={styles.roomBadgeText}>
                    {snapshot.myState.currentRoom}
                    {blackoutActive ? ' · BLACKOUT' : ''}
                  </Text>
                </View>
                {nextTask && !snapshot.myState.isContained && (
                  <View style={styles.nextTaskPill}>
                    <Text
                      style={{
                        color: COLORS.emerald,
                        fontSize: 11,
                        fontWeight: '900',
                        transform: [
                          { rotate: `${Math.round((nextTask.angleRad * 180) / Math.PI)}deg` },
                        ],
                      }}
                    >
                      ➜
                    </Text>
                    <Text style={styles.nextTaskText}>
                      {nextTask.roomId} ({Math.round(nextTask.distance)}m)
                    </Text>
                  </View>
                )}
              </View>

              {latestTicker && (
                <View
                  pointerEvents="none"
                  style={[
                    styles.floatingTicker,
                    latestTicker.kind === 'SABOTAGE' && {
                      backgroundColor: COLORS.crimsonBg,
                      borderColor: COLORS.crimson,
                    },
                  ]}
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
                      fontSize: 10,
                      fontWeight: '800',
                    }}
                  >
                    ▸ {latestTicker.text}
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
            </View>

            {settings.showMinimap && (
              <RadarMinimap
                localX={radarPos.x}
                localZ={radarPos.z}
                mapId={snapshot.mapId}
                nextTaskMissionId={
                  !snapshot.myState.isContained ? nextTask?.missionId ?? null : null
                }
                blackoutActive={blackoutActive}
                size={88}
              />
            )}
          </View>
        </SafeAreaView>

        {/* Floating Virtual Thumbstick (Respects Left/Right Handedness, Size & Opacity) */}
        <View
          style={[
            styles.floatingThumbstick,
            settings.controlHandedness === 'RIGHT_STICK' && { left: undefined, right: 16 },
          ]}
        >
          <VirtualThumbstick
            size={joystickSizePx(settings.joystickSize)}
            opacity={settings.joystickOpacity}
            onMoveChange={setMoveVec}
          />
        </View>

        {/* Bottom Context Actions + Emote Wheel + HOLD/TOGGLE Mic Pill */}
        <View
          style={[
            styles.floatingActions,
            settings.controlHandedness === 'RIGHT_STICK' && { right: undefined, left: 16, alignItems: 'flex-start' },
          ]}
        >
          {showEmoteWheel && (
            <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {(['WAVE', 'SUS', 'FOLLOW', 'ALERT', 'CHEER'] as const).map((em) => (
                <Pressable
                  key={em}
                  style={{
                    backgroundColor: palette.glassStrong,
                    borderWidth: 1,
                    borderColor: palette.accent,
                    borderRadius: 2,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                  }}
                  onPress={() => {
                    sendEmote(em);
                    setShowEmoteWheel(false);
                  }}
                >
                  <Text style={{ color: palette.accent, fontSize: 9.5, fontWeight: '800' }}>{em}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <Pressable
            style={{
              backgroundColor: palette.glassStrong,
              borderWidth: 1,
              borderColor: palette.accent,
              borderRadius: 3,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
            onPress={() => setShowEmoteWheel((v) => !v)}
          >
            <Text style={{ color: palette.accent, fontSize: 10, fontWeight: '800' }}>EMOTES</Text>
          </Pressable>
          {!snapshot.myState.isContained && (
            <Pressable
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: hudPttActive ? COLORS.crimson : COLORS.glassStrong,
                borderWidth: 1.5,
                borderColor: hudPttActive ? COLORS.text : COLORS.emerald,
                borderRadius: 3,
                paddingHorizontal: 11,
                paddingVertical: 8,
              }}
              onPress={
                settings.micMode === 'TOGGLE'
                  ? async () => {
                      if (!hudPttActive) {
                        if (await startVoiceRecording()) {
                          setHudPttActive(true);
                          sendVoiceState(true, true);
                        }
                      } else {
                        setHudPttActive(false);
                        sendVoiceState(false, false);
                        const clip = await stopVoiceRecording();
                        if (clip) sendVoiceClip(clip);
                      }
                    }
                  : undefined
              }
              onPressIn={
                settings.micMode === 'HOLD'
                  ? async () => {
                      hudPttHeldRef.current = true;
                      const ok = await startVoiceRecording();
                      if (!hudPttHeldRef.current) {
                        if (ok) await stopVoiceRecording();
                        setHudPttActive(false);
                        sendVoiceState(false, false);
                        return;
                      }
                      if (ok) {
                        setHudPttActive(true);
                        sendVoiceState(true, true);
                      }
                    }
                  : undefined
              }
              onPressOut={
                settings.micMode === 'HOLD'
                  ? async () => {
                      hudPttHeldRef.current = false;
                      if (!hudPttActive) return;
                      setHudPttActive(false);
                      sendVoiceState(false, false);
                      const clip = await stopVoiceRecording();
                      if (clip) sendVoiceClip(clip);
                    }
                  : undefined
              }
            >
              {hudPttActive ? (
                <IconMic size={14} color={COLORS.text} />
              ) : (
                <IconMicOff size={14} color={COLORS.emerald} />
              )}
              <Text style={{ color: hudPttActive ? COLORS.text : COLORS.emerald, fontSize: 10.5, fontWeight: '800' }}>
                {hudPttActive ? 'TX LIVE' : settings.micMode === 'TOGGLE' ? 'TAP MIC' : 'HOLD PTT'}
              </Text>
            </Pressable>
          )}

          {!watchingCctvRoom && !snapshot.myState.isContained && proximity.nearbyShard && (
            <Pressable
              style={[styles.shardBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
              onPress={() => scanShard(proximity.nearbyShard!.shardId)}
            >
              <IconRadar size={13} color="#0A0B0D" />
              <Text style={styles.shardBtnText}>SCAN SHARD</Text>
            </Pressable>
          )}

          {!watchingCctvRoom &&
            !snapshot.myState.isContained &&
            proximity.nearEmergencyButton &&
            !snapshot.myState.emergencyMeetingUsed && (
              <Pressable
                style={[styles.emergencyBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
                onPress={callEmergencyMeeting}
              >
                <IconAlert size={13} color={COLORS.text} />
                <Text style={styles.emergencyBtnText}>EMERGENCY</Text>
              </Pressable>
            )}

          {!watchingCctvRoom && !snapshot.myState.isContained && proximity.nearCctvConsole && (
            <Pressable
              style={[styles.cctvConsoleBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
              onPress={() => toggleCctv(true, 'HUB')}
            >
              <IconCamera size={13} color={COLORS.emerald} />
              <Text style={styles.cctvConsoleBtnText}>WATCH CAMS</Text>
            </Pressable>
          )}

          {!watchingCctvRoom &&
            !snapshot.myState.isContained &&
            snapshot.myState.role === 'TECHNICIAN' &&
            proximity.nearTechDesk && (
              <Pressable
                style={[styles.shardBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
                onPress={requestTechDoorLogs}
              >
                <IconTerminal size={13} color="#0A0B0D" />
                <Text style={styles.shardBtnText}>DOOR LOGS</Text>
              </Pressable>
            )}

          {!watchingCctvRoom &&
            isSab &&
            proximity.nearbyVent &&
            ventReady && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {proximity.nearbyVent.linkedRooms.map((target) => (
                  <Pressable
                    key={target}
                    style={styles.ventBtn}
                    onPress={() => useVent(target)}
                  >
                    <Text style={styles.ventBtnText}>VENT → {target}</Text>
                  </Pressable>
                ))}
              </View>
            )}

          {!watchingCctvRoom &&
            !snapshot.myState.isContained &&
            nearbyTerminal &&
            !completedMissionSet.has(nearbyTerminal.missionId) && (
              <Pressable
                style={[styles.useTerminalBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
                onPress={() => {
                  if (completedMissionSet.has(nearbyTerminal.missionId)) return;
                  setActiveMission({
                    missionId: nearbyTerminal.missionId,
                    room: nearbyTerminal.roomId,
                  });
                }}
              >
                <IconTerminal size={13} color="#0A0B0D" />
                <Text style={styles.useTerminalText}>USE TERMINAL</Text>
              </Pressable>
            )}

          {isSab && (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable
                disabled={(snapshot.myState.disruptionEnergy ?? 0) < 35}
                style={[
                  styles.sabPill,
                  (snapshot.myState.disruptionEnergy ?? 0) < 35 && { opacity: 0.4 },
                ]}
                onPress={() =>
                  triggerSabotage('SENSOR_BLACKOUT', snapshot.myState.currentRoom)
                }
              >
                <Text style={styles.sabPillText}>BLACKOUT</Text>
              </Pressable>
              <Pressable
                disabled={(snapshot.myState.disruptionEnergy ?? 0) < 30}
                style={[
                  styles.sabPill,
                  (snapshot.myState.disruptionEnergy ?? 0) < 30 && { opacity: 0.4 },
                ]}
                onPress={() =>
                  triggerSabotage('BULKHEAD_LOCK', snapshot.myState.currentRoom)
                }
              >
                <Text style={styles.sabPillText}>LOCK</Text>
              </Pressable>
            </View>
          )}

          {snapshot.myState.isContained && snapshot.myState.diagnosticPingAvailable && (
            <Pressable
              style={styles.pingPill}
              onPress={() => triggerDiagnosticPing(snapshot.myState.currentRoom)}
            >
              <Text style={styles.pingPillText}>📡 PING</Text>
            </Pressable>
          )}
        </View>

        <PhaseBanner phase={snapshot.phase} round={snapshot.round} />
        <FloatingEmotes items={floatingEmotes} />

        {/* Technician Private Door Logs Overlay */}
        {techDoorLogs && (
          <Pressable style={styles.techModalWrap} onPress={clearTechDoorLogs}>
            <View style={styles.techModalCard}>
              <Text style={styles.techModalTitle}>📋 SENSOR DOOR LOGS (LAST 3)</Text>
              {techDoorLogs.length === 0 ? (
                <Text style={styles.mutedSmall}>No door crossings recorded yet.</Text>
              ) : (
                techDoorLogs.map((entry, idx) => (
                  <Text key={`${entry.doorId}_${idx}`} style={styles.techLogLine}>
                    • {entry.doorId} → {entry.roomId}: {entry.actorName} ({entry.timeWindow})
                  </Text>
                ))
              )}
              <Text style={styles.mutedSmall}>Tap anywhere to close</Text>
            </View>
          </Pressable>
        )}

        <MissionModal
          visible={activeMission !== null}
          missionId={activeMission?.missionId ?? null}
          room={activeMission?.room ?? snapshot.myState.currentRoom}
          soundMuted={soundMuted}
          onClose={() => setActiveMission(null)}
          onSubmit={(missionId, solutionHash, elapsedMs) => {
            submitTask(missionId, solutionHash, elapsedMs);
            setActiveMission(null);
            setNearbyTerminal((prev) => (prev?.missionId === missionId ? null : prev));
          }}
        />

        {showSettingsModal && (
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: palette.bg,
            }}
          >
            <SafeAreaView style={{ flex: 1 }}>
              <SettingsHub
                title="IN-MATCH SETTINGS"
                onClose={() => setShowSettingsModal(false)}
              />
            </SafeAreaView>
          </View>
        )}
      </View>
    );
  }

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
              {snapshot.phase === 'MISSION' && (
                <Pressable
                  style={styles.camToggleBtn}
                  onPress={cycleViewMode}
                >
                  <Text style={styles.camToggleText}>{viewModeLabel}</Text>
                </Pressable>
              )}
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
            <View style={{ flex: 1, position: 'relative' }}>
              <View pointerEvents="none" style={styles.cutsceneBg}>
                <Arena3D
                  localPlayerId={snapshot.myState.playerId}
                  localDisplayName={myName}
                  localColor={myColor}
                  localHeadgear={myPub?.headgear ?? selectedHeadgear}
                  localVisorTint={myPub?.visorTint ?? selectedVisorTint}
                  localPet={myPub?.pet ?? selectedPet}
                  graphicsQuality={settings.graphicsQuality}
                  reducedMotion={settings.reducedMotion}
                  pixelRatioCap={graphicsPixelRatioCap(settings.graphicsQuality)}
                  initialRoom={snapshot.myState.currentRoom}
                  mapId={snapshot.mapId}
                  localContained={false}
                  cameraMode="CLOSE"
                  fullScreen
                  soundMuted
                  positions={arenaPositions}
                  lockedRooms={[]}
                  blackoutActive={false}
                  cutsceneActive={briefingOrbitActive}
                  cutsceneAccentColor={roleCutsceneAccent}
                  moveVector={{ dx: 0, dz: 0 }}
                  onPositionSend={() => {}}
                  onNearbyTerminalChange={() => {}}
                />
              </View>
              <RoleBriefingModal snapshot={snapshot} />
            </View>
          )}

          {snapshot.phase === 'MISSION' && viewMode === '2D' && (
            <FacilityMap
              snapshot={snapshot}
              colorblindMode={colorblindMode}
              onMove={moveToRoom}
              onOpenMission={(missionId, room) => {
                if (completedMissionSet.has(missionId)) return;
                setActiveMission({ missionId, room });
              }}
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
              clueLinks={clueLinks}
              analystAudited={analystAudited}
              readyToVoteSent={readyToVoteSent}
              colorblindMode={colorblindMode}
              onShareClue={shareClue}
              onForgeClue={forgeClue}
              onReactToClue={reactToClue}
              onLinkClues={linkClues}
              onAnalystAudit={analystAudit}
              onSendChat={sendChat}
              onSendWhisper={sendWhisper}
              onSendEmote={sendEmote}
              onTyping={sendTyping}
              speakingPlayerIds={speakingPlayerIds}
              voiceDeafened={voiceDeafened}
              onToggleDeafen={toggleVoiceDeafened}
              onVoiceState={sendVoiceState}
              onVoiceClip={sendVoiceClip}
              onReadyToVote={markReadyToVote}
              onBlockUser={blockUser}
              onReportPlayer={(reportedUserId, category, chatExcerpt) => {
                void reportPlayer(reportedUserId, category, chatExcerpt);
              }}
            />
          )}

          {(snapshot.phase === 'VOTING' || snapshot.phase === 'RESOLUTION') && (
            <View style={{ flex: 1, position: 'relative' }}>
              {snapshot.phase === 'RESOLUTION' &&
                snapshot.lastVoteResolution?.outcome === 'CONTAINED' &&
                snapshot.lastVoteResolution.containedPlayerId && (
                  <View pointerEvents="none" style={styles.cutsceneBg}>
                    <Arena3D
                      localPlayerId={snapshot.myState.playerId}
                      localDisplayName={myName}
                      localColor={myColor}
                      localHeadgear={myPub?.headgear ?? selectedHeadgear}
                      localVisorTint={myPub?.visorTint ?? selectedVisorTint}
                      localPet={myPub?.pet ?? selectedPet}
                      graphicsQuality={settings.graphicsQuality}
                      reducedMotion={settings.reducedMotion}
                      pixelRatioCap={graphicsPixelRatioCap(settings.graphicsQuality)}
                      initialRoom={snapshot.myState.currentRoom}
                      mapId={snapshot.mapId}
                      localContained={snapshot.myState.isContained}
                      cameraMode="OVERHEAD"
                      fullScreen
                      soundMuted
                      positions={arenaPositions}
                      lockedRooms={[]}
                      blackoutActive={false}
                      containedPodTargetId={snapshot.lastVoteResolution.containedPlayerId}
                      moveVector={{ dx: 0, dz: 0 }}
                      onPositionSend={() => {}}
                      onNearbyTerminalChange={() => {}}
                    />
                  </View>
                )}
              <VotingOverlay
                snapshot={snapshot}
                myVoteTarget={myVoteTarget}
                medicShieldTarget={medicShieldTarget}
                onCastVote={castVote}
                onMedicShield={medicShield}
              />
            </View>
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

        {/* Technician Private Door Logs Overlay */}
        {techDoorLogs && (
          <Pressable style={styles.techModalWrap} onPress={clearTechDoorLogs}>
            <View style={styles.techModalCard}>
              <Text style={styles.techModalTitle}>📋 SENSOR DOOR LOGS (LAST 3)</Text>
              {techDoorLogs.length === 0 ? (
                <Text style={styles.mutedSmall}>No door crossings recorded yet.</Text>
              ) : (
                techDoorLogs.map((entry, idx) => (
                  <Text key={`${entry.doorId}_${idx}`} style={styles.techLogLine}>
                    • {entry.doorId} → {entry.roomId}: {entry.actorName} ({entry.timeWindow})
                  </Text>
                ))
              )}
              <Text style={styles.mutedSmall}>Tap anywhere to close</Text>
            </View>
          </Pressable>
        )}

        <MissionModal
          visible={activeMission !== null}
          missionId={activeMission?.missionId ?? null}
          room={activeMission?.room ?? snapshot.myState.currentRoom}
          soundMuted={soundMuted}
          onClose={() => setActiveMission(null)}
          onSubmit={(missionId, solutionHash, elapsedMs) => {
            submitTask(missionId, solutionHash, elapsedMs);
            setActiveMission(null);
            setNearbyTerminal((prev) => (prev?.missionId === missionId ? null : prev));
          }}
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
  fullScreenRoot: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#060A13',
  },
  dangerFrame: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 3,
  },
  floatingTopSafe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 10,
    paddingTop: 6,
  },
  floatingTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  floatingLeftStack: {
    flex: 1,
    gap: 6,
  },
  floatingHudBar: {
    backgroundColor: 'rgba(6,10,19,0.74)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 4,
  },
  floatingMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  miniControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  camToggleBtn: {
    borderWidth: 1,
    borderColor: COLORS.cyan,
    backgroundColor: COLORS.cyanBg,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  camToggleText: { color: COLORS.cyan, fontSize: 9.5, fontWeight: '900' },
  floatingBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  roomBadgePill: {
    backgroundColor: 'rgba(6,10,19,0.76)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  roomBadgeText: { color: COLORS.cyan, fontSize: 10.5, fontWeight: '900' },
  nextTaskPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(6,10,19,0.8)',
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  nextTaskText: { color: COLORS.emerald, fontSize: 10, fontWeight: '900' },
  floatingTicker: {
    backgroundColor: 'rgba(11,18,32,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
    borderRadius: 8,
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  floatingThumbstick: {
    position: 'absolute',
    bottom: 20,
    left: 16,
  },
  floatingActions: {
    position: 'absolute',
    bottom: 24,
    right: 12,
    maxWidth: '56%',
    gap: 8,
    alignItems: 'flex-end',
  },
  useTerminalBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 2,
    borderColor: '#A7F3D0',
  },
  useTerminalText: { color: '#060A13', fontWeight: '900', fontSize: 12 },
  sabPill: {
    backgroundColor: 'rgba(244,63,94,0.22)',
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  sabPillText: { color: COLORS.crimson, fontSize: 10, fontWeight: '900' },
  pingPill: {
    backgroundColor: COLORS.violet,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  pingPillText: { color: '#060A13', fontWeight: '900', fontSize: 11 },
  cutsceneBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.48,
    borderRadius: 14,
    overflow: 'hidden',
  },
  cctvOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 3,
    borderColor: 'rgba(16,185,129,0.75)',
    backgroundColor: 'rgba(6,78,59,0.14)',
    justifyContent: 'space-between',
    paddingTop: 120,
    paddingBottom: 34,
    paddingHorizontal: 16,
  },
  cctvTopBanner: {
    alignSelf: 'center',
    backgroundColor: 'rgba(2,6,23,0.82)',
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignItems: 'center',
  },
  cctvRecText: { color: COLORS.emerald, fontWeight: '900', fontSize: 12, letterSpacing: 1.5 },
  cctvSubText: { color: COLORS.cyan, fontWeight: '700', fontSize: 9.5, letterSpacing: 1 },
  cctvControlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  cctvBtn: {
    backgroundColor: 'rgba(2,6,23,0.88)',
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  cctvBtnActive: { backgroundColor: 'rgba(16,185,129,0.32)', borderColor: '#6EE7B7' },
  cctvExitBtn: { borderColor: COLORS.crimson },
  cctvBtnText: { color: COLORS.emerald, fontWeight: '900', fontSize: 11.5 },
  emergencyBtn: {
    backgroundColor: '#EF4444',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: '#FCA5A5',
  },
  emergencyBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12 },
  cctvConsoleBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  cctvConsoleBtnText: { color: COLORS.emerald, fontWeight: '900', fontSize: 11.5 },
  shardBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1.5,
    borderColor: '#CFFAFE',
  },
  shardBtnText: { color: '#060A13', fontWeight: '900', fontSize: 11.5 },
  ventBtn: {
    backgroundColor: 'rgba(15,23,42,0.9)',
    borderWidth: 1.5,
    borderColor: COLORS.amber,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  ventBtnText: { color: COLORS.amber, fontWeight: '900', fontSize: 10.5 },
  techModalWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(2,6,23,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  techModalCard: {
    width: '100%',
    backgroundColor: COLORS.glassStrong,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    borderRadius: 16,
    padding: 18,
    gap: 8,
  },
  techModalTitle: { color: '#38BDF8', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  techLogLine: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
});
