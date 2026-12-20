import React, { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS, ROLE_INFO } from '../src/theme';

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user,
    profileSummary,
    dailyStreak,
    colorblindMode,
    soundMuted,
    blockedUserIds,
    toggleColorblindMode,
    toggleSoundMuted,
    fetchProfile,
  } = useMatchStore();

  useEffect(() => {
    if (user) {
      void fetchProfile();
    }
  }, [user, fetchProfile]);

  const winRate =
    profileSummary && profileSummary.matchesPlayed > 0
      ? Math.round((profileSummary.wins / profileSummary.matchesPlayed) * 100)
      : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topRow}>
          <Pressable onPress={() => router.back()}>
            <Text style={styles.backText}>← Back</Text>
          </Pressable>
          <Text style={styles.title}>Profile & Safety</Text>
          <View style={{ width: 42 }} />
        </View>

        <View style={styles.card}>
          <Text style={styles.kicker}>OPERATIVE</Text>
          <Text style={styles.callsign}>{user?.displayName ?? 'Guest (Not Signed In)'}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{profileSummary?.matchesPlayed ?? 0}</Text>
              <Text style={styles.statLbl}>Matches</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, { color: COLORS.emerald }]}>{winRate}%</Text>
              <Text style={styles.statLbl}>Win Rate</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, { color: COLORS.amber }]}>
                {profileSummary?.dailyStreak ?? dailyStreak}
              </Text>
              <Text style={styles.statLbl}>Daily Streak</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Accessibility & Safety Settings</Text>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingName}>Colorblind / High-Contrast Mode</Text>
              <Text style={styles.settingSub}>
                Adds distinct shapes (● ◆ ▲ ○ ■) alongside clue colors.
              </Text>
            </View>
            <Switch
              value={colorblindMode}
              onValueChange={toggleColorblindMode}
              trackColor={{ false: '#334155', true: COLORS.cyan }}
              thumbColor="#F1F5F9"
            />
          </View>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingName}>Sound & Haptics</Text>
              <Text style={styles.settingSub}>
                Web Audio synth SFX and tactile device haptics.
              </Text>
            </View>
            <Switch
              value={!soundMuted}
              onValueChange={toggleSoundMuted}
              trackColor={{ false: '#334155', true: COLORS.emerald }}
              thumbColor="#F1F5F9"
            />
          </View>
          <Text style={styles.mutedSmall}>
            Muted / Blocked Players this session: {blockedUserIds.length}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Role Win Stats</Text>
          {!profileSummary || Object.keys(profileSummary.roleStats).length === 0 ? (
            <Text style={styles.empty}>Play a match to track role statistics.</Text>
          ) : (
            Object.entries(profileSummary.roleStats).map(([roleId, rs]) => {
              const info = ROLE_INFO[roleId as keyof typeof ROLE_INFO];
              return (
                <View key={roleId} style={styles.listRow}>
                  <Text style={[styles.listMain, { color: info?.accent ?? COLORS.text }]}>
                    {info?.label ?? roleId}
                  </Text>
                  <Text style={styles.listMeta}>
                    {rs.wins}W / {rs.played}P (
                    {rs.played > 0 ? Math.round((rs.wins / rs.played) * 100) : 0}%)
                  </Text>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Archetype Awards Earned</Text>
          {!profileSummary || profileSummary.awardsEarned.length === 0 ? (
            <Text style={styles.empty}>No awards unlocked yet.</Text>
          ) : (
            profileSummary.awardsEarned.map((a, idx) => (
              <Text key={`${a.matchId}_${idx}`} style={styles.awardLine}>
                🏆 {a.title}
              </Text>
            ))
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Recent Match History</Text>
          {!profileSummary || profileSummary.recentMatches.length === 0 ? (
            <Text style={styles.empty}>No completed matches recorded yet.</Text>
          ) : (
            profileSummary.recentMatches.map((m) => (
              <View key={m.matchId} style={styles.listRow}>
                <Text style={styles.listMain}>
                  {ROLE_INFO[m.roleId]?.label ?? m.roleId} ({m.team})
                </Text>
                <Text
                  style={[
                    styles.listMeta,
                    { color: m.result === 'WIN' ? COLORS.emerald : COLORS.crimson },
                  ]}
                >
                  {m.result}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, gap: 12, paddingBottom: 28 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  backText: { color: COLORS.cyan, fontWeight: '800', fontSize: 13 },
  title: { color: COLORS.text, fontWeight: '900', fontSize: 16 },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  kicker: { color: COLORS.cyan, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  callsign: { color: COLORS.text, fontSize: 22, fontWeight: '900' },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  statBox: {
    flex: 1,
    backgroundColor: 'rgba(11,18,32,0.9)',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statVal: { color: COLORS.text, fontSize: 20, fontWeight: '900' },
  statLbl: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
  sectionTitle: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  settingSub: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  mutedSmall: { color: COLORS.textDim, fontSize: 11 },
  empty: { color: COLORS.textDim, fontSize: 12 },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148,163,184,0.1)',
  },
  listMain: { color: COLORS.text, fontSize: 12.5, fontWeight: '700' },
  listMeta: { color: COLORS.textMuted, fontSize: 12, fontWeight: '800' },
  awardLine: { color: COLORS.amber, fontSize: 12.5, fontWeight: '800' },
});
