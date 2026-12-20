import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme';

interface HowToPlayModalProps {
  visible: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    badge: 'STEP 1 OF 4',
    title: 'Move & Leave Telemetry',
    body: 'Tap adjacent rooms on the 6-node Facility Map (Doors D1–D8). Every 3.5-second move logs real ground-truth door data. Complete missions to push Facility Integrity to 100%.',
  },
  {
    badge: 'STEP 2 OF 4',
    title: 'Decode the 5 Clue Types',
    body: 'Each Evidence Sync deals pocket Clue Cards: ● VERIFIED (exact telemetry), ○ INCOMPLETE (missing field), ▲ CONTEXTUAL (true red herrings), ◆ PRIVATE (role intel), and hidden ALTERED lies forged by Saboteurs.',
  },
  {
    badge: 'STEP 3 OF 4',
    title: 'Pinboard Info-Warfare',
    body: 'During Discussion, tap pocket clues to Pin, Redact 1 field, or Forge (Saboteurs, Round 2+). React VOUCH / DOUBT / CONFLICT, trade 1-on-1 Proximity Whispers, or let the Analyst Audit a pinned card.',
  },
  {
    badge: 'STEP 4 OF 4',
    title: 'Vote, Shield & Contain',
    body: 'Cast a secret Containment vote or SKIP. Ties cause NO containment. The Medic can shield 1 player once per match. Contained players keep playing via 1 anonymous Diagnostic Ping per round!',
  },
] as const;

export function HowToPlayModal({ visible, onClose }: HowToPlayModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const step = STEPS[stepIdx]!;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.badge}>{step.badge}</Text>
          <Text style={styles.title}>{step.title}</Text>
          <Text style={styles.body}>{step.body}</Text>

          <View style={styles.dots}>
            {STEPS.map((_, idx) => (
              <View
                key={idx}
                style={[styles.dot, idx === stepIdx && styles.dotActive]}
              />
            ))}
          </View>

          <View style={styles.btnRow}>
            {stepIdx > 0 ? (
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => setStepIdx((i) => i - 1)}
              >
                <Text style={styles.secondaryText}>Back</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.secondaryBtn} onPress={onClose}>
                <Text style={styles.secondaryText}>Close</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.primaryBtn}
              onPress={() => {
                if (stepIdx < STEPS.length - 1) {
                  setStepIdx((i) => i + 1);
                } else {
                  setStepIdx(0);
                  onClose();
                }
              }}
            >
              <Text style={styles.primaryText}>
                {stepIdx < STEPS.length - 1 ? 'Next →' : 'Got It'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3,6,14,0.86)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  badge: { color: COLORS.cyan, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 21, fontWeight: '900' },
  body: { color: COLORS.textMuted, fontSize: 13.5, lineHeight: 20 },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center', paddingVertical: 4 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(148,163,184,0.3)' },
  dotActive: { width: 22, backgroundColor: COLORS.cyan },
  btnRow: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryText: { color: COLORS.textMuted, fontWeight: '800', fontSize: 13 },
  primaryBtn: {
    flex: 1,
    backgroundColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryText: { color: '#060A13', fontWeight: '900', fontSize: 13 },
});
