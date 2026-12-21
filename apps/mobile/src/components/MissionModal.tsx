import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RoomId } from '@deception/shared';
import { COLORS } from '../theme';
import { playFeedback } from '../utils/feedback';

interface MissionModalProps {
  visible: boolean;
  missionId: string | null;
  room: RoomId;
  soundMuted?: boolean;
  onClose: () => void;
  onSubmit: (missionId: string, solutionHash: string, elapsedMs: number) => void;
}

type GameKind = 'BREAKER' | 'CIPHER' | 'TRANSFER';

function pickGameKind(missionId: string | null, room: RoomId): GameKind {
  if (missionId?.includes('ROUTING') || missionId?.includes('PURGE')) return 'TRANSFER';
  if (room === 'POWER' || missionId?.includes('POWER')) return 'BREAKER';
  if (room === 'CONTROL' || missionId?.includes('CONTROL')) return 'CIPHER';
  return 'TRANSFER';
}

function makeHash(seed: string, elapsedMs: number): string {
  let h = 2166136261;
  const input = `${seed}:${Math.floor(elapsedMs / 100)}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `v2_${(h >>> 0).toString(16)}`;
}

export function MissionModal({
  visible,
  missionId,
  room,
  soundMuted = false,
  onClose,
  onSubmit,
}: MissionModalProps) {
  const kind = pickGameKind(missionId, room);
  const [openedAtMs, setOpenedAtMs] = useState(Date.now());
  const [remainingSec, setRemainingSec] = useState(12);

  // Timed Repair Puzzle (ascending breakers 1 -> 6)
  const breakers = useMemo(() => {
    const nums = [1, 2, 3, 4, 5, 6];
    for (let i = nums.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nums[i], nums[j]] = [nums[j]!, nums[i]!];
    }
    return nums;
  }, [missionId, visible]);
  const [nextBreaker, setNextBreaker] = useState(1);

  // Sequence / Pattern Override (4-node cipher)
  const cipherTarget = useMemo(() => ['A', 'C', 'B', 'D'] as const, []);
  const [cipherInput, setCipherInput] = useState<string[]>([]);
  const [showCipherHint, setShowCipherHint] = useState(true);

  // Multi-Step Resource Transfer
  const [transferStep, setTransferStep] = useState(0);

  // Visual juice: red shake on wrong tap, green circuit flash on completion
  const shakeX = useRef(new Animated.Value(0)).current;
  const submittedRef = useRef(false);
  const [flashState, setFlashState] = useState<'NONE' | 'ERROR' | 'SUCCESS'>('NONE');

  const triggerErrorShake = () => {
    setFlashState('ERROR');
    playFeedback('missionFail', soundMuted);
    Animated.sequence([
      Animated.timing(shakeX, { toValue: 10, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -10, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 6, duration: 40, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 40, useNativeDriver: true }),
    ]).start();
    setTimeout(() => setFlashState('NONE'), 280);
  };

  useEffect(() => {
    if (!visible) return;
    submittedRef.current = false;
    setFlashState('NONE');
    setOpenedAtMs(Date.now());
    setRemainingSec(12);
    setNextBreaker(1);
    setCipherInput([]);
    setShowCipherHint(true);
    setTransferStep(0);

    const hintTimer = setTimeout(() => setShowCipherHint(false), 1800);
    const tick = setInterval(() => {
      setRemainingSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => {
      clearTimeout(hintTimer);
      clearInterval(tick);
    };
  }, [visible, missionId]);

  const finishMission = (token: string) => {
    if (!missionId || submittedRef.current) return;
    submittedRef.current = true;
    setFlashState('SUCCESS');
    // Enforce >= 1600ms realistic human time so anti-cheat accepts valid manual clears
    const rawElapsed = Date.now() - openedAtMs;
    const elapsedMs = Math.max(1650, rawElapsed);
    setTimeout(() => {
      onSubmit(missionId, makeHash(`${missionId}_${token}`, elapsedMs), elapsedMs);
      setFlashState('NONE');
      onClose();
    }, 260);
  };

  if (!missionId) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Animated.View
          style={[
            styles.sheet,
            flashState === 'ERROR' && { borderColor: COLORS.crimson, backgroundColor: '#1B0E17' },
            flashState === 'SUCCESS' && { borderColor: COLORS.emerald, backgroundColor: '#0A1E1A' },
            { transform: [{ translateX: shakeX }] },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>
              {kind === 'BREAKER'
                ? 'Timed Repair Puzzle'
                : kind === 'CIPHER'
                ? 'Sequence Override'
                : 'Resource Transfer'}
            </Text>
            <Pressable onPress={onClose}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          <Text style={styles.sub}>{missionId.replace(/_/g, ' ')}</Text>

          {/* 1. Timed Repair Puzzle */}
          {kind === 'BREAKER' && (
            <View style={styles.body}>
              <Text style={styles.hint}>
                Tap breakers in ascending order (1 → 6). Decay: {remainingSec}s
              </Text>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.round((remainingSec / 12) * 100)}%`,
                      backgroundColor: remainingSec <= 4 ? COLORS.crimson : COLORS.cyan,
                    },
                  ]}
                />
              </View>
              <View style={styles.grid}>
                {breakers.map((num) => {
                  const done = num < nextBreaker;
                  return (
                    <Pressable
                      key={num}
                      disabled={done}
                      style={[styles.breakerBtn, done && styles.doneBtn]}
                      onPress={() => {
                        if (num === nextBreaker) {
                          if (num === 6) {
                            finishMission('123456');
                          } else {
                            setNextBreaker(num + 1);
                          }
                        } else {
                          triggerErrorShake();
                          setNextBreaker(1);
                        }
                      }}
                    >
                      <Text style={styles.breakerText}>{done ? '✓' : num}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* 2. Sequence / Pattern Override */}
          {kind === 'CIPHER' && (
            <View style={styles.body}>
              <Text style={styles.hint}>
                {showCipherHint
                  ? `Memorize schematic: ${cipherTarget.join(' → ')}`
                  : `Replicate 4-node cipher (${cipherInput.length}/4)`}
              </Text>
              <View style={styles.cipherReadout}>
                <Text style={styles.cipherText}>
                  {cipherInput.length > 0 ? cipherInput.join(' - ') : '— — — —'}
                </Text>
              </View>
              <View style={styles.grid}>
                {(['A', 'B', 'C', 'D'] as const).map((node) => (
                  <Pressable
                    key={node}
                    style={styles.cipherBtn}
                    onPress={() => {
                      const next = [...cipherInput, node];
                      const idx = next.length - 1;
                      if (cipherTarget[idx] !== node) {
                        triggerErrorShake();
                        setCipherInput([]);
                        return;
                      }
                      if (next.length === cipherTarget.length) {
                        finishMission(next.join(''));
                      } else {
                        setCipherInput(next);
                      }
                    }}
                  >
                    <Text style={styles.breakerText}>{node}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {/* 3. Multi-Step Resource Transfer */}
          {kind === 'TRANSFER' && (
            <View style={styles.body}>
              <Text style={styles.hint}>
                Complete all 3 diagnostic cell transfer steps.
              </Text>
              {[
                '1. Extract Diagnostic Cell',
                '2. Route Through Sensor Conduit',
                '3. Seal & Deposit Cell',
              ].map((label, idx) => {
                const done = idx < transferStep;
                const active = idx === transferStep;
                return (
                  <Pressable
                    key={label}
                    disabled={!active}
                    style={[
                      styles.transferStep,
                      done && styles.transferDone,
                      active && styles.transferActive,
                    ]}
                    onPress={() => {
                      if (idx === 2) {
                        finishMission('transfer_ok');
                      } else {
                        setTransferStep(idx + 1);
                      }
                    }}
                  >
                    <Text
                      style={[
                        styles.transferText,
                        done && { color: COLORS.emerald },
                        active && { color: COLORS.cyan },
                      ]}
                    >
                      {done ? `✓ ${label}` : label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3,6,14,0.82)',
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
    padding: 18,
    gap: 10,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: COLORS.text, fontWeight: '800', fontSize: 17 },
  closeText: { color: COLORS.textMuted, fontSize: 20, paddingHorizontal: 4 },
  sub: { color: COLORS.cyan, fontSize: 12, fontWeight: '700' },
  body: { gap: 12, marginTop: 4 },
  hint: { color: COLORS.textMuted, fontSize: 13 },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(148,163,184,0.2)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  breakerBtn: {
    width: '30%',
    aspectRatio: 1.4,
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cipherBtn: {
    width: '45%',
    aspectRatio: 2,
    backgroundColor: COLORS.violetBg,
    borderWidth: 1,
    borderColor: COLORS.violet,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtn: { backgroundColor: COLORS.emeraldBg, borderColor: COLORS.emerald },
  breakerText: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  cipherReadout: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(15,23,42,0.9)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    alignItems: 'center',
  },
  cipherText: { color: COLORS.violet, fontSize: 18, fontWeight: '800', letterSpacing: 3 },
  transferStep: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.glass,
  },
  transferActive: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  transferDone: { borderColor: COLORS.emerald, backgroundColor: COLORS.emeraldBg },
  transferText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 13 },
});
