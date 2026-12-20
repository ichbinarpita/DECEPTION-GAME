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
    clearError,
    loginGuest,
    createRoom,
    joinRoom,
  } = useMatchStore();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [roomCode, setRoomCode] = useState('');
  const [showServerConfig, setShowServerConfig] = useState(false);

  const ensureSignedIn = async (): Promise<boolean> => {
    if (user) return true;
    return loginGuest(displayName);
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
                Browser tabs: http://localhost:3001 · Android Expo Go: enter your PC LAN IP.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Pressable
            disabled={loading}
            style={[styles.primaryBtn, loading && styles.disabled]}
            onPress={handleCreate}
          >
            {loading ? (
              <ActivityIndicator color="#060A13" />
            ) : (
              <Text style={styles.primaryBtnText}>Create Private Room</Text>
            )}
          </Pressable>

          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>OR JOIN VIA CODE</Text>
            <View style={styles.orLine} />
          </View>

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
            <Text style={styles.secondaryBtnText}>Join Room</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 20, gap: 16, justifyContent: 'center', flexGrow: 1 },
  hero: { alignItems: 'center', gap: 8, marginBottom: 8 },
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
  title: { color: COLORS.text, fontSize: 40, fontWeight: '900', letterSpacing: 4 },
  tagline: { color: COLORS.textMuted, fontSize: 13, textAlign: 'center' },
  errorBox: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 12,
    padding: 12,
  },
  errorText: { color: COLORS.crimson, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  input: {
    backgroundColor: 'rgba(6,10,19,0.92)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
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
  },
  serverToggleText: { color: COLORS.cyan, fontSize: 12, fontWeight: '700' },
  serverPreview: { color: COLORS.textDim, fontSize: 11 },
  serverBox: { gap: 6 },
  hint: { color: COLORS.textDim, fontSize: 11, lineHeight: 15 },
  primaryBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#060A13', fontWeight: '900', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.emerald, fontWeight: '800', fontSize: 14 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  orLine: { flex: 1, height: 1, backgroundColor: COLORS.glassBorder },
  orText: { color: COLORS.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  disabled: { opacity: 0.45 },
});
