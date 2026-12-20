import React, { useMemo, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import type { ClientMatchSnapshot, TruthTimelinePayload } from '@deception/shared';
import { COLORS } from '../theme';

interface TruthTimelineProps {
  snapshot: ClientMatchSnapshot;
  timeline: TruthTimelinePayload;
}

type TimelineFilter = 'ALL' | 'FORGERIES' | 'SABOTAGES' | 'VOTES';

function formatEventTime(tsMs: number, baseMs: number): string {
  const sec = Math.max(0, Math.floor((tsMs - baseMs) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function TruthTimeline({ snapshot, timeline }: TruthTimelineProps) {
  const [filter, setFilter] = useState<TimelineFilter>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  const playerName = (pid?: string) => {
    if (!pid) return 'Unknown';
    if (pid === 'SKIP') return 'SKIP';
    return snapshot.publicPlayers.find((p) => p.playerId === pid)?.displayName ?? pid;
  };

  const baseMs = timeline.groundTruthLog[0]?.timestampMs ?? 0;

  // Map clueId -> forgery metadata
  const forgeryByClueId = useMemo(() => {
    const map = new Map<string, TruthTimelinePayload['forgeriesExposed'][number]>();
    for (const f of timeline.forgeriesExposed) {
      map.set(f.clueId, f);
    }
    return map;
  }, [timeline.forgeriesExposed]);

  // Compute voters swayed onto a framed player in the same round
  const getVotersForFramed = (round: number, framedActorId: string): string[] => {
    if (!framedActorId) return [];
    const voters: string[] = [];
    for (const ev of timeline.groundTruthLog) {
      if (
        ev.type === 'VOTE_CAST' &&
        ev.round === round &&
        String(ev.meta.targetPlayerId) === framedActorId
      ) {
        voters.push(playerName(ev.actorId));
      }
    }
    return voters;
  };

  const items = useMemo(() => {
    return timeline.groundTruthLog.filter((ev) => {
      if (filter === 'FORGERIES') return ev.type === 'CLUE_FORGED';
      if (filter === 'SABOTAGES') return ev.type === 'SABOTAGE';
      if (filter === 'VOTES') return ev.type === 'VOTE_CAST' || ev.type === 'CONTAINED';
      return true;
    });
  }, [timeline.groundTruthLog, filter]);

  const handleShareRecap = async () => {
    const topAward = timeline.awards[0]
      ? `${timeline.awards[0].title} (${playerName(timeline.awards[0].playerId)})`
      : 'None';
    const biggestLie = timeline.forgeriesExposed[0]
      ? `${playerName(timeline.forgeriesExposed[0].forgedBy)} forged ${playerName(
          timeline.forgeriesExposed[0].actualValue
        )} → ${playerName(timeline.forgeriesExposed[0].fakeValue)}`
      : 'Zero clues altered';

    const recapText = [
      `🕵️ DECEPTION: The Last Facility — Case Recap`,
      `🏆 Winner: ${timeline.winningTeam} (${timeline.winReason.replace(/_/g, ' ')})`,
      `🎭 Top Award: ${topAward}`,
      `🚨 Biggest Lie: ${biggestLie}`,
      `📊 Rounds: ${snapshot.round}/${snapshot.maxRounds} · Forgeries: ${timeline.forgeriesExposed.length}`,
    ].join('\n');

    try {
      if (
        Platform.OS === 'web' &&
        typeof navigator !== 'undefined' &&
        navigator.clipboard?.writeText
      ) {
        await navigator.clipboard.writeText(recapText);
        setShareStatus('Copied recap to clipboard!');
      } else {
        await Share.share({ message: recapText });
        setShareStatus('Recap shared!');
      }
      setTimeout(() => setShareStatus(null), 3000);
    } catch {
      setShareStatus('Share cancelled');
      setTimeout(() => setShareStatus(null), 2500);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Ground Truth vs. Lies Timeline</Text>
        <Pressable style={styles.shareBtn} onPress={handleShareRecap}>
          <Text style={styles.shareBtnText}>↗ Share Recap</Text>
        </Pressable>
      </View>

      {shareStatus && <Text style={styles.shareStatus}>✓ {shareStatus}</Text>}

      {/* Filter Chips */}
      <View style={styles.filterRow}>
        {(['ALL', 'FORGERIES', 'SABOTAGES', 'VOTES'] as const).map((f) => {
          const active = filter === f;
          return (
            <Pressable
              key={f}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setFilter(f)}
            >
              <Text style={[styles.filterText, active && { color: COLORS.cyan }]}>
                {f}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Chronological Event List */}
      <View style={styles.list}>
        {items.length === 0 ? (
          <Text style={styles.empty}>No events match this filter.</Text>
        ) : (
          items.map((ev) => {
            const isForgery = ev.type === 'CLUE_FORGED';
            const isSabotage = ev.type === 'SABOTAGE';
            const isContained = ev.type === 'CONTAINED';
            const clueId = typeof ev.meta.clueId === 'string' ? ev.meta.clueId : '';
            const forgery = isForgery ? forgeryByClueId.get(clueId) : undefined;
            const swayedVoters = isForgery
              ? getVotersForFramed(ev.round, String(ev.meta.fakeValue ?? ''))
              : [];
            const expanded = expandedId === ev.eventId;

            const accent = isForgery
              ? COLORS.crimson
              : isSabotage
              ? COLORS.amber
              : isContained
              ? COLORS.violet
              : COLORS.cyan;

            let summary = `${playerName(ev.actorId)} — ${ev.type.replace(/_/g, ' ')}`;
            if (ev.type === 'TRANSIT') {
              summary = `${playerName(ev.actorId)} moved → ${ev.roomId ?? 'HUB'} (${ev.doorId ?? ''})`;
            } else if (ev.type === 'TASK_COMPLETE') {
              summary = `${playerName(ev.actorId)} ${
                ev.meta.faked ? 'faked' : 'completed'
              } ${String(ev.meta.missionId ?? 'task').replace(/_/g, ' ')}`;
            } else if (ev.type === 'SABOTAGE') {
              summary = `${playerName(ev.actorId)} triggered ${String(
                ev.meta.kind ?? 'SABOTAGE'
              ).replace(/_/g, ' ')} in ${ev.roomId ?? 'HUB'}`;
            } else if (ev.type === 'CLUE_FORGED') {
              summary = `LIE: ${playerName(ev.actorId)} altered ${String(
                ev.meta.field ?? 'field'
              )}: ${playerName(String(ev.meta.originalValue ?? '?'))} → ${playerName(
                String(ev.meta.fakeValue ?? '?')
              )}`;
            } else if (ev.type === 'VOTE_CAST') {
              summary = `${playerName(ev.actorId)} voted → ${playerName(
                String(ev.meta.targetPlayerId ?? 'SKIP')
              )}`;
            } else if (ev.type === 'CONTAINED') {
              summary = `${playerName(ev.actorId)} placed in Containment`;
            }

            return (
              <Pressable
                key={ev.eventId}
                style={[
                  styles.row,
                  { borderLeftColor: accent },
                  isForgery && styles.forgeryRow,
                ]}
                onPress={() => setExpandedId(expanded ? null : ev.eventId)}
              >
                <View style={styles.rowTop}>
                  <Text style={[styles.timeTag, { color: accent }]}>
                    R{ev.round} · {formatEventTime(ev.timestampMs, baseMs)}
                  </Text>
                  <Text style={styles.typeTag}>{ev.type}</Text>
                </View>
                <Text style={styles.summaryText}>{summary}</Text>

                {isForgery && (
                  <Text style={styles.swayedText}>
                    {swayedVoters.length > 0
                      ? `⚠ Votes swayed onto framed target: ${swayedVoters.join(', ')}`
                      : 'No crew votes landed on the framed target this round.'}
                  </Text>
                )}

                {expanded && (
                  <View style={styles.detailBox}>
                    <Text style={styles.detailLine}>
                      Room: {ev.roomId ?? '—'} · Door: {ev.doorId ?? '—'}
                    </Text>
                    {forgery && (
                      <Text style={styles.detailLine}>
                        Audit: {playerName(forgery.forgedBy)} changed{' '}
                        {playerName(forgery.actualValue)} → {playerName(forgery.fakeValue)}
                      </Text>
                    )}
                  </View>
                )}
              </Pressable>
            );
          })
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: { color: COLORS.text, fontWeight: '800', fontSize: 13, flex: 1 },
  shareBtn: {
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  shareBtnText: { color: COLORS.cyan, fontSize: 11, fontWeight: '800' },
  shareStatus: { color: COLORS.emerald, fontSize: 11, fontWeight: '700' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: 'rgba(11,18,32,0.85)',
  },
  filterChipActive: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  filterText: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800' },
  list: { gap: 6 },
  empty: { color: COLORS.textDim, fontSize: 12, paddingVertical: 6 },
  row: {
    backgroundColor: 'rgba(11,18,32,0.88)',
    borderLeftWidth: 3,
    borderRadius: 8,
    padding: 8,
    gap: 3,
  },
  forgeryRow: { backgroundColor: COLORS.crimsonBg },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between' },
  timeTag: { fontSize: 10, fontWeight: '800' },
  typeTag: { color: COLORS.textDim, fontSize: 9, fontWeight: '700' },
  summaryText: { color: COLORS.text, fontSize: 12, lineHeight: 16 },
  swayedText: { color: COLORS.amber, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  detailBox: {
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.16)',
    gap: 2,
  },
  detailLine: { color: COLORS.textMuted, fontSize: 10.5 },
});
