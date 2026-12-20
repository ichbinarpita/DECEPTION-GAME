import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  COMPANION_PET_IDS,
  COSMETIC_HEADGEAR_IDS,
  VISOR_TINT_IDS,
} from '@deception/shared';
import { CharacterStage3D } from '../src/arena3d/CharacterStage3D';
import type { StageCharacterInput } from '../src/arena3d/CharacterStageScene3D';
import { AgentAvatar } from '../src/components/AgentAvatar';
import { IconBot, IconLock, IconRadar, IconShield } from '../src/components/GameIcons';
import { ReportModal } from '../src/components/ReportModal';
import { useMatchStore } from '../src/store/matchStore';
import { CHAOS_PRESETS, COLORS, FONTS } from '../src/theme';

export default function LobbyScreen() {
  const router = useRouter();
  const {
    user,
    lobby,
    snapshot,
    connected,
    errorBanner,
    selectedAvatarId,
    selectedAvatarColor,
    selectedHeadgear,
    selectedVisorTint,
    selectedPet,
    setAvatarSelection,
    clearError,
    toggleReady,
    updatePreset,
    updateMapId,
    updateWildcards,
    updateCustomRules,
    updateRoomVisibility,
    manageBots,
    startMatch,
    leaveToHome,
    blockUser,
    reportPlayer,
  } = useMatchStore();
  const [reportTarget, setReportTarget] = useState<{
    userId: string;
    name: string;
  } | null>(null);
  const [showCustomRules, setShowCustomRules] = useState(false);

  const squad3D = useMemo<StageCharacterInput[]>(() => {
    if (!lobby) return [];
    return lobby.players.map((p) => ({
      id: p.userId,
      displayName: p.displayName,
      color: p.avatarColor,
      headgear: p.headgear,
      visorTint: p.visorTint,
      pet: p.pet,
      isReady: p.isReady,
    }));
  }, [lobby]);

  useEffect(() => {
    if (snapshot) {
      router.replace('/match');
    }
  }, [snapshot, router]);

  if (!lobby || !user) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.muted}>No active lobby.</Text>
          <Pressable style={styles.btn} onPress={() => router.replace('/')}>
            <Text style={styles.btnText}>Back Home</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const me = lobby.players.find((p) => p.userId === user.id);
  const isHost = lobby.hostUserId === user.id;
  const allReady = lobby.players.every((p) => p.isReady);
  const canStart =
    isHost && lobby.players.length >= 4 && lobby.players.length <= 8 && allReady;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topRow}>
          <Pressable
            onPress={() => {
              leaveToHome();
              router.replace('/');
            }}
          >
            <Text style={styles.backText}>← Leave</Text>
          </Pressable>
          <View style={styles.connPill}>
            <View
              style={[
                styles.dot,
                { backgroundColor: connected ? COLORS.emerald : COLORS.crimson },
              ]}
            />
            <Text style={styles.connText}>{connected ? 'LIVE' : 'CONNECTING'}</Text>
          </View>
        </View>

        {/* Live 3D Squad Hangar */}
        <View style={styles.hangarFrame}>
          <CharacterStage3D
            mode="LOBBY"
            height={175}
            accentColor={lobby.visibility === 'PUBLIC' ? COLORS.emerald : COLORS.amber}
            squad={squad3D}
          />
          <View pointerEvents="none" style={styles.hangarStrip}>
            <Text style={styles.hangarLabel}>
              {lobby.visibility === 'PUBLIC' ? 'PUBLIC HANGAR' : 'CLASSIFIED BAY'} // {lobby.roomCode}
            </Text>
            <Text style={styles.hangarSub}>
              {lobby.players.filter((p) => p.isReady).length}/{lobby.players.length} READY
            </Text>
          </View>
        </View>

        <View style={styles.codeCard}>
          <Text style={styles.codeLabel}>
            {lobby.visibility === 'PUBLIC' ? 'PUBLIC LOBBY ACCESS KEY' : 'PRIVATE ROOM ACCESS KEY'}
          </Text>
          <Text style={styles.codeValue}>{lobby.roomCode}</Text>
          <Text style={styles.codeSub}>
            Share key with 4–8 operatives to deploy
          </Text>
        </View>

        {lobby.matchmakingCountdownSec !== null && (
          <View style={styles.countdownBanner}>
            <Text style={styles.countdownText}>
              ⏱ Match starts in {lobby.matchmakingCountdownSec}s
              {lobby.autoFillBots
                ? ` — auto-filling AI bots to ${lobby.targetPlayers}`
                : ''}
            </Text>
          </View>
        )}

        {errorBanner && (
          <Pressable style={styles.errorBox} onPress={clearError}>
            <Text style={styles.errorText}>⚠ {errorBanner}</Text>
          </Pressable>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>
            Operatives ({lobby.players.length}/{lobby.maxPlayers})
          </Text>
          {lobby.players.map((p) => (
            <View key={p.userId} style={styles.playerRow}>
              <View style={styles.playerInfo}>
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: p.isConnected ? COLORS.emerald : COLORS.textDim },
                  ]}
                />
                <AgentAvatar avatarId={p.avatarId} color={p.avatarColor} size={28} />
                <Text style={styles.playerName}>
                  {p.displayName} {p.isHost ? '[HOST]' : ''}
                </Text>
                {p.isBot && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: COLORS.amberBg, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 2 }}>
                    <IconBot size={10} color={COLORS.amber} />
                    <Text style={{ color: COLORS.amber, fontSize: 9, fontFamily: FONTS.mono, fontWeight: '700' }}>
                      AI
                    </Text>
                  </View>
                )}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {p.userId !== user.id && !p.isBot && (
                  <Pressable
                    onPress={() =>
                      setReportTarget({ userId: p.userId, name: p.displayName })
                    }
                  >
                    <Text style={{ color: COLORS.textDim, fontSize: 11, fontWeight: '700' }}>
                      ⋯
                    </Text>
                  </Pressable>
                )}
                <Text
                  style={[
                    styles.readyBadge,
                    {
                      color: p.isReady ? COLORS.emerald : COLORS.amber,
                      backgroundColor: p.isReady ? COLORS.emeraldBg : COLORS.amberBg,
                    },
                  ]}
                >
                  {p.isReady ? 'READY' : 'WAITING'}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Your Avatar</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {AVATAR_IDS.map((aid) => (
              <Pressable
                key={aid}
                style={{
                  borderWidth: selectedAvatarId === aid ? 2 : 0,
                  borderColor: selectedAvatarColor,
                  borderRadius: 99,
                  padding: 1,
                }}
                onPress={() => void setAvatarSelection(aid, selectedAvatarColor)}
              >
                <AgentAvatar avatarId={aid} color={selectedAvatarColor} size={30} />
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {AVATAR_COLORS.map((hex) => (
              <Pressable
                key={hex}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: hex,
                  borderWidth: selectedAvatarColor === hex ? 2.5 : 0,
                  borderColor: '#FFFFFF',
                }}
                onPress={() => void setAvatarSelection(selectedAvatarId, hex)}
              />
            ))}
          </View>
          <Text style={styles.presetDesc}>3D Headgear & Visor Tint</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {COSMETIC_HEADGEAR_IDS.map((hg) => (
              <Pressable
                key={hg}
                style={[
                  styles.presetBtn,
                  { minWidth: 0, flexGrow: 0, paddingVertical: 5, paddingHorizontal: 8 },
                  selectedHeadgear === hg && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void setAvatarSelection(selectedAvatarId, selectedAvatarColor, hg, selectedVisorTint)
                }
              >
                <Text style={{ color: selectedHeadgear === hg ? COLORS.cyan : COLORS.textMuted, fontSize: 10, fontWeight: '800' }}>
                  {hg.replace('_', ' ')}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {VISOR_TINT_IDS.map((vt) => (
              <Pressable
                key={vt}
                style={[
                  styles.presetBtn,
                  { minWidth: 0, flexGrow: 1, paddingVertical: 5, alignItems: 'center' },
                  selectedVisorTint === vt && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void setAvatarSelection(selectedAvatarId, selectedAvatarColor, selectedHeadgear, vt, selectedPet)
                }
              >
                <Text style={{ color: selectedVisorTint === vt ? COLORS.amber : COLORS.textMuted, fontSize: 10, fontWeight: '800' }}>
                  {vt}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.presetDesc}>3D Companion Mini-Drone Pet</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {COMPANION_PET_IDS.map((pet) => (
              <Pressable
                key={pet}
                style={[
                  styles.presetBtn,
                  { minWidth: 0, flexGrow: 0, paddingVertical: 5, paddingHorizontal: 8 },
                  selectedPet === pet && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void setAvatarSelection(selectedAvatarId, selectedAvatarColor, selectedHeadgear, selectedVisorTint, pet)
                }
              >
                <Text style={{ color: selectedPet === pet ? COLORS.emerald : COLORS.textMuted, fontSize: 10, fontWeight: '800' }}>
                  {pet.replace('_', ' ')}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {isHost && (
          <View style={styles.card}>
            <Pressable onPress={() => setShowCustomRules((v) => !v)}>
              <Text style={[styles.sectionTitle, { color: COLORS.amber }]}>
                {showCustomRules ? '▾ CUSTOMIZE MATCH RULES (HOST)' : '▸ CUSTOMIZE MATCH RULES (HOST)'}
              </Text>
            </Pressable>
            {showCustomRules && (
              <View style={{ gap: 8 }}>
                <Text style={styles.presetDesc}>
                  Speed: {lobby.customRules.walkSpeedMultiplier.toFixed(1)}x · Mission: {lobby.customRules.missionDurationSec}s · Discuss: {lobby.customRules.discussionDurationSec}s · Vote: {lobby.customRules.votingDurationSec}s · Vision: {lobby.customRules.visionScale.toFixed(2)}x · Forge: {lobby.customRules.forgeChargesPerSaboteur}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() =>
                      void updateCustomRules({
                        ...lobby.customRules,
                        walkSpeedMultiplier: Math.min(1.6, Number((lobby.customRules.walkSpeedMultiplier + 0.2).toFixed(1))),
                      })
                    }
                  >
                    <Text style={[styles.presetLabel, { textAlign: 'center' }]}>+ Speed</Text>
                  </Pressable>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() =>
                      void updateCustomRules({
                        ...lobby.customRules,
                        walkSpeedMultiplier: Math.max(0.8, Number((lobby.customRules.walkSpeedMultiplier - 0.2).toFixed(1))),
                      })
                    }
                  >
                    <Text style={[styles.presetLabel, { textAlign: 'center' }]}>− Speed</Text>
                  </Pressable>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() =>
                      void updateCustomRules({
                        ...lobby.customRules,
                        visionScale: lobby.customRules.visionScale >= 1.3 ? 0.75 : Number((lobby.customRules.visionScale + 0.2).toFixed(2)),
                      })
                    }
                  >
                    <Text style={[styles.presetLabel, { textAlign: 'center' }]}>Cycle Vision</Text>
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() =>
                      void updateCustomRules({
                        ...lobby.customRules,
                        missionDurationSec: lobby.customRules.missionDurationSec >= 150 ? 60 : lobby.customRules.missionDurationSec + 30,
                      })
                    }
                  >
                    <Text style={[styles.presetLabel, { textAlign: 'center' }]}>Cycle Mission Time</Text>
                  </Pressable>
                  <Pressable
                    style={styles.presetBtn}
                    onPress={() =>
                      void updateCustomRules({
                        ...lobby.customRules,
                        forgeChargesPerSaboteur: (lobby.customRules.forgeChargesPerSaboteur % 3) + 1,
                      })
                    }
                  >
                    <Text style={[styles.presetLabel, { textAlign: 'center' }]}>Cycle Forge ({lobby.customRules.forgeChargesPerSaboteur})</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}

        {isHost && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              Wildcard & Specialist Roles (Host)
            </Text>
            <Pressable
              style={[
                styles.presetBtn,
                lobby.wildcardsEnabled && styles.presetBtnActive,
              ]}
              onPress={() => void updateWildcards(!lobby.wildcardsEnabled)}
            >
              <Text
                style={[
                  styles.presetLabel,
                  {
                    textAlign: 'center',
                    color: lobby.wildcardsEnabled ? COLORS.amber : COLORS.textMuted,
                  },
                ]}
              >
                WILDCARD ROLES: {lobby.wildcardsEnabled ? 'ON (WHISTLEBLOWER / SCAPEGOAT / TECH)' : 'OFF (STANDARD ROSTER)'}
              </Text>
            </Pressable>
          </View>
        )}

        {isHost && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              Matchmaking Visibility & Auto-Fill
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                style={[
                  styles.presetBtn,
                  lobby.visibility === 'PRIVATE' && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void updateRoomVisibility('PRIVATE', lobby.autoFillBots, lobby.targetPlayers)
                }
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                  <IconLock size={12} color={lobby.visibility === 'PRIVATE' ? COLORS.amber : COLORS.textMuted} />
                  <Text
                    style={[
                      styles.presetLabel,
                      lobby.visibility === 'PRIVATE' && { color: COLORS.amber },
                    ]}
                  >
                    PRIVATE
                  </Text>
                </View>
              </Pressable>
              <Pressable
                style={[
                  styles.presetBtn,
                  lobby.visibility === 'PUBLIC' && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void updateRoomVisibility('PUBLIC', lobby.autoFillBots, lobby.targetPlayers)
                }
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                  <IconShield size={12} color={lobby.visibility === 'PUBLIC' ? COLORS.emerald : COLORS.textMuted} />
                  <Text
                    style={[
                      styles.presetLabel,
                      lobby.visibility === 'PUBLIC' && { color: COLORS.emerald },
                    ]}
                  >
                    PUBLIC
                  </Text>
                </View>
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                style={[
                  styles.presetBtn,
                  lobby.autoFillBots && styles.presetBtnActive,
                ]}
                onPress={() =>
                  void updateRoomVisibility(
                    lobby.visibility,
                    !lobby.autoFillBots,
                    lobby.targetPlayers
                  )
                }
              >
                <Text
                  style={[
                    styles.presetLabel,
                    { textAlign: 'center' },
                    lobby.autoFillBots && { color: COLORS.amber },
                  ]}
                >
                  Auto-Fill AI Bots: {lobby.autoFillBots ? 'ON' : 'OFF'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.presetBtn}
                onPress={() =>
                  void updateRoomVisibility(
                    lobby.visibility,
                    lobby.autoFillBots,
                    lobby.targetPlayers === 4 ? 6 : 4
                  )
                }
              >
                <Text style={[styles.presetLabel, { color: COLORS.cyan, textAlign: 'center' }]}>
                  Target Size: {lobby.targetPlayers}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {isHost && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              AI Bot Fill Controls (Difficulty: {lobby.botDifficulty})
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Pressable
                disabled={lobby.players.length >= lobby.maxPlayers}
                style={[styles.presetBtn, { minWidth: '45%' }, lobby.players.length >= lobby.maxPlayers && styles.disabled]}
                onPress={() => manageBots({ action: 'add' })}
              >
                <Text style={[styles.presetLabel, { color: COLORS.violet }]}>+ Add AI Bot</Text>
              </Pressable>
              <Pressable
                disabled={!lobby.players.some((p) => p.isBot)}
                style={[styles.presetBtn, { minWidth: '45%' }, !lobby.players.some((p) => p.isBot) && styles.disabled]}
                onPress={() => manageBots({ action: 'remove' })}
              >
                <Text style={[styles.presetLabel, { color: COLORS.crimson }]}>− Remove Bot</Text>
              </Pressable>
              <Pressable
                style={[styles.presetBtn, { minWidth: '45%' }]}
                onPress={() => manageBots({ action: 'fill', targetCount: 4 })}
              >
                <Text style={[styles.presetLabel, { color: COLORS.cyan }]}>Fill to 4</Text>
              </Pressable>
              <Pressable
                style={[styles.presetBtn, { minWidth: '45%' }]}
                onPress={() => manageBots({ action: 'fill', targetCount: 6 })}
              >
                <Text style={[styles.presetLabel, { color: COLORS.cyan }]}>Fill to 6</Text>
              </Pressable>
              <Pressable
                style={[styles.presetBtn, { width: '100%' }]}
                onPress={() =>
                  manageBots({
                    action: 'difficulty',
                    difficulty: lobby.botDifficulty === 'CASUAL' ? 'SHARP' : 'CASUAL',
                  })
                }
              >
                <Text style={[styles.presetLabel, { color: COLORS.amber, textAlign: 'center' }]}>
                  Toggle AI Difficulty: {lobby.botDifficulty} (Tap to switch)
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <IconRadar size={14} color={COLORS.emerald} />
            <Text style={styles.sectionTitle}>
              FACILITY MAP {isHost ? '(HOST)' : '(LOCKED)'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Pressable
              disabled={!isHost}
              style={[
                styles.presetBtn,
                lobby.mapId === 'LAST_FACILITY' && styles.presetBtnActive,
                !isHost && lobby.mapId !== 'LAST_FACILITY' && { opacity: 0.5 },
              ]}
              onPress={() => void updateMapId('LAST_FACILITY')}
            >
              <Text
                style={[
                  styles.presetLabel,
                  lobby.mapId === 'LAST_FACILITY' && { color: COLORS.emerald },
                ]}
              >
                LAST FACILITY
              </Text>
              <Text style={styles.presetDesc}>6 Rooms • Fast</Text>
            </Pressable>
            <Pressable
              disabled={!isHost}
              style={[
                styles.presetBtn,
                lobby.mapId === 'CRYO_STATION_ZERO' && styles.presetBtnActive,
                !isHost && lobby.mapId !== 'CRYO_STATION_ZERO' && { opacity: 0.5 },
              ]}
              onPress={() => void updateMapId('CRYO_STATION_ZERO')}
            >
              <Text
                style={[
                  styles.presetLabel,
                  lobby.mapId === 'CRYO_STATION_ZERO' && { color: COLORS.amber },
                ]}
              >
                CRYO-STATION ZERO
              </Text>
              <Text style={styles.presetDesc}>6 Rooms • Blizzard</Text>
            </Pressable>
            <Pressable
              disabled={!isHost}
              style={[
                styles.presetBtn,
                lobby.mapId === 'AEGIS_ORBITAL_STATION' && styles.presetBtnActive,
                !isHost && lobby.mapId !== 'AEGIS_ORBITAL_STATION' && { opacity: 0.5 },
              ]}
              onPress={() => void updateMapId('AEGIS_ORBITAL_STATION')}
            >
              <Text
                style={[
                  styles.presetLabel,
                  lobby.mapId === 'AEGIS_ORBITAL_STATION' && { color: COLORS.cyan },
                ]}
              >
                AEGIS ORBITAL
              </Text>
              <Text style={styles.presetDesc}>10 Rooms • Vast Mega-Map</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>
            Chaos Preset {isHost ? '(Host)' : '(Host controlled)'}
          </Text>
          <View style={styles.presetGrid}>
            {CHAOS_PRESETS.map((preset) => {
              const selected = lobby.preset === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  disabled={!isHost}
                  style={[
                    styles.presetBtn,
                    selected && styles.presetBtnActive,
                    !isHost && !selected && { opacity: 0.5 },
                  ]}
                  onPress={() => updatePreset(preset.id)}
                >
                  <Text
                    style={[
                      styles.presetLabel,
                      selected && { color: COLORS.cyan },
                    ]}
                  >
                    {preset.label}
                  </Text>
                  <Text style={styles.presetDesc}>{preset.desc}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Pressable
          style={[
            styles.readyToggleBtn,
            me?.isReady && { backgroundColor: COLORS.amberBg, borderColor: COLORS.amber },
          ]}
          onPress={() => toggleReady(!(me?.isReady ?? false))}
        >
          <Text
            style={[
              styles.readyToggleText,
              me?.isReady && { color: COLORS.amber },
            ]}
          >
            {me?.isReady ? 'Set Not Ready' : 'Mark Ready'}
          </Text>
        </Pressable>

        {isHost && (
          <Pressable
            disabled={!canStart}
            style={[styles.startBtn, !canStart && styles.disabled]}
            onPress={async () => {
              await startMatch();
            }}
          >
            <Text style={styles.startBtnText}>
              {lobby.players.length < 4
                ? `Need ${4 - lobby.players.length} More Player(s)`
                : !allReady
                ? 'Waiting For All Ready'
                : 'Start Match'}
            </Text>
          </Pressable>
        )}
        <ReportModal
          visible={reportTarget !== null}
          targetName={reportTarget?.name ?? 'Player'}
          onClose={() => setReportTarget(null)}
          onBlock={() => {
            if (reportTarget) blockUser(reportTarget.userId);
          }}
          onReport={(category) => {
            if (reportTarget) void reportPlayer(reportTarget.userId, category);
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  muted: { color: COLORS.textMuted },
  container: { padding: 16, gap: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  backText: { color: COLORS.cyan, fontWeight: '700', fontSize: 13 },
  connPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.glass,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  connText: { color: COLORS.text, fontSize: 10, fontWeight: '800' },
  codeCard: {
    backgroundColor: COLORS.glassStrong,
    borderWidth: 1,
    borderLeftWidth: 3,
    borderColor: COLORS.glassBorder,
    borderLeftColor: COLORS.amber,
    borderRadius: 3,
    padding: 14,
    alignItems: 'center',
    gap: 3,
  },
  hangarFrame: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: COLORS.bg,
  },
  hangarStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.glassBorder,
    backgroundColor: COLORS.glassStrong,
  },
  hangarLabel: { color: COLORS.amber, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 1.2 },
  hangarSub: { color: COLORS.emerald, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' },
  codeLabel: { color: COLORS.cyan, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  codeValue: { color: COLORS.text, fontSize: 38, fontWeight: '900', letterSpacing: 8 },
  codeSub: { color: COLORS.textMuted, fontSize: 12 },
  countdownBanner: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  countdownText: { color: COLORS.emerald, fontSize: 12.5, fontWeight: '900' },
  errorBox: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 12,
    padding: 10,
  },
  errorText: { color: COLORS.crimson, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  sectionTitle: { color: COLORS.text, fontWeight: '800', fontSize: 13 },
  playerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148,163,184,0.1)',
  },
  playerInfo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  playerName: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  readyBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, fontSize: 10, fontWeight: '800' },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetBtn: {
    minWidth: '46%',
    flexGrow: 1,
    backgroundColor: 'rgba(11,18,32,0.85)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    padding: 9,
    gap: 2,
  },
  presetBtnActive: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  presetLabel: { color: COLORS.text, fontWeight: '800', fontSize: 12 },
  presetDesc: { color: COLORS.textMuted, fontSize: 10 },
  readyToggleBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  readyToggleText: { color: COLORS.emerald, fontWeight: '900', fontSize: 14 },
  startBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  startBtnText: { color: '#060A13', fontWeight: '900', fontSize: 15 },
  btn: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  btnText: { color: '#060A13', fontWeight: '800' },
  disabled: { opacity: 0.45 },
});
