import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot } from '@deception/shared';
import { COLORS, FONTS, ROLE_INFO, formatCountdown } from '../theme';
import { IconLock, IconShield } from './GameIcons';

interface RoleBriefingModalProps {
  snapshot: ClientMatchSnapshot;
}

/**
 * Interactive Tap-to-Reveal Classified Role Card with smooth flip scale animation.
 */
export function RoleBriefingModal({ snapshot }: RoleBriefingModalProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  const [revealed, setRevealed] = useState(false);
  const flipAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const handleReveal = () => {
    if (revealed) return;
    Animated.sequence([
      Animated.timing(flipAnim, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(flipAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
    setTimeout(() => setRevealed(true), 140);
  };

  const { role, team } = snapshot.myState;
  const info = ROLE_INFO[role];
  const teamColor =
    team === 'SABOTEUR'
      ? COLORS.crimson
      : team === 'NEUTRAL'
      ? COLORS.amber
      : COLORS.emerald;

  return (
    <View style={styles.wrap}>
      <Pressable onPress={handleReveal} style={{ width: '100%' }}>
        <Animated.View
          style={[
            styles.card,
            {
              borderColor: revealed ? teamColor : COLORS.amber,
              transform: [{ scaleX: flipAnim }],
            },
          ]}
        >
          {!revealed ? (
            <>
              <IconLock size={34} color={COLORS.amber} />
              <Text style={styles.kicker}>CLASSIFIED DOSSIER</Text>
              <Text style={styles.roleTitle}>TAP TO DECRYPT</Text>
              <Text style={styles.ability}>
                Reveal your secret operative assignment before Round 1 begins.
              </Text>
              <Text style={styles.countdown}>
                DEPLOYING IN {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
              </Text>
            </>
          ) : (
            <>
              <IconShield size={24} color={teamColor} />
              <Text style={styles.kicker}>ASSIGNMENT CONFIRMED</Text>
              <View style={[styles.teamPill, { backgroundColor: `${teamColor}22`, borderColor: teamColor }]}>
                <Text style={[styles.teamText, { color: teamColor }]}>TEAM // {team}</Text>
              </View>
              <Text style={[styles.roleTitle, { color: teamColor }]}>{info.label.toUpperCase()}</Text>
              <Text style={styles.ability}>{info.ability}</Text>
              <View style={styles.divider} />
              <Text style={styles.meta}>SECTOR: {snapshot.myState.currentRoom} · {snapshot.preset}</Text>
              <Text style={styles.countdown}>
                ROUND 1 IN {formatCountdown(snapshot.phaseEndsAtMs, nowMs)}
              </Text>
            </>
          )}
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: {
    width: '100%',
    backgroundColor: 'rgba(19, 22, 27, 0.94)',
    borderWidth: 1.5,
    borderRadius: 4,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  kicker: { color: COLORS.textMuted, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 2 },
  teamPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 2,
    borderWidth: 1,
  },
  teamText: { fontSize: 11, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 1.2 },
  roleTitle: { color: COLORS.text, fontSize: 32, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 2 },
  ability: { color: COLORS.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  divider: {
    width: '100%',
    height: 1,
    backgroundColor: COLORS.glassBorder,
    marginVertical: 4,
  },
  meta: { color: COLORS.text, fontSize: 11.5, fontFamily: FONTS.mono, fontWeight: '700' },
  countdown: { color: COLORS.amber, fontSize: 13, fontFamily: FONTS.mono, fontWeight: '800', marginTop: 4 },
});
