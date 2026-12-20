import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BotDifficulty } from '@deception/shared';
import { AVATAR_COLORS, AVATAR_IDS } from '@deception/shared';
import { AgentAvatar } from '../src/components/AgentAvatar';
import { DailyCaseModal } from '../src/components/DailyCaseModal';
import { HowToPlayModal } from '../src/components/HowToPlayModal';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS } from '../src/theme';

export default function HomeScreen() {
  const router = useRouter();
  const {
    serverUrl,
    setServerUrl,
    user,
    loading,
    errorBanner,
    dailyStreak,
    colorblindMode,
    selectedAvatarId,
    selectedAvatarColor,
    setAvatarSelection,
    clearError,
    publicRooms,
    fetchPublicRooms,
    quickPlay,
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

  const ensureSignedIn = async (): Promise<boolean> => {
    if (user) return true;
    return loginGuest(displayName);
  };

  const handleQuickPlay = async () => {
    const authed = await ensureSignedIn();
    if (!authed) return;
    const ok = await quickPlay(soloSize, soloDifficulty, true);
    if (ok) router.push('/lobby');
  };

  const handleOpenPublicLobbies = async () => {
    setShowPublicLobbies((v) => !v);
    await fetchPublicRooms();
  };

  const handleJoinPublic = async (code: string) => {
    const authed = await ensureSignedIn();
    if (!authed) return;
    const ok = await joinRoom(code);
    if (ok) router.push('/lobby');
  };

  const handlePlaySolo = async () => {
    const authed = await ensureSignedIn();
    if (!authed) return;
    const ok = await startSoloMatch(soloSize, soloDifficulty, 'STANDARD');
    if (ok) router.push('/match');
  };

  const handleCreate = async () => {
    const authed = await ensureSignedIn();
    if (!authed) return;
    const ok = await createRoom('STANDARD');
    if (ok) router.push('/lobby');
  };

  const handleJoin = async () => {
    const authed = await ensureSignedIn();
    if (!authed) return;
    const ok = await joinRoom(roomCode);
    if (ok) router.push('/lobby');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.hero}>
          <Text style={styles.badge}>THE LAST FACILITY · v2.0</Text>
          <Text style={styles.title}>DECEPTION</Text>
          <Text style={styles.tagline}>
            Everyone has a secret. Nobody has the complete truth.
          </Text>
        </View>

        {/* Quick Actions: Onboarding Guide & Profile/Settings */}
        <View style={styles.utilityRow}>
          <Pressable
            style={styles.utilityBtn}
            onPress={() => setShowHowToPlay(true)}
          >
            <Text style={styles.utilityText}>? How to Play</Text>
          </Pressable>
          <Pressable
            style={styles.utilityBtn}
            onPress={() => router.push('/profile')}
          >
            <Text style={styles.utilityText}>
              ⚙ Profile{colorblindMode ? ' (CB)' : ''}
            </Text>
          </Pressable>
        </View>

        {/* Daily 60-Second Solo Deduction Case Card */}
        <Pressable
          style={styles.dailyCard}
          onPress={() => setShowDailyCase(true)}
        >
          <View style={styles.dailyHeader}>
            <Text style={styles.dailyKicker}>SOLO MODE · PLAY ANYTIME</Text>
            <Text style={styles.dailyStreak}>🔥 Streak: {dailyStreak}</Text>
          </View>
          <Text style={styles.dailyTitle}>Daily 60-Second Deduction Case</Text>
          <Text style={styles.dailySub}>
            4 facility logs. 1 subtle forgery. Catch the Saboteur before time runs out.
          </Text>
        </Pressable>

        {errorBanner && (
          <Pressable style={styles.errorBox} onPress={clearError}>
            <Text style={styles.errorText}>⚠ {errorBanner}</Text>
          </Pressable>
        )}

        <View style={styles.card}>
          <Text style={styles.label}>Callsign (Guest Entry)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Arjun, Meera, Nova..."
            placeholderTextColor={COLORS.textDim}
            value={displayName}
            editable={!user}
            maxLength={24}
            onChangeText={setDisplayName}
          />

          <Text style={styles.label}>Tactical Avatar & Color</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {AVATAR_IDS.map((aid) => {
              const selected = selectedAvatarId === aid;
              return (
                <Pressable
                  key={aid}
                  style={{
                    borderRadius: 99,
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? selectedAvatarColor : 'transparent',
                    padding: 2,
                  }}
                  onPress={() => void setAvatarSelection(aid, selectedAvatarColor)}
                >
                  <AgentAvatar avatarId={aid} color={selectedAvatarColor} size={32} />
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            {AVATAR_COLORS.map((hex) => (
              <Pressable
                key={hex}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: hex,
                  borderWidth: selectedAvatarColor === hex ? 2.5 : 0,
                  borderColor: '#FFFFFF',
                }}
                onPress={() => void setAvatarSelection(selectedAvatarId, hex)}
              />
            ))}
          </View>

          <Pressable
            style={styles.serverToggle}
            onPress={() => setShowServerConfig((v) => !v)}
          >
            <Text style={styles.serverToggleText}>
              {showServerConfig ? '▾ Hide Server URL' : '▸ Server URL (LAN / Wi-Fi)'}
            </Text>
            <Text style={styles.serverPreview}>{serverUrl}</Text>
          </Pressable>

          {showServerConfig && (
            <View style={styles.serverBox}>
              <TextInput
                style={styles.input}
                placeholder="http://192.168.1.x:3001"
                placeholderTextColor={COLORS.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                value={serverUrl}
                onChangeText={setServerUrl}
              />
              <Text style={styles.hint}>
                Expo Go on Android auto-detects your PC LAN IP; override here if needed.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          {/* 1P Solo Mode vs AI Bots */}
          <Text style={styles.label}>PLAY SOLO (1P vs AI BOTS)</Text>
          <View style={styles.chipRow}>
            {([4, 6] as const).map((sz) => (
              <Pressable
                key={sz}
                style={[styles.modeChip, soloSize === sz && styles.modeChipActive]}
                onPress={() => setSoloSize(sz)}
              >
                <Text
                  style={[styles.modeChipText, soloSize === sz && { color: COLORS.amber }]}
                >
                  {sz}-Agent
                </Text>
              </Pressable>
            ))}
            {(['CASUAL', 'SHARP'] as const).map((diff) => (
              <Pressable
                key={diff}
                style={[styles.modeChip, soloDifficulty === diff && styles.modeChipActive]}
                onPress={() => setSoloDifficulty(diff)}
              >
                <Text
                  style={[
                    styles.modeChipText,
                    soloDifficulty === diff && { color: COLORS.amber },
                  ]}
                >
                  {diff === 'CASUAL' ? 'Casual' : 'Sharp'}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            disabled={loading}
            style={[styles.soloBtn, loading && styles.disabled]}
            onPress={handlePlaySolo}
          >
            {loading ? (
              <ActivityIndicator color="#060A13" />
            ) : (
              <Text style={styles.soloBtnText}>
                ▶ Play Solo (1P + {soloSize - 1} AI Bots)
              </Text>
            )}
          </Pressable>

          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>ONLINE MATCHMAKING</Text>
            <View style={styles.orLine} />
          </View>

          <Pressable
            disabled={loading}
            style={[styles.quickPlayBtn, loading && styles.disabled]}
            onPress={handleQuickPlay}
          >
            {loading ? (
              <ActivityIndicator color="#060A13" />
            ) : (
              <Text style={styles.quickPlayBtnText}>
                ⚡ Quick Play Public ({soloSize}-Agent · Auto-Fill AI)
              </Text>
            )}
          </Pressable>

          <Pressable
            disabled={loading}
            style={styles.browseBtn}
            onPress={handleOpenPublicLobbies}
          >
            <Text style={styles.browseBtnText}>
              {showPublicLobbies ? '▾ Hide Public Lobbies' : '🌐 Browse Public Lobbies'}
            </Text>
          </Pressable>

          {showPublicLobbies && (
            <View style={styles.publicList}>
              <View style={styles.publicListHeader}>
                <Text style={styles.publicListTitle}>
                  Open Rooms ({publicRooms.length})
                </Text>
                <Pressable onPress={() => void fetchPublicRooms()}>
                  <Text style={styles.refreshText}>↻ Refresh</Text>
                </Pressable>
              </View>
              {publicRooms.length === 0 ? (
                <Text style={styles.hint}>
                  No open public lobbies yet. Tap Quick Play to start one!
                </Text>
              ) : (
                publicRooms.map((r) => (
                  <View key={r.roomCode} style={styles.publicRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.publicCode}>
                        {r.roomCode} · {r.players.length}/{r.targetPlayers}
                      </Text>
                      <Text style={styles.publicMeta}>
                        {r.botDifficulty}
                        {r.autoFillBots ? ' · Auto-Fill AI' : ''}
                        {r.matchmakingCountdownSec !== null
                          ? ` · Starts in ${r.matchmakingCountdownSec}s`
                          : ''}
                      </Text>
                    </View>
                    <Pressable
                      style={styles.joinPillBtn}
                      onPress={() => void handleJoinPublic(r.roomCode)}
                    >
                      <Text style={styles.joinPillText}>JOIN</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          )}

          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>PRIVATE ROOM (2P / 3P / 4P+)</Text>
            <View style={styles.orLine} />
          </View>

          <Pressable
            disabled={loading}
            style={[styles.primaryBtn, loading && styles.disabled]}
            onPress={handleCreate}
          >
            {loading ? (
              <ActivityIndicator color="#060A13" />
            ) : (
              <Text style={styles.primaryBtnText}>Create Room (2P / 3P / 4P+)</Text>
            )}
          </Pressable>

          <TextInput
            style={[styles.input, styles.codeInput]}
            placeholder="6-CHAR CODE"
            placeholderTextColor={COLORS.textDim}
            autoCapitalize="characters"
            maxLength={6}
            value={roomCode}
            onChangeText={(t) => setRoomCode(t.toUpperCase())}
          />

          <Pressable
            disabled={loading || roomCode.trim().length < 6}
            style={[
              styles.secondaryBtn,
              (loading || roomCode.trim().length < 6) && styles.disabled,
            ]}
            onPress={handleJoin}
          >
            <Text style={styles.secondaryBtnText}>Join via Code</Text>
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
  container: { padding: 18, gap: 12, justifyContent: 'center', flexGrow: 1 },
  hero: { alignItems: 'center', gap: 6, marginBottom: 2 },
  badge: {
    color: COLORS.cyan,
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: 'rgba(34,211,238,0.4)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  title: { color: COLORS.text, fontSize: 38, fontWeight: '900', letterSpacing: 4 },
  tagline: { color: COLORS.textMuted, fontSize: 12.5, textAlign: 'center' },
  utilityRow: { flexDirection: 'row', gap: 10 },
  utilityBtn: {
    flex: 1,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  utilityText: { color: COLORS.cyan, fontSize: 12, fontWeight: '800' },
  dailyCard: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1.2,
    borderColor: COLORS.amber,
    borderRadius: 14,
    padding: 13,
    gap: 3,
  },
  dailyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dailyKicker: { color: COLORS.amber, fontSize: 9.5, fontWeight: '800', letterSpacing: 1.2 },
  dailyStreak: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  dailyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '900' },
  dailySub: { color: COLORS.textMuted, fontSize: 11.5 },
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
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  input: {
    backgroundColor: 'rgba(6,10,19,0.92)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  codeInput: { textAlign: 'center', letterSpacing: 5, fontSize: 18, fontWeight: '900' },
  serverToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
    gap: 8,
  },
  serverToggleText: { color: COLORS.cyan, fontSize: 12, fontWeight: '700' },
  serverPreview: { color: COLORS.textDim, fontSize: 10.5, flexShrink: 1 },
  serverBox: { gap: 6 },
  hint: { color: COLORS.textDim, fontSize: 11, lineHeight: 15 },
  primaryBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#060A13', fontWeight: '900', fontSize: 15 },
  chipRow: { flexDirection: 'row', gap: 6 },
  modeChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: 'rgba(11,18,32,0.9)',
    alignItems: 'center',
  },
  modeChipActive: { borderColor: COLORS.amber, backgroundColor: COLORS.amberBg },
  modeChipText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800' },
  soloBtn: {
    backgroundColor: COLORS.amber,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  soloBtnText: { color: '#060A13', fontWeight: '900', fontSize: 14 },
  quickPlayBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  quickPlayBtnText: { color: '#060A13', fontWeight: '900', fontSize: 14 },
  browseBtn: {
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  browseBtnText: { color: COLORS.cyan, fontWeight: '800', fontSize: 12.5 },
  publicList: {
    backgroundColor: 'rgba(6,10,19,0.75)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  publicListHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  publicListTitle: { color: COLORS.text, fontSize: 11.5, fontWeight: '800' },
  refreshText: { color: COLORS.cyan, fontSize: 11, fontWeight: '800' },
  publicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.12)',
    paddingTop: 7,
    gap: 8,
  },
  publicCode: { color: COLORS.text, fontSize: 12.5, fontWeight: '900' },
  publicMeta: { color: COLORS.textMuted, fontSize: 10.5 },
  joinPillBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  joinPillText: { color: '#060A13', fontSize: 11, fontWeight: '900' },
  secondaryBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.emerald, fontWeight: '800', fontSize: 14 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  orLine: { flex: 1, height: 1, backgroundColor: COLORS.glassBorder },
  orText: { color: COLORS.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  disabled: { opacity: 0.45 },
});
