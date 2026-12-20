import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  COMPANION_PET_IDS,
  COSMETIC_HEADGEAR_IDS,
  VISOR_TINT_IDS,
  type BotDifficulty,
} from '@deception/shared';
import { useThemePalette } from '../src/store/settingsStore';
import { CharacterStage3D } from '../src/arena3d/CharacterStage3D';
import type { StageCharacterInput } from '../src/arena3d/CharacterStageScene3D';
import { DailyCaseModal } from '../src/components/DailyCaseModal';
import {
  IconBot,
  IconEye,
  IconKey,
  IconRadar,
  IconSettings,
  IconShield,
  IconUsers,
} from '../src/components/GameIcons';
import { HowToPlayModal } from '../src/components/HowToPlayModal';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS, FONTS } from '../src/theme';

export default function HomeScreen() {
  const router = useRouter();
  const palette = useThemePalette();
  const {
    serverUrl,
    setServerUrl,
    user,
    loading,
    serverStatus,
    serverStatusMessage,
    wakeServer,
    errorBanner,
    dailyStreak,
    profileSummary,
    colorblindMode,
    selectedAvatarColor,
    selectedHeadgear,
    selectedVisorTint,
    selectedPet,
    setAvatarSelection,
    publicRooms,
    fetchPublicRooms,
    quickPlay,
    clearError,
    loginGuest,
    createRoom,
    startSoloMatch,
    joinRoom,
    fetchDailyCase,
    submitDailyCase,
  } = useMatchStore();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [roomCode, setRoomCode] = useState('');
  const [soloSize, setSoloSize] = useState<4 | 6>(4);
  const [soloDifficulty, setSoloDifficulty] = useState<BotDifficulty>('CASUAL');
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [showDailyCase, setShowDailyCase] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showPublicLobbies, setShowPublicLobbies] = useState(false);
  const [showJoinBox, setShowJoinBox] = useState(false);
  const [heroYawDelta, setHeroYawDelta] = useState(0);
  const [heroPose, setHeroPose] = useState<'IDLE' | 'VICTORY' | 'TALK' | 'SMUG' | 'ACCUSE' | 'DEFEND' | null>(null);

  const heroPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4,
      onPanResponderMove: (_, g) => {
        setHeroYawDelta(g.vx * 0.09);
      },
      onPanResponderRelease: (_, g) => {
        setHeroYawDelta(0);
        if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) {
          const poses = ['VICTORY', 'TALK', 'SMUG', 'ACCUSE', 'DEFEND'] as const;
          const next = poses[Math.floor(Math.random() * poses.length)]!;
          setHeroPose(next);
          setTimeout(() => setHeroPose(null), 1600);
        }
      },
    })
  ).current;

  const handleRandomizeLook = () => {
    const aid = AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]!;
    const col = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;
    const hg = COSMETIC_HEADGEAR_IDS[Math.floor(Math.random() * COSMETIC_HEADGEAR_IDS.length)]!;
    const vt = VISOR_TINT_IDS[Math.floor(Math.random() * VISOR_TINT_IDS.length)]!;
    const pet = COMPANION_PET_IDS[Math.floor(Math.random() * COMPANION_PET_IDS.length)]!;
    void setAvatarSelection(aid, col, hg, vt, pet);
    setHeroPose('VICTORY');
    setTimeout(() => setHeroPose(null), 1200);
  };

  const heroSquad = useMemo<StageCharacterInput[]>(
    () => [
      {
        id: 'title_hero',
        displayName: user?.displayName ?? 'OPERATIVE',
        color: selectedAvatarColor,
        headgear: selectedHeadgear,
        visorTint: selectedVisorTint,
        pet: selectedPet,
      },
    ],
    [user?.displayName, selectedAvatarColor, selectedHeadgear, selectedVisorTint, selectedPet]
  );

  const ensureSignedIn = async (): Promise<boolean> => {
    if (user) return true;
    return loginGuest(displayName);
  };

  const handleQuickPlay = async () => {
    if (!(await ensureSignedIn())) return;
    if (await quickPlay(soloSize, soloDifficulty, true)) router.push('/lobby');
  };

  const handlePlaySolo = async () => {
    if (!(await ensureSignedIn())) return;
    if (await startSoloMatch(soloSize, soloDifficulty, 'STANDARD')) router.push('/match');
  };

  const handleCreate = async () => {
    if (!(await ensureSignedIn())) return;
    if (await createRoom('STANDARD')) router.push('/lobby');
  };

  const handleJoin = async () => {
    if (!(await ensureSignedIn())) return;
    if (await joinRoom(roomCode)) router.push('/lobby');
  };

  const handleJoinPublic = async (code: string) => {
    if (!(await ensureSignedIn())) return;
    if (await joinRoom(code)) router.push('/lobby');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* Full-bleed interactive 3D Operative Hero Header (drag to rotate, tap for pose!) */}
        <View
          {...heroPan.panHandlers}
          style={[styles.heroFrame, { borderColor: palette.glassBorder, borderTopColor: palette.primary }]}
        >
          <CharacterStage3D
            mode="TITLE"
            height={205}
            accentColor={palette.primary}
            squad={heroSquad}
            heroYawDelta={heroYawDelta}
            heroPose={heroPose}
          />
          <View pointerEvents="none" style={styles.heroOverlay}>
            <View style={styles.stampRow}>
              <Text style={[styles.sectorStamp, { color: palette.accent }]}>
                {profileSummary?.rankTitle?.toUpperCase() ?? 'ROOKIE'} · STREAK {dailyStreak}
              </Text>
              <Text style={styles.verStamp}>DRAG 360° // TAP POSE</Text>
            </View>
            <View>
              <Text style={[styles.title, { color: palette.text }]}>DECEPTION</Text>
              <Text style={[styles.tagline, { color: palette.textMuted }]}>
                EVERYONE HAS A SECRET. NOBODY HOLDS THE TRUTH.
              </Text>
            </View>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Pressable
            style={[styles.cfgChip, { borderColor: palette.accent }]}
            onPress={handleRandomizeLook}
          >
            <Text style={[styles.cfgText, { color: palette.accent }]}>RANDOMIZE LOOK</Text>
          </Pressable>
          <Pressable
            style={[styles.cfgChip, { borderColor: palette.verified }]}
            onPress={() => router.push('/settings')}
          >
            <Text style={[styles.cfgText, { color: palette.verified }]}>SETTINGS HUB</Text>
          </Pressable>
        </View>

        {serverStatus === 'WAKING' && serverStatusMessage && (
          <View style={[styles.panel, { flexDirection: 'row', alignItems: 'center', gap: 10, borderColor: COLORS.amber }]}>
            <ActivityIndicator size="small" color={COLORS.amber} />
            <Text style={[styles.cfgText, { color: COLORS.amber }]}>
              {serverStatusMessage}
            </Text>
          </View>
        )}

        {errorBanner && (
          <Pressable style={styles.errorBox} onPress={clearError}>
            <Text style={styles.errorText}>ERR // {errorBanner}</Text>
          </Pressable>
        )}

        {/* Callsign Bar */}
        <View style={styles.callsignBar}>
          <Text style={styles.fieldLabel}>CALLSIGN</Text>
          <TextInput
            style={styles.callsignInput}
            placeholder="ENTER OPERATIVE ID..."
            placeholderTextColor={COLORS.textDim}
            value={displayName}
            editable={!user}
            maxLength={24}
            onChangeText={setDisplayName}
          />
          <Pressable
            style={styles.serverChip}
            onPress={() => setShowServerConfig((v) => !v)}
          >
            <IconSettings size={14} color={COLORS.amber} />
          </Pressable>
        </View>

        {showServerConfig && (
          <View style={styles.panel}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.fieldLabel}>SERVER ENDPOINT (CLOUD / LAN)</Text>
              <Pressable onPress={() => void wakeServer(2)}>
                <Text style={[styles.refreshLink, { color: serverStatus === 'READY' ? COLORS.emerald : COLORS.amber }]}>
                  {serverStatus === 'WAKING' ? 'PINGING...' : serverStatus === 'READY' ? 'ONLINE ✓' : 'PING SERVER'}
                </Text>
              </Pressable>
            </View>
            <TextInput
              style={styles.monoInput}
              placeholder="https://your-server.onrender.com"
              placeholderTextColor={COLORS.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              value={serverUrl}
              onChangeText={setServerUrl}
            />
          </View>
        )}

        {/* Squad Size & AI Difficulty Selector */}
        <View style={styles.configRow}>
          {([4, 6] as const).map((sz) => (
            <Pressable
              key={sz}
              style={[styles.cfgChip, soloSize === sz && styles.cfgChipActive]}
              onPress={() => setSoloSize(sz)}
            >
              <Text style={[styles.cfgText, soloSize === sz && { color: COLORS.amber }]}>
                {sz}-AGENT
              </Text>
            </Pressable>
          ))}
          {(['CASUAL', 'SHARP'] as const).map((diff) => (
            <Pressable
              key={diff}
              style={[styles.cfgChip, soloDifficulty === diff && styles.cfgChipActive]}
              onPress={() => setSoloDifficulty(diff)}
            >
              <Text style={[styles.cfgText, soloDifficulty === diff && { color: COLORS.amber }]}>
                {diff}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Stacked Console-Style Primary / Secondary Menu Triggers */}
        <View style={styles.menuStack}>
          <Pressable
            disabled={loading}
            style={[styles.menuPrimary, loading && styles.disabled]}
            onPress={handleQuickPlay}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text} />
            ) : (
              <>
                <IconRadar size={18} color={COLORS.text} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.menuPrimaryTitle}>PLAY ONLINE</Text>
                  <Text style={styles.menuSub}>PUBLIC MATCHMAKING · AUTO-FILL AI</Text>
                </View>
                <Text style={styles.menuArrow}>01</Text>
              </>
            )}
          </Pressable>

          <Pressable
            disabled={loading}
            style={[styles.menuItem, { borderLeftColor: COLORS.amber }]}
            onPress={handlePlaySolo}
          >
            <IconBot size={17} color={COLORS.amber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>SOLO MISSION</Text>
              <Text style={styles.menuSub}>1P VS {soloSize - 1} TACTICAL AI OPERATIVES</Text>
            </View>
            <Text style={styles.menuArrow}>02</Text>
          </Pressable>

          <Pressable
            disabled={loading}
            style={[styles.menuItem, { borderLeftColor: COLORS.emerald }]}
            onPress={handleCreate}
          >
            <IconUsers size={17} color={COLORS.emerald} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>CREATE PRIVATE ROOM</Text>
              <Text style={styles.menuSub}>2P / 3P / 4P+ · CUSTOM MAP & WILDCARDS</Text>
            </View>
            <Text style={styles.menuArrow}>03</Text>
          </Pressable>

          <Pressable
            style={[styles.menuItem, { borderLeftColor: COLORS.textMuted }]}
            onPress={() => setShowJoinBox((v) => !v)}
          >
            <IconKey size={17} color={COLORS.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>JOIN VIA ROOM CODE</Text>
              <Text style={styles.menuSub}>6-CHARACTER ACCESS KEY</Text>
            </View>
            <Text style={styles.menuArrow}>04</Text>
          </Pressable>

          {showJoinBox && (
            <View style={styles.joinDrawer}>
              <TextInput
                style={[styles.monoInput, { flex: 1, letterSpacing: 4, textAlign: 'center' }]}
                placeholder="ABCDEF"
                placeholderTextColor={COLORS.textDim}
                autoCapitalize="characters"
                maxLength={6}
                value={roomCode}
                onChangeText={(t) => setRoomCode(t.toUpperCase())}
              />
              <Pressable
                disabled={loading || roomCode.trim().length < 6}
                style={[
                  styles.joinGoBtn,
                  (loading || roomCode.trim().length < 6) && styles.disabled,
                ]}
                onPress={handleJoin}
              >
                <Text style={styles.joinGoText}>ENTER</Text>
              </Pressable>
            </View>
          )}

          <Pressable
            style={[styles.menuItem, { borderLeftColor: COLORS.textMuted }]}
            onPress={async () => {
              setShowPublicLobbies((v) => !v);
              await fetchPublicRooms();
            }}
          >
            <IconEye size={17} color={COLORS.emerald} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>PUBLIC LOBBY BROWSER</Text>
              <Text style={styles.menuSub}>INSPECT OPEN OPERATIONS</Text>
            </View>
            <Text style={styles.menuArrow}>05</Text>
          </Pressable>

          {showPublicLobbies && (
            <View style={styles.panel}>
              <View style={styles.panelHead}>
                <Text style={styles.fieldLabel}>OPEN ROOMS ({publicRooms.length})</Text>
                <Pressable onPress={() => void fetchPublicRooms()}>
                  <Text style={styles.refreshLink}>REFRESH</Text>
                </Pressable>
              </View>
              {publicRooms.length === 0 ? (
                <Text style={styles.menuSub}>No open public lobbies. Start one via PLAY ONLINE.</Text>
              ) : (
                publicRooms.map((r) => (
                  <View key={r.roomCode} style={styles.publicRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.publicCode}>
                        {r.roomCode} // {r.players.length}/{r.targetPlayers}
                      </Text>
                      <Text style={styles.menuSub}>
                        {r.botDifficulty}
                        {r.matchmakingCountdownSec !== null
                          ? ` · T-${r.matchmakingCountdownSec}S`
                          : ''}
                      </Text>
                    </View>
                    <Pressable
                      style={styles.joinGoBtn}
                      onPress={() => void handleJoinPublic(r.roomCode)}
                    >
                      <Text style={styles.joinGoText}>JOIN</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          )}

          <Pressable
            style={[styles.menuItem, { borderLeftColor: COLORS.amber }]}
            onPress={() => setShowDailyCase(true)}
          >
            <IconShield size={17} color={COLORS.amber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>DAILY 60S CASE</Text>
              <Text style={styles.menuSub}>SOLO DEDUCTION · STREAK: {dailyStreak}</Text>
            </View>
            <Text style={styles.menuArrow}>06</Text>
          </Pressable>
        </View>

        {/* Bottom Dossier Links */}
        <View style={styles.footerRow}>
          <Pressable style={styles.footerBtn} onPress={() => router.push('/profile')}>
            <IconSettings size={14} color={COLORS.text} />
            <Text style={styles.footerBtnText}>
              AGENT DOSSIER{colorblindMode ? ' [CB]' : ''}
            </Text>
          </Pressable>
          <Pressable style={styles.footerBtn} onPress={() => setShowHowToPlay(true)}>
            <IconEye size={14} color={COLORS.textMuted} />
            <Text style={styles.footerBtnText}>FIELD MANUAL</Text>
          </Pressable>
        </View>

        <DailyCaseModal
          visible={showDailyCase}
          colorblindMode={colorblindMode}
          onClose={() => setShowDailyCase(false)}
          onFetchCase={fetchDailyCase}
          onSubmitCase={submitDailyCase}
        />

        <HowToPlayModal
          visible={showHowToPlay}
          onClose={() => setShowHowToPlay(false)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 14, gap: 10, paddingBottom: 28 },
  heroFrame: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderTopWidth: 2,
    borderTopColor: COLORS.crimson,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: COLORS.bg,
  },
  heroOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    padding: 14,
    justifyContent: 'space-between',
    backgroundColor: 'rgba(10,11,13,0.32)',
  },
  stampRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sectorStamp: { color: COLORS.amber, fontSize: 9.5, fontFamily: FONTS.mono, letterSpacing: 1.5, fontWeight: '700' },
  verStamp: { color: COLORS.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, letterSpacing: 1 },
  title: {
    color: COLORS.text,
    fontSize: 44,
    fontFamily: FONTS.display,
    fontWeight: '800',
    letterSpacing: 5,
    lineHeight: 46,
  },
  tagline: { color: COLORS.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, letterSpacing: 1.2 },
  errorBox: {
    backgroundColor: COLORS.crimsonBg,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    borderRadius: 2,
    padding: 9,
  },
  errorText: { color: COLORS.crimson, fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700' },
  callsignBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  fieldLabel: { color: COLORS.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 1.2 },
  callsignInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    fontFamily: FONTS.mono,
    fontWeight: '700',
    paddingVertical: 4,
  },
  serverChip: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    padding: 6,
    borderRadius: 2,
    backgroundColor: COLORS.bgElevated,
  },
  panel: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 3,
    padding: 10,
    gap: 8,
  },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  refreshLink: { color: COLORS.emerald, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' },
  monoInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 2,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: COLORS.text,
    fontFamily: FONTS.mono,
    fontSize: 13,
    fontWeight: '700',
  },
  configRow: { flexDirection: 'row', gap: 6 },
  cfgChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 2,
    paddingVertical: 7,
    alignItems: 'center',
  },
  cfgChipActive: { borderColor: COLORS.amber, backgroundColor: COLORS.amberBg },
  cfgText: { color: COLORS.textMuted, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 0.8 },
  menuStack: { gap: 7 },
  menuPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.crimson,
    borderRadius: 3,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  menuPrimaryTitle: { color: COLORS.text, fontSize: 17, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 2 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderLeftWidth: 3,
    borderRadius: 2,
    paddingVertical: 11,
    paddingHorizontal: 13,
  },
  menuTitle: { color: COLORS.text, fontSize: 15, fontFamily: FONTS.display, fontWeight: '700', letterSpacing: 1.5 },
  menuSub: { color: COLORS.textMuted, fontSize: 9.5, fontFamily: FONTS.mono, letterSpacing: 0.6 },
  menuArrow: { color: COLORS.textDim, fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700' },
  joinDrawer: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  joinGoBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 2,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  joinGoText: { color: '#0A0B0D', fontFamily: FONTS.mono, fontWeight: '800', fontSize: 11 },
  publicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.glassBorder,
    paddingTop: 7,
    gap: 8,
  },
  publicCode: { color: COLORS.text, fontFamily: FONTS.mono, fontSize: 12, fontWeight: '700' },
  footerRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 2,
    paddingVertical: 10,
  },
  footerBtnText: { color: COLORS.text, fontFamily: FONTS.mono, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.8 },
  disabled: { opacity: 0.45 },
});
