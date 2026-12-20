import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COSMETIC_HEADGEAR_IDS, VISOR_TINT_IDS } from '@deception/shared';
import { AgreementGate } from '../src/components/AgreementGate';
import { IconShield } from '../src/components/GameIcons';
import { useMatchStore } from '../src/store/matchStore';
import { COLORS, FONTS, ROLE_INFO } from '../src/theme';

export default function ProfileScreen() {
  const router = useRouter();
  const [showAgreement, setShowAgreement] = useState(false);
  const {
    user,
    profileSummary,
    leaderboard,
    dailyStreak,
    colorblindMode,
    soundMuted,
    blockedUserIds,
    selectedAvatarId,
    selectedAvatarColor,
    selectedHeadgear,
    selectedVisorTint,
    setAvatarSelection,
    toggleColorblindMode,
    toggleSoundMuted,
    fetchProfile,
    fetchLeaderboard,
  } = useMatchStore();

  useEffect(() => {
    void fetchLeaderboard();
    if (user) {
      void fetchProfile();
    }
  }, [user, fetchProfile, fetchLeaderboard]);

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
          <Text style={styles.kicker}>OPERATIVE · {profileSummary?.rankTitle?.toUpperCase() ?? 'ROOKIE'} (LVL {profileSummary?.level ?? 1})</Text>
          <Text style={styles.callsign}>{user?.displayName ?? 'Guest (Not Signed In)'}</Text>
          <Text style={styles.mutedSmall}>
            XP: {profileSummary?.xp ?? 0}
            {profileSummary?.nextXp ? ` / ${profileSummary.nextXp} to next rank` : ' (MAX RANK)'}
          </Text>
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
          <Text style={styles.sectionTitle}>3D Wardrobe & Cosmetics</Text>
          <Text style={styles.mutedSmall}>
            Headgear (Starter free · earn XP or Daily Streak to unlock)
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {COSMETIC_HEADGEAR_IDS.map((hg) => {
              const unlocked = (profileSummary?.unlockedHeadgear ?? ['NONE', 'FEDORA']).includes(hg);
              const equipped = selectedHeadgear === hg;
              return (
                <Pressable
                  key={hg}
                  disabled={!unlocked}
                  style={{
                    borderWidth: 1,
                    borderColor: equipped ? COLORS.cyan : COLORS.glassBorder,
                    backgroundColor: equipped ? COLORS.cyanBg : 'rgba(11,18,32,0.85)',
                    borderRadius: 8,
                    paddingHorizontal: 9,
                    paddingVertical: 6,
                    opacity: unlocked ? 1 : 0.4,
                  }}
                  onPress={() =>
                    void setAvatarSelection(selectedAvatarId, selectedAvatarColor, hg, selectedVisorTint)
                  }
                >
                  <Text style={{ color: equipped ? COLORS.cyan : COLORS.text, fontSize: 10.5, fontWeight: '800' }}>
                    {unlocked ? hg.replace('_', ' ') : `🔒 ${hg.replace('_', ' ')}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.mutedSmall}>Visor Tints</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {VISOR_TINT_IDS.map((vt) => {
              const unlocked = (profileSummary?.unlockedVisorTints ?? ['CYAN', 'AMBER']).includes(vt);
              const equipped = selectedVisorTint === vt;
              return (
                <Pressable
                  key={vt}
                  disabled={!unlocked}
                  style={{
                    borderWidth: 1,
                    borderColor: equipped ? COLORS.amber : COLORS.glassBorder,
                    backgroundColor: equipped ? COLORS.amberBg : 'rgba(11,18,32,0.85)',
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    opacity: unlocked ? 1 : 0.4,
                  }}
                  onPress={() =>
                    void setAvatarSelection(selectedAvatarId, selectedAvatarColor, selectedHeadgear, vt)
                  }
                >
                  <Text style={{ color: equipped ? COLORS.amber : COLORS.text, fontSize: 10.5, fontWeight: '800' }}>
                    {unlocked ? vt : `🔒 ${vt}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Ranks & Global Leaderboard</Text>
          {leaderboard.length === 0 ? (
            <Text style={styles.empty}>No ranked players yet — play a match to claim #1!</Text>
          ) : (
            leaderboard.slice(0, 10).map((row, idx) => (
              <View key={row.userId} style={styles.listRow}>
                <Text style={styles.listMain}>
                  #{idx + 1} {row.displayName} · {row.rankTitle}
                </Text>
                <Text style={[styles.listMeta, { color: COLORS.amber }]}>
                  {row.xp} XP · {row.winRate}%
                </Text>
              </View>
            ))
          )}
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
          <Pressable
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              borderWidth: 1,
              borderColor: COLORS.glassBorder,
              backgroundColor: COLORS.bgElevated,
              borderRadius: 3,
              paddingVertical: 9,
              marginTop: 4,
            }}
            onPress={() => setShowAgreement(true)}
          >
            <IconShield size={14} color={COLORS.amber} />
            <Text style={{ color: COLORS.amber, fontFamily: FONTS.mono, fontSize: 11, fontWeight: '700' }}>
              VIEW USER AGREEMENT & MIC PRIVACY
            </Text>
          </Pressable>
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
          <Text style={styles.sectionTitle}>Career Medals & Archetype Awards</Text>
          {(!profileSummary ||
            (profileSummary.awardsEarned.length === 0 && profileSummary.medals.length === 0)) ? (
            <Text style={styles.empty}>No awards or medals unlocked yet.</Text>
          ) : (
            <>
              {profileSummary.medals.map((medal) => (
                <Text key={medal} style={[styles.awardLine, { color: COLORS.cyan }]}>
                  🎖 {medal}
                </Text>
              ))}
              {profileSummary.awardsEarned.map((a, idx) => (
                <Text key={`${a.matchId}_${idx}`} style={styles.awardLine}>
                  🏆 {a.title}
                </Text>
              ))}
            </>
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
      {showAgreement && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: COLORS.bg,
          }}
        >
          <AgreementGate forceOpen onCloseReview={() => setShowAgreement(false)}>
            <View />
          </AgreementGate>
        </View>
      )}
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
