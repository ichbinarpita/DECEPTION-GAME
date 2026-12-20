import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, FONTS } from '../theme';
import { IconAlert, IconCheck, IconMic, IconShield } from './GameIcons';

export const AGREEMENT_VERSION = '1.0.0';
const STORAGE_KEY = 'deception_agreement_version_v1';

interface AgreementGateProps {
  children: React.ReactNode;
  forceOpen?: boolean;
  onCloseReview?: () => void;
}

async function readAcceptedVersion(): Promise<string | null> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      return window.localStorage.getItem(STORAGE_KEY);
    }
    return await AsyncStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

async function saveAcceptedVersion(ver: string): Promise<void> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, ver);
      return;
    }
    await AsyncStorage.setItem(STORAGE_KEY, ver);
  } catch {
    // Graceful no-op
  }
}

/**
 * Mandatory First-Launch User Agreement & Voice Privacy Gate.
 * Blocks ALL game routes until the player explicitly acknowledges v1.0.0.
 */
export function AgreementGate({
  children,
  forceOpen = false,
  onCloseReview,
}: AgreementGateProps) {
  const [checked, setChecked] = useState(forceOpen);
  const [accepted, setAccepted] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [ackTerms, setAckTerms] = useState(false);
  const [ackMic, setAckMic] = useState(false);

  useEffect(() => {
    if (forceOpen) {
      setChecked(true);
      return;
    }
    void readAcceptedVersion().then((val) => {
      setAccepted(val === AGREEMENT_VERSION);
      setChecked(true);
    });
  }, [forceOpen]);

  if (!checked) {
    return <View style={styles.loading} />;
  }

  if (accepted && !forceOpen) {
    return <>{children}</>;
  }

  if (declined && !forceOpen) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.deniedWrap}>
          <IconAlert size={42} color={COLORS.crimson} />
          <Text style={styles.deniedTitle}>ACCESS DENIED</Text>
          <Text style={styles.deniedBody}>
            DECEPTION requires acceptance of the User Agreement, Voice Privacy Notice,
            and Fair Play Conduct Policy before initializing live multiplayer services.
          </Text>
          <Pressable
            style={styles.primaryBtn}
            onPress={() => setDeclined(false)}
          >
            <Text style={styles.primaryBtnText}>REVIEW AGREEMENT AGAIN</Text>
          </Pressable>
          {Platform.OS === 'android' && (
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => BackHandler.exitApp()}
            >
              <Text style={styles.secondaryBtnText}>EXIT APPLICATION</Text>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const canAccept = ackTerms && ackMic;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.shell}>
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <IconShield size={20} color={COLORS.amber} />
            <Text style={styles.kicker}>CLASSIFIED ACCESS PROTOCOL · v{AGREEMENT_VERSION}</Text>
          </View>
          <Text style={styles.title}>USER AGREEMENT & PRIVACY</Text>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <View style={styles.section}>
            <Text style={styles.secHeading}>1. TERMS OF USE</Text>
            <Text style={styles.secBody}>
              DECEPTION is a multiplayer social-deduction game operated on local or dedicated
              matchmaking servers. By accessing the game, you agree not to exploit server
              APIs, tamper with match telemetry, reverse-engineer hidden roles, or disrupt
              other operatives. Guest accounts and match histories may be reset during updates.
            </Text>
          </View>

          <View style={styles.section}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <IconMic size={14} color={COLORS.emerald} />
              <Text style={styles.secHeading}>2. MICROPHONE & VOICE AUDIO PRIVACY</Text>
            </View>
            <Text style={styles.secBody}>
              Optional Voice Chat uses your device microphone ONLY when you actively hold the
              Push-to-Talk button or enable Hands-Free Mic inside a live room. Short voice
              transmissions (max 12s / 160 KB) are relayed transiently over Socket.IO to other
              eligible players in your room (Contained players are isolated) and are NEVER
              permanently recorded, archived, or sold by the game.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.secHeading}>3. FAIR PLAY & ZERO-TOLERANCE CONDUCT</Text>
            <Text style={styles.secBody}>
              Harassment, hate speech, threats, impersonation, audio flooding, or intentional
              griefing are strictly prohibited. Players may mute, block, or report offenders
              at any time via the in-game Safety & Moderation controls.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            style={styles.checkRow}
            onPress={() => setAckTerms((v) => !v)}
          >
            <View style={[styles.checkbox, ackTerms && styles.checkboxChecked]}>
              {ackTerms && <IconCheck size={12} color="#0A0B0D" />}
            </View>
            <Text style={styles.checkLabel}>
              I accept the User Agreement & Conduct Policy
            </Text>
          </Pressable>

          <Pressable
            style={styles.checkRow}
            onPress={() => setAckMic((v) => !v)}
          >
            <View style={[styles.checkbox, ackMic && styles.checkboxChecked]}>
              {ackMic && <IconCheck size={12} color="#0A0B0D" />}
            </View>
            <Text style={styles.checkLabel}>
              I understand Voice Chat uses my device microphone when enabled
            </Text>
          </Pressable>

          <Pressable
            disabled={!canAccept}
            style={[styles.primaryBtn, !canAccept && styles.disabled]}
            onPress={async () => {
              await saveAcceptedVersion(AGREEMENT_VERSION);
              setAccepted(true);
              onCloseReview?.();
            }}
          >
            <Text style={styles.primaryBtnText}>
              {forceOpen ? 'ACKNOWLEDGE & CLOSE' : 'ACCEPT & INITIALIZE'}
            </Text>
          </Pressable>

          {!forceOpen ? (
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => setDeclined(true)}
            >
              <Text style={styles.secondaryBtnText}>DECLINE</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.secondaryBtn} onPress={onCloseReview}>
              <Text style={styles.secondaryBtnText}>CLOSE</Text>
            </Pressable>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: COLORS.bg },
  safe: { flex: 1, backgroundColor: COLORS.bg },
  shell: { flex: 1, maxWidth: 480, width: '100%', alignSelf: 'center', padding: 16, gap: 12 },
  header: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    paddingLeft: 12,
    gap: 2,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kicker: { color: COLORS.amber, fontSize: 10, fontFamily: FONTS.mono, letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 24, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 1.5 },
  scroll: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 3,
  },
  scrollContent: { padding: 14, gap: 14 },
  section: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.glassBorder,
    paddingBottom: 12,
    gap: 6,
  },
  secHeading: { color: COLORS.text, fontSize: 12, fontFamily: FONTS.mono, fontWeight: '700', letterSpacing: 1 },
  secBody: { color: COLORS.textMuted, fontSize: 12.5, lineHeight: 19 },
  footer: { gap: 9 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 19,
    height: 19,
    borderWidth: 1.5,
    borderColor: COLORS.textMuted,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.glass,
  },
  checkboxChecked: { backgroundColor: COLORS.emerald, borderColor: COLORS.emerald },
  checkLabel: { color: COLORS.text, fontSize: 12, flex: 1 },
  primaryBtn: {
    backgroundColor: COLORS.crimson,
    borderRadius: 3,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontFamily: FONTS.mono,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
    borderRadius: 3,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontFamily: FONTS.mono,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  deniedWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
    gap: 14,
  },
  deniedTitle: { color: COLORS.crimson, fontSize: 26, fontFamily: FONTS.display, fontWeight: '800', letterSpacing: 2 },
  deniedBody: { color: COLORS.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  disabled: { opacity: 0.4 },
});
