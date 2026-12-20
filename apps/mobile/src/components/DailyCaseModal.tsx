import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { DailyCasePayload, DailyCaseResult } from '../store/matchStore';
import { COLORS, clueBadgeStyle } from '../theme';

interface DailyCaseModalProps {
  visible: boolean;
  colorblindMode: boolean;
  onClose: () => void;
  onFetchCase: () => Promise<DailyCasePayload | null>;
  onSubmitCase: (
    caseDate: string,
    selectedSuspectId: string,
    elapsedSec: number
  ) => Promise<DailyCaseResult | null>;
}

export function DailyCaseModal({
  visible,
  colorblindMode,
  onClose,
  onFetchCase,
  onSubmitCase,
}: DailyCaseModalProps) {
  const [loading, setLoading] = useState(false);
  const [puzzle, setPuzzle] = useState<DailyCasePayload | null>(null);
  const [result, setResult] = useState<DailyCaseResult | null>(null);
  const [remainingSec, setRemainingSec] = useState(60);
  const [openedAtMs, setOpenedAtMs] = useState(Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setResult(null);
    setSelectedId(null);
    setRemainingSec(60);
    setOpenedAtMs(Date.now());
    setLoading(true);
    void onFetchCase().then((data) => {
      if (!active) return;
      setPuzzle(data);
      setRemainingSec(data?.timeLimitSec ?? 60);
      setOpenedAtMs(Date.now());
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [visible, onFetchCase]);

  useEffect(() => {
    if (!visible || !puzzle || result) return;
    const id = setInterval(() => {
      const elapsed = Math.floor((Date.now() - openedAtMs) / 1000);
      setRemainingSec(Math.max(0, puzzle.timeLimitSec - elapsed));
    }, 250);
    return () => clearInterval(id);
  }, [visible, puzzle, result, openedAtMs]);

  const handleSubmit = async (suspectId: string) => {
    if (!puzzle || result) return;
    setSelectedId(suspectId);
    const elapsedSec = (Date.now() - openedAtMs) / 1000;
    const res = await onSubmitCase(puzzle.caseDate, suspectId, elapsedSec);
    if (res) setResult(res);
  };

  const suspectName = (id?: string) =>
    puzzle?.suspects.find((s) => s.id === id)?.name ?? id ?? 'Unknown';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.kicker}>DAILY 60-SECOND SOLO CASE</Text>
              <Text style={styles.title}>{puzzle?.title ?? 'Loading Case...'}</Text>
            </View>
            <Pressable onPress={onClose}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>

          {loading ? (
            <ActivityIndicator color={COLORS.cyan} style={{ paddingVertical: 32 }} />
          ) : !puzzle ? (
            <Text style={styles.muted}>Could not reach server for today's case.</Text>
          ) : (
            <ScrollView contentContainerStyle={styles.scroll}>
              {/* Timer Bar */}
              {!result && (
                <View style={styles.timerBox}>
                  <Text
                    style={[
                      styles.timerText,
                      remainingSec <= 15 && { color: COLORS.crimson },
                    ]}
                  >
                    ⏱ {remainingSec}s remaining
                  </Text>
                  <View style={styles.track}>
                    <View
                      style={[
                        styles.fill,
                        {
                          width: `${Math.round((remainingSec / puzzle.timeLimitSec) * 100)}%`,
                          backgroundColor: remainingSec <= 15 ? COLORS.crimson : COLORS.amber,
                        },
                      ]}
                    />
                  </View>
                </View>
              )}

              <Text style={styles.briefing}>{puzzle.briefing}</Text>

              {/* 4 Facility Logs */}
              <View style={styles.logs}>
                {puzzle.logs.map((log) => {
                  const badge = clueBadgeStyle(log.visibleType, colorblindMode);
                  const isContradiction =
                    result?.contradictionLogIds.includes(log.clueId) ?? false;
                  return (
                    <View
                      key={log.clueId}
                      style={[
                        styles.logCard,
                        isContradiction && styles.contradictionHighlight,
                      ]}
                    >
                      <View style={styles.logTop}>
                        <Text style={[styles.logBadge, { color: badge.color }]}>
                          {badge.label}
                        </Text>
                        <Text style={styles.logBy}>
                          by {suspectName(log.provenance.sharedBy)}
                        </Text>
                      </View>
                      <Text style={styles.logHeadline}>{log.headline}</Text>
                    </View>
                  );
                })}
              </View>

              {/* Suspect Picker OR Verdict */}
              {!result ? (
                <View style={styles.suspectSection}>
                  <Text style={styles.sectionLabel}>WHO FORGED A REPORT?</Text>
                  <View style={styles.suspectGrid}>
                    {puzzle.suspects.map((s) => (
                      <Pressable
                        key={s.id}
                        style={styles.suspectBtn}
                        onPress={() => handleSubmit(s.id)}
                      >
                        <Text style={styles.suspectText}>{s.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    styles.verdictCard,
                    { borderColor: result.correct ? COLORS.emerald : COLORS.crimson },
                  ]}
                >
                  <Text
                    style={[
                      styles.verdictTitle,
                      { color: result.correct ? COLORS.emerald : COLORS.crimson },
                    ]}
                  >
                    {result.correct
                      ? '✓ CASE SOLVED!'
                      : result.timedOut
                      ? '⏱ TIME EXPIRED'
                      : `✗ WRONG SUSPECT (${suspectName(selectedId ?? '')})`}
                  </Text>
                  <Text style={styles.verdictText}>{result.explanation}</Text>
                  <Text style={styles.streakText}>
                    🔥 Streak: {result.streak} · Solve Rate: {result.stats.solveRate}% (
                    {result.stats.completionCount} played)
                  </Text>
                  <Pressable style={styles.doneBtn} onPress={onClose}>
                    <Text style={styles.doneBtnText}>Back to Home</Text>
                  </Pressable>
                </View>
              )}
            </ScrollView>
          )}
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
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  kicker: { color: COLORS.amber, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  close: { color: COLORS.textMuted, fontSize: 20, paddingHorizontal: 4 },
  muted: { color: COLORS.textMuted, fontSize: 13 },
  scroll: { gap: 10, paddingBottom: 6 },
  timerBox: { gap: 4 },
  timerText: { color: COLORS.amber, fontSize: 12, fontWeight: '800' },
  track: {
    height: 6,
    borderRadius: 4,
    backgroundColor: 'rgba(148,163,184,0.2)',
    overflow: 'hidden',
  },
  fill: { height: '100%' },
  briefing: { color: COLORS.textMuted, fontSize: 12, lineHeight: 17 },
  logs: { gap: 8 },
  logCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  contradictionHighlight: { borderColor: COLORS.crimson, backgroundColor: COLORS.crimsonBg },
  logTop: { flexDirection: 'row', justifyContent: 'space-between' },
  logBadge: { fontSize: 9, fontWeight: '800' },
  logBy: { color: COLORS.textDim, fontSize: 10, fontWeight: '700' },
  logHeadline: { color: COLORS.text, fontSize: 12.5, lineHeight: 17 },
  suspectSection: { gap: 8, marginTop: 4 },
  sectionLabel: { color: COLORS.cyan, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  suspectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suspectBtn: {
    width: '48%',
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  suspectText: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  verdictCard: {
    borderWidth: 1.5,
    borderRadius: 12,
    backgroundColor: COLORS.glass,
    padding: 12,
    gap: 8,
  },
  verdictTitle: { fontSize: 15, fontWeight: '900' },
  verdictText: { color: COLORS.text, fontSize: 12.5, lineHeight: 18 },
  streakText: { color: COLORS.amber, fontSize: 11.5, fontWeight: '800' },
  doneBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  doneBtnText: { color: '#060A13', fontWeight: '900', fontSize: 13 },
});
