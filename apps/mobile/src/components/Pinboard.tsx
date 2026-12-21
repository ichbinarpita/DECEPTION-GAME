import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Line } from 'react-native-svg';
import {
  DIALOGUE_MOODS,
  EMOTE_KINDS,
  getMapTopology,
  type ClientMatchSnapshot,
  type ClueCard,
  type ClueLink,
  type ClueReaction,
  type DialogueMood,
  type EmoteKind,
} from '@deception/shared';
import { CharacterStage3D } from '../arena3d/CharacterStage3D';
import type { DialogueStageState } from '../arena3d/CharacterStageScene3D';
import type { ChatItem, TypingItem } from '../store/matchStore';
import { COLORS, FONTS, clueBadgeStyle } from '../theme';
import { startVoiceRecording, stopVoiceRecording } from '../utils/voiceChat';
import { IconLink, IconMic, IconMicOff, IconSpeaker, IconSpeakerOff, IconTerminal } from './GameIcons';
import { ReportModal } from './ReportModal';

interface PinboardProps {
  snapshot: ClientMatchSnapshot;
  chatMessages: ChatItem[];
  whisperMessages: ChatItem[];
  typingPlayers?: TypingItem[];
  clueLinks?: ClueLink[];
  analystAudited: boolean;
  readyToVoteSent?: boolean;
  colorblindMode?: boolean;
  onShareClue: (clueId: string, redactField?: 'actor' | 'room' | 'timeWindow') => void;
  onForgeClue: (clueId: string, field: 'actor' | 'room', fakeValue: string) => void;
  onReactToClue: (clueId: string, reaction: ClueReaction) => void;
  onLinkClues?: (
    clueAId: string,
    clueBId: string,
    label: 'CONTRADICTS' | 'CORROBORATES'
  ) => void;
  onAnalystAudit: (clueId: string) => void;
  onSendChat: (text: string, mood?: DialogueMood, targetPlayerId?: string) => void;
  onSendWhisper: (targetPlayerId: string, text: string) => void;
  onSendEmote?: (emote: EmoteKind) => void;
  onTyping?: (activity: string, isActive: boolean) => void;
  speakingPlayerIds?: string[];
  voiceDeafened?: boolean;
  onToggleDeafen?: () => void;
  onVoiceState?: (speaking: boolean, micEnabled: boolean) => void;
  onVoiceClip?: (clip: { audioBase64: string; mimeType: string; durationMs: number }) => void;
  onReadyToVote: () => void;
  onBlockUser: (userId: string) => void;
  onReportPlayer: (
    reportedUserId: string,
    category: 'HARASSMENT' | 'CHEATING' | 'SPAM' | 'GRIEFING' | 'OTHER',
    chatExcerpt?: string
  ) => void;
}

export function Pinboard({
  snapshot,
  chatMessages,
  whisperMessages,
  typingPlayers = [],
  clueLinks = [],
  analystAudited,
  readyToVoteSent = false,
  colorblindMode = false,
  onShareClue,
  onForgeClue,
  onReactToClue,
  onLinkClues,
  onAnalystAudit,
  onSendChat,
  onSendWhisper,
  onSendEmote,
  onTyping,
  speakingPlayerIds = [],
  voiceDeafened = false,
  onToggleDeafen,
  onVoiceState,
  onVoiceClip,
  onReadyToVote,
  onBlockUser,
  onReportPlayer,
}: PinboardProps) {
  const [reportTarget, setReportTarget] = useState<{
    userId: string;
    name: string;
    excerpt?: string;
  } | null>(null);
  const [drawerTab, setDrawerTab] = useState<'CASE' | 'CHAT' | 'WHISPER'>('CASE');
  const [chatText, setChatText] = useState('');
  const [whisperTarget, setWhisperTarget] = useState<string | null>(
    snapshot.myState.whisperTargetsAvailable[0] ?? null
  );
  const [whisperText, setWhisperText] = useState('');

  // Pocket clue Share / Redact / Forge modal
  const [selectedClue, setSelectedClue] = useState<ClueCard | null>(null);
  const [forgeField, setForgeField] = useState<'actor' | 'room'>('actor');
  const [forgeValue, setForgeValue] = useState('');

  // Sprint 10B: Visual Red String Pinboard Linker + 2-Tap Quick-Chat tray
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [linkModeLabel, setLinkModeLabel] = useState<'CONTRADICTS' | 'CORROBORATES'>('CONTRADICTS');
  const [showQuickChat, setShowQuickChat] = useState(false);
  const [quickTargetPlayer, setQuickTargetPlayer] = useState<string>(
    snapshot.publicPlayers.find((p) => p.playerId !== snapshot.myState.playerId)?.displayName ?? 'Player'
  );
  const [quickTargetRoom, setQuickTargetRoom] = useState<string>('POWER');

  // Cinematic Episode-Style 3D Stage & Mood Selector + Push-to-Talk Voice
  const [boardView, setBoardView] = useState<'STAGE' | 'PINBOARD' | 'SPLIT'>('SPLIT');
  const [selectedMood, setSelectedMood] = useState<DialogueMood>('CALM');
  const [msgIdxOffset, setMsgIdxOffset] = useState(0);
  const [typedLen, setTypedLen] = useState(0);
  const [pttActive, setPttActive] = useState(false);
  const pttHeldRef = useRef(false);

  const activeMsg = useMemo<ChatItem | null>(() => {
    if (chatMessages.length === 0) return null;
    const idx = Math.max(0, chatMessages.length - 1 - msgIdxOffset);
    return chatMessages[idx] ?? null;
  }, [chatMessages, msgIdxOffset]);

  useEffect(() => {
    setMsgIdxOffset(0);
  }, [chatMessages.length]);

  useEffect(() => {
    setTypedLen(0);
    if (!activeMsg) return;
    const targetLen = activeMsg.text.length;
    const id = setInterval(() => {
      setTypedLen((prev) => {
        if (prev >= targetLen) {
          clearInterval(id);
          return targetLen;
        }
        return prev + 2;
      });
    }, 24);
    return () => clearInterval(id);
  }, [activeMsg?.id, activeMsg?.text]);

  const dialogueStage = useMemo<DialogueStageState>(() => {
    const activeVoiceSpeakerId = speakingPlayerIds[speakingPlayerIds.length - 1];
    const speakerId =
      activeVoiceSpeakerId ?? activeMsg?.senderId ?? snapshot.myState.playerId;
    const spPub =
      snapshot.publicPlayers.find((p) => p.playerId === speakerId) ??
      snapshot.publicPlayers[0];
    const tgtId = activeMsg?.targetPlayerId;
    const tgtPub = tgtId
      ? snapshot.publicPlayers.find((p) => p.playerId === tgtId)
      : undefined;
    const isSpeaking =
      Boolean(activeVoiceSpeakerId) ||
      Boolean(activeMsg && typedLen < activeMsg.text.length);
    return {
      speaker: spPub
        ? {
            id: spPub.playerId,
            displayName: spPub.displayName,
            color: spPub.avatarColor ?? COLORS.emerald,
            headgear: spPub.headgear,
            visorTint: spPub.visorTint,
          }
        : null,
      target: tgtPub
        ? {
            id: tgtPub.playerId,
            displayName: tgtPub.displayName,
            color: tgtPub.avatarColor ?? COLORS.amber,
            headgear: tgtPub.headgear,
            visorTint: tgtPub.visorTint,
          }
        : null,
      mood: activeVoiceSpeakerId ? 'CALM' : activeMsg?.mood ?? selectedMood,
      speaking: isSpeaking,
    };
  }, [activeMsg, selectedMood, snapshot.publicPlayers, snapshot.myState.playerId, speakingPlayerIds, typedLen]);

  const handlePttIn = async () => {
    if (snapshot.myState.isContained) return;
    pttHeldRef.current = true;
    const ok = await startVoiceRecording();
    if (!pttHeldRef.current) {
      // Released before permission/recording started — stop immediately
      if (ok) {
        await stopVoiceRecording();
      }
      setPttActive(false);
      onVoiceState?.(false, false);
      return;
    }
    if (ok) {
      setPttActive(true);
      onVoiceState?.(true, true);
    }
  };

  const handlePttOut = async () => {
    pttHeldRef.current = false;
    if (!pttActive) return;
    setPttActive(false);
    onVoiceState?.(false, false);
    const clip = await stopVoiceRecording();
    if (clip) {
      onVoiceClip?.(clip);
    }
  };

  const playerName = (pid?: string) => {
    if (!pid) return 'Unknown';
    if (pid === 'CONTAINMENT_PING') return 'Containment Ping';
    if (pid === 'REDACTED') return '[REDACTED]';
    return snapshot.publicPlayers.find((p) => p.playerId === pid)?.displayName ?? pid;
  };

  const canAudit =
    snapshot.myState.role === 'ANALYST' &&
    !snapshot.myState.isContained &&
    !analystAudited;

  const canForge =
    snapshot.myState.team === 'SABOTEUR' &&
    !snapshot.myState.isContained &&
    snapshot.myState.forgeCharges > 0;

  const pinnedIds = new Set(snapshot.pinnedClues.map((c) => c.clueId));

  return (
    <View style={styles.container}>
      {/* Segmented View Toggle: STAGE / SPLIT / PINBOARD */}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {(['STAGE', 'SPLIT', 'PINBOARD'] as const).map((v) => {
          const active = boardView === v;
          return (
            <Pressable
              key={v}
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: active ? COLORS.amber : COLORS.glassBorder,
                backgroundColor: active ? COLORS.amberBg : COLORS.glass,
                borderRadius: 2,
                paddingVertical: 5,
                alignItems: 'center',
              }}
              onPress={() => setBoardView(v)}
            >
              <Text
                style={{
                  color: active ? COLORS.amber : COLORS.textMuted,
                  fontSize: 10,
                  fontFamily: FONTS.mono,
                  fontWeight: '700',
                  letterSpacing: 1,
                }}
              >
                {v}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Episode-Style Interactive 3D Dialogue Stage */}
      {(boardView === 'STAGE' || boardView === 'SPLIT') && (
        <Pressable
          style={{
            borderWidth: 1,
            borderColor: speakingPlayerIds.length > 0 ? COLORS.emerald : COLORS.glassBorder,
            borderRadius: 3,
            overflow: 'hidden',
            backgroundColor: COLORS.bg,
          }}
          onPress={() => {
            if (chatMessages.length > 1) {
              setMsgIdxOffset((o) => (o + 1) % Math.min(chatMessages.length, 6));
            }
          }}
        >
          <CharacterStage3D
            mode="DIALOGUE"
            height={boardView === 'STAGE' ? 235 : 138}
            dialogue={dialogueStage}
          />
          <View
            style={{
              backgroundColor: COLORS.glassStrong,
              borderTopWidth: 1,
              borderTopColor: COLORS.glassBorder,
              paddingHorizontal: 10,
              paddingVertical: 7,
              gap: 2,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: COLORS.amber, fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' }}>
                {activeMsg ? playerName(activeMsg.senderId).toUpperCase() : 'BRIEFING ROOM'}
                {activeMsg?.mood ? ` // ${activeMsg.mood}` : ''}
              </Text>
              {speakingPlayerIds.length > 0 && (
                <Text style={{ color: COLORS.emerald, fontSize: 9.5, fontFamily: FONTS.mono, fontWeight: '700' }}>
                  ● LIVE AUDIO
                </Text>
              )}
            </View>
            <Text numberOfLines={2} style={{ color: COLORS.text, fontSize: 12, lineHeight: 16 }}>
              {activeMsg
                ? activeMsg.text.slice(0, Math.max(typedLen, 1))
                : 'Select a mood below and transmit evidence or press-and-hold the mic.'}
            </Text>
          </View>
        </Pressable>
      )}

      {/* TOP HALF: Shared Evidence Pinboard */}
      {(boardView === 'PINBOARD' || boardView === 'SPLIT') && (
      <View style={styles.pinboardPane}>
        <View style={styles.paneHeader}>
          <Text style={styles.paneTitle}>
            EVIDENCE PINBOARD ({snapshot.pinnedClues.length})
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {snapshot.myState.forgeCharges > 0 && (
              <Text style={styles.forgeBadge}>
                Forge: {snapshot.myState.forgeCharges}
              </Text>
            )}
            {!snapshot.myState.isContained && (
              <Pressable
                disabled={readyToVoteSent}
                style={[
                  {
                    backgroundColor: readyToVoteSent ? COLORS.emeraldBg : COLORS.amberBg,
                    borderWidth: 1,
                    borderColor: readyToVoteSent ? COLORS.emerald : COLORS.amber,
                    borderRadius: 7,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                  },
                ]}
                onPress={onReadyToVote}
              >
                <Text
                  style={{
                    color: readyToVoteSent ? COLORS.emerald : COLORS.amber,
                    fontSize: 10,
                    fontWeight: '800',
                  }}
                >
                  {readyToVoteSent ? '✓ Ready' : 'Ready to Vote'}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.clueList}>
          {/* Sprint 10B: Visual SVG "Red String" Detective Links */}
          {clueLinks.length > 0 && (
            <View
              style={{
                backgroundColor: 'rgba(15,23,42,0.88)',
                borderWidth: 1,
                borderColor: 'rgba(244,63,94,0.45)',
                borderRadius: 10,
                padding: 8,
                gap: 4,
              }}
            >
              <Text style={{ color: COLORS.crimson, fontSize: 9.5, fontWeight: '900', letterSpacing: 1 }}>
                RED STRING LINKS ({clueLinks.length})
              </Text>
              {clueLinks.map((lnk) => {
                const isRed = lnk.label === 'CONTRADICTS';
                const strokeColor = isRed ? COLORS.crimson : COLORS.emerald;
                const cA = snapshot.pinnedClues.find((c) => c.clueId === lnk.clueAId);
                const cB = snapshot.pinnedClues.find((c) => c.clueId === lnk.clueBId);
                return (
                  <View key={lnk.linkId} style={{ gap: 2 }}>
                    <Svg height={12} width="100%" viewBox="0 0 260 12">
                      <Line
                        x1="8"
                        y1="6"
                        x2="252"
                        y2="6"
                        stroke={strokeColor}
                        strokeWidth={2.2}
                        strokeDasharray={isRed ? '6,4' : undefined}
                      />
                    </Svg>
                    <Text style={{ color: strokeColor, fontSize: 9.5, fontWeight: '800' }}>
                      {isRed ? '✕ CONTRADICTS' : '✓ CORROBORATES'} ·{' '}
                      {cA ? playerName(cA.provenance.sharedBy) : 'Clue A'} ↔{' '}
                      {cB ? playerName(cB.provenance.sharedBy) : 'Clue B'} (by{' '}
                      {playerName(lnk.createdBy)})
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
          {linkSourceId && (
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: COLORS.crimsonBg,
                borderWidth: 1,
                borderColor: COLORS.crimson,
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 4,
              }}
            >
              <Text style={{ color: COLORS.crimson, fontSize: 10, fontWeight: '800' }}>
                Tap a 2nd card to link ({linkModeLabel})
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  onPress={() =>
                    setLinkModeLabel((m) => (m === 'CONTRADICTS' ? 'CORROBORATES' : 'CONTRADICTS'))
                  }
                >
                  <Text style={{ color: COLORS.amber, fontSize: 10, fontWeight: '900' }}>
                    {linkModeLabel === 'CONTRADICTS' ? 'RED' : 'GREEN'}
                  </Text>
                </Pressable>
                <Pressable onPress={() => setLinkSourceId(null)}>
                  <Text style={{ color: COLORS.textMuted, fontSize: 10, fontWeight: '800' }}>
                    ✕
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
          {snapshot.pinnedClues.length === 0 ? (
            <Text style={styles.emptyText}>
              No clues pinned yet. Open Case File below to share intelligence.
            </Text>
          ) : (
            snapshot.pinnedClues.map((clue) => {
              const badge = clueBadgeStyle(clue.visibleType, colorblindMode);
              return (
                <View key={clue.clueId} style={styles.clueCard}>
                  <View style={styles.clueTopRow}>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.color }]}>
                        {badge.label}
                      </Text>
                    </View>
                    <Text style={styles.clueMeta}>
                      R{clue.round} · by {playerName(clue.provenance.sharedBy)}
                    </Text>
                  </View>

                  <Text style={styles.clueHeadline}>{clue.headline}</Text>

                  <View style={styles.tagsRow}>
                    {clue.provenance.isRedactedByPlayer && (
                      <Text style={styles.redactedTag}>[REDACTED]</Text>
                    )}
                    {clue.provenance.auditedStatus === 'CONFIRMED_TRUE' && (
                      <Text style={styles.auditTrueTag}>✓ AUDITED: TRUE</Text>
                    )}
                    {clue.provenance.auditedStatus === 'EXPOSED_FORGERY' && (
                      <Text style={styles.auditFakeTag}>⚠ AUDITED: FORGERY</Text>
                    )}
                  </View>

                  <View style={styles.reactRow}>
                    {(['VOUCH', 'DOUBT', 'CONTRADICTS'] as const).map((rx) => {
                      const count = clue.reactions[rx].length;
                      const mine = clue.reactions[rx].includes(snapshot.myState.playerId);
                      return (
                        <Pressable
                          key={rx}
                          disabled={snapshot.myState.isContained}
                          style={[
                            styles.reactBtn,
                            mine && styles.reactBtnActive,
                          ]}
                          onPress={() => onReactToClue(clue.clueId, rx)}
                        >
                          <Text style={[styles.reactText, mine && { color: COLORS.cyan }]}>
                            {rx === 'CONTRADICTS' ? 'CONFLICT' : rx} {count > 0 ? `(${count})` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {canAudit && !clue.provenance.auditedStatus && (
                      <Pressable
                        style={styles.auditBtn}
                        onPress={() => onAnalystAudit(clue.clueId)}
                      >
                        <Text style={styles.auditBtnText}>AUDIT</Text>
                      </Pressable>
                    )}
                    {onLinkClues && !snapshot.myState.isContained && snapshot.pinnedClues.length >= 2 && (
                      <Pressable
                        style={[
                          styles.reactBtn,
                          linkSourceId === clue.clueId && { borderColor: COLORS.crimson, backgroundColor: COLORS.crimsonBg },
                        ]}
                        onPress={() => {
                          if (!linkSourceId) {
                            setLinkSourceId(clue.clueId);
                          } else if (linkSourceId === clue.clueId) {
                            setLinkSourceId(null);
                          } else {
                            onLinkClues(linkSourceId, clue.clueId, linkModeLabel);
                            setLinkSourceId(null);
                          }
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                          <IconLink size={10} color={linkSourceId === clue.clueId ? COLORS.crimson : COLORS.textMuted} />
                          <Text
                            style={[
                              styles.reactText,
                              linkSourceId === clue.clueId && { color: COLORS.crimson },
                            ]}
                          >
                            {linkSourceId && linkSourceId !== clue.clueId ? 'PAIR' : 'LINK'}
                          </Text>
                        </View>
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
      )}

      {/* BOTTOM HALF: Tabbed Drawer (Case File / Chat / Whisper) */}
      <View style={styles.drawerPane}>
        {/* Quick 1-Tap Emote Pills & Live Typing/Activity Strip */}
        {onSendEmote && (
          <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
            {EMOTE_KINDS.map((em) => (
              <Pressable
                key={em}
                disabled={snapshot.myState.isContained}
                style={{
                  borderWidth: 1,
                  borderColor: 'rgba(167,139,250,0.45)',
                  backgroundColor: COLORS.violetBg,
                  borderRadius: 99,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                }}
                onPress={() => onSendEmote(em)}
              >
                <Text style={{ color: COLORS.violet, fontSize: 9.5, fontWeight: '800' }}>
                  {em === 'SUS'
                    ? '👀 SUS'
                    : em === 'ALIBI'
                    ? '🛡 ALIBI'
                    : em === 'LIAR'
                    ? '🚨 LIAR'
                    : em === 'THINK'
                    ? '🤔 THINK'
                    : '✨ NICE'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {typingPlayers.length > 0 && (
          <Text style={{ color: COLORS.amber, fontSize: 10.5, fontStyle: 'italic' }}>
            {typingPlayers.map((t) => `${t.displayName} ${t.activity}`).join(' · ')}
          </Text>
        )}

        <View style={styles.tabRow}>
          {(['CASE', 'CHAT', 'WHISPER'] as const).map((t) => (
            <Pressable
              key={t}
              style={[styles.tabBtn, drawerTab === t && styles.tabBtnActive]}
              onPress={() => setDrawerTab(t)}
            >
              <Text style={[styles.tabText, drawerTab === t && { color: COLORS.cyan }]}>
                {t === 'CASE'
                  ? `CASE FILE (${snapshot.myState.privateClues.length})`
                  : t === 'CHAT'
                  ? `CHAT (${chatMessages.length})`
                  : `WHISPER (${snapshot.myState.whisperTargetsAvailable.length})`}
              </Text>
            </Pressable>
          ))}
        </View>

        {drawerTab === 'CASE' && (
          <ScrollView contentContainerStyle={styles.clueList}>
            {snapshot.myState.privateClues.length === 0 ? (
              <Text style={styles.emptyText}>No pocket clues yet.</Text>
            ) : (
              snapshot.myState.privateClues.map((clue) => {
                const badge = clueBadgeStyle(clue.visibleType, colorblindMode);
                const alreadyPinned = pinnedIds.has(clue.clueId);
                return (
                  <Pressable
                    key={clue.clueId}
                    disabled={snapshot.myState.isContained}
                    style={[styles.clueCard, alreadyPinned && styles.pinnedOutline]}
                    onPress={() => {
                      setSelectedClue(clue);
                      setForgeField('actor');
                      setForgeValue(
                        snapshot.publicPlayers.find(
                          (p) => p.playerId !== snapshot.myState.playerId
                        )?.playerId ?? ''
                      );
                    }}
                  >
                    <View style={styles.clueTopRow}>
                      <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.badgeText, { color: badge.color }]}>
                          {badge.label}
                        </Text>
                      </View>
                      <Text style={styles.clueMeta}>
                        {alreadyPinned ? 'PINNED' : 'TAP TO SHARE / REDACT / FORGE'}
                      </Text>
                    </View>
                    <Text style={styles.clueHeadline}>{clue.headline}</Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        )}

        {drawerTab === 'CHAT' && (
          <View style={styles.chatWrap}>
            <ScrollView style={styles.chatScroll} contentContainerStyle={{ gap: 6 }}>
              {chatMessages.map((m) => (
                <View key={m.id} style={styles.chatBubble}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.chatSender}>{playerName(m.senderId)}</Text>
                    {m.senderId !== snapshot.myState.playerId && (
                      <Pressable
                        onPress={() =>
                          setReportTarget({
                            userId: m.senderId,
                            name: playerName(m.senderId),
                            excerpt: m.text,
                          })
                        }
                      >
                        <Text style={{ color: COLORS.textDim, fontSize: 10 }}>⋯ Report</Text>
                      </Pressable>
                    )}
                  </View>
                  <Text style={styles.chatBody}>{m.text}</Text>
                </View>
              ))}
            </ScrollView>
            {/* Sprint 10B: Collapsible 2-Tap Quick-Chat Sentence Builder */}
            {showQuickChat && !snapshot.myState.isContained && (
              <View
                style={{
                  backgroundColor: 'rgba(15,23,42,0.94)',
                  borderWidth: 1,
                  borderColor: COLORS.cyan,
                  borderRadius: 10,
                  padding: 8,
                  gap: 6,
                }}
              >
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                  {snapshot.publicPlayers
                    .filter((p) => p.playerId !== snapshot.myState.playerId)
                    .map((p) => (
                      <Pressable
                        key={p.playerId}
                        style={[
                          styles.targetChip,
                          quickTargetPlayer === p.displayName && styles.targetChipActive,
                        ]}
                        onPress={() => setQuickTargetPlayer(p.displayName)}
                      >
                        <Text style={styles.targetChipText}>{p.displayName}</Text>
                      </Pressable>
                    ))}
                </ScrollView>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                  {getMapTopology(snapshot.mapId).nodes.map((rm) => (
                    <Pressable
                      key={rm}
                      style={[
                        styles.targetChip,
                        quickTargetRoom === rm && styles.targetChipActive,
                      ]}
                      onPress={() => setQuickTargetRoom(rm)}
                    >
                      <Text style={styles.targetChipText}>{rm}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  {[
                    `I saw ${quickTargetPlayer} in ${quickTargetRoom}`,
                    `I vouch for ${quickTargetPlayer}`,
                    `${quickTargetPlayer} was near ${quickTargetRoom} sabotage`,
                    `Check ${quickTargetPlayer}'s card — it's forged!`,
                    `Let's skip this round.`,
                  ].map((tmpl) => (
                    <Pressable
                      key={tmpl}
                      style={{
                        borderWidth: 1,
                        borderColor: 'rgba(34,211,238,0.4)',
                        backgroundColor: COLORS.cyanBg,
                        borderRadius: 7,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                      }}
                      onPress={() => {
                        onSendChat(tmpl);
                        setShowQuickChat(false);
                      }}
                    >
                      <Text style={{ color: COLORS.cyan, fontSize: 10, fontWeight: '700' }}>
                        {tmpl}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            {/* 1-Tap Mood Selector Strip for Episode 3D Dialogue Stage */}
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {DIALOGUE_MOODS.map((m) => {
                const active = selectedMood === m;
                return (
                  <Pressable
                    key={m}
                    style={{
                      flex: 1,
                      borderWidth: 1,
                      borderColor: active ? COLORS.crimson : COLORS.glassBorder,
                      backgroundColor: active ? COLORS.crimsonBg : COLORS.glass,
                      borderRadius: 2,
                      paddingVertical: 3,
                      alignItems: 'center',
                    }}
                    onPress={() => setSelectedMood(m)}
                  >
                    <Text
                      style={{
                        color: active ? COLORS.crimson : COLORS.textMuted,
                        fontSize: 8.5,
                        fontFamily: FONTS.mono,
                        fontWeight: '700',
                      }}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.inputRow}>
              <Pressable
                style={{
                  borderWidth: 1,
                  borderColor: showQuickChat ? COLORS.amber : COLORS.glassBorder,
                  backgroundColor: showQuickChat ? COLORS.amberBg : COLORS.glass,
                  borderRadius: 2,
                  paddingHorizontal: 7,
                  justifyContent: 'center',
                }}
                onPress={() => setShowQuickChat((v) => !v)}
              >
                <IconTerminal size={14} color={COLORS.amber} />
              </Pressable>
              <Pressable
                disabled={snapshot.myState.isContained}
                style={{
                  borderWidth: 1,
                  borderColor: pttActive ? COLORS.crimson : COLORS.emerald,
                  backgroundColor: pttActive ? COLORS.crimsonBg : COLORS.emeraldBg,
                  borderRadius: 2,
                  paddingHorizontal: 8,
                  justifyContent: 'center',
                }}
                onPressIn={() => void handlePttIn()}
                onPressOut={() => void handlePttOut()}
              >
                {pttActive ? (
                  <IconMic size={14} color={COLORS.crimson} />
                ) : (
                  <IconMicOff size={14} color={COLORS.emerald} />
                )}
              </Pressable>
              {onToggleDeafen && (
                <Pressable
                  style={{
                    borderWidth: 1,
                    borderColor: voiceDeafened ? COLORS.crimson : COLORS.glassBorder,
                    backgroundColor: COLORS.glass,
                    borderRadius: 2,
                    paddingHorizontal: 7,
                    justifyContent: 'center',
                  }}
                  onPress={onToggleDeafen}
                >
                  {voiceDeafened ? (
                    <IconSpeakerOff size={14} color={COLORS.crimson} />
                  ) : (
                    <IconSpeaker size={14} color={COLORS.textMuted} />
                  )}
                </Pressable>
              )}
              <TextInput
                style={styles.input}
                placeholder="Transmit message..."
                placeholderTextColor={COLORS.textDim}
                value={chatText}
                editable={!snapshot.myState.isContained}
                onChangeText={(txt) => {
                  setChatText(txt);
                  onTyping?.('is typing...', txt.trim().length > 0);
                }}
                onSubmitEditing={() => {
                  onSendChat(chatText, selectedMood);
                  onTyping?.('is typing...', false);
                  setChatText('');
                }}
              />
              <Pressable
                style={styles.sendBtn}
                disabled={snapshot.myState.isContained}
                onPress={() => {
                  onSendChat(chatText, selectedMood);
                  onTyping?.('is typing...', false);
                  setChatText('');
                }}
              >
                <Text style={styles.sendBtnText}>SEND</Text>
              </Pressable>
            </View>
          </View>
        )}

        {drawerTab === 'WHISPER' && (
          <View style={styles.chatWrap}>
            <View style={styles.whisperTargets}>
              {snapshot.myState.whisperTargetsAvailable.length === 0 ? (
                <Text style={styles.emptyText}>
                  Share a room for 4s during Mission to unlock a Proximity Whisper.
                </Text>
              ) : (
                snapshot.myState.whisperTargetsAvailable.map((uid) => (
                  <Pressable
                    key={uid}
                    style={[
                      styles.targetChip,
                      whisperTarget === uid && styles.targetChipActive,
                    ]}
                    onPress={() => setWhisperTarget(uid)}
                  >
                    <Text style={styles.targetChipText}>{playerName(uid)}</Text>
                  </Pressable>
                ))
              )}
            </View>
            <ScrollView style={styles.chatScroll} contentContainerStyle={{ gap: 6 }}>
              {whisperMessages.map((m) => (
                <View key={m.id} style={[styles.chatBubble, styles.whisperBubble]}>
                  <Text style={[styles.chatSender, { color: COLORS.amber }]}>
                    {playerName(m.senderId)} (Whisper)
                  </Text>
                  <Text style={styles.chatBody}>{m.text}</Text>
                </View>
              ))}
            </ScrollView>
            {/* Sprint 10B: Collapsible 2-Tap Quick-Chat Sentence Builder */}
            {showQuickChat && !snapshot.myState.isContained && (
              <View
                style={{
                  backgroundColor: 'rgba(15,23,42,0.94)',
                  borderWidth: 1,
                  borderColor: COLORS.cyan,
                  borderRadius: 10,
                  padding: 8,
                  gap: 6,
                }}
              >
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                  {snapshot.publicPlayers
                    .filter((p) => p.playerId !== snapshot.myState.playerId)
                    .map((p) => (
                      <Pressable
                        key={p.playerId}
                        style={[
                          styles.targetChip,
                          quickTargetPlayer === p.displayName && styles.targetChipActive,
                        ]}
                        onPress={() => setQuickTargetPlayer(p.displayName)}
                      >
                        <Text style={styles.targetChipText}>{p.displayName}</Text>
                      </Pressable>
                    ))}
                </ScrollView>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                  {getMapTopology(snapshot.mapId).nodes.map((rm) => (
                    <Pressable
                      key={rm}
                      style={[
                        styles.targetChip,
                        quickTargetRoom === rm && styles.targetChipActive,
                      ]}
                      onPress={() => setQuickTargetRoom(rm)}
                    >
                      <Text style={styles.targetChipText}>{rm}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  {[
                    `I saw ${quickTargetPlayer} in ${quickTargetRoom}`,
                    `I vouch for ${quickTargetPlayer}`,
                    `${quickTargetPlayer} was near ${quickTargetRoom} sabotage`,
                    `Check ${quickTargetPlayer}'s card — it's forged!`,
                    `Let's skip this round.`,
                  ].map((tmpl) => (
                    <Pressable
                      key={tmpl}
                      style={{
                        borderWidth: 1,
                        borderColor: 'rgba(34,211,238,0.4)',
                        backgroundColor: COLORS.cyanBg,
                        borderRadius: 7,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                      }}
                      onPress={() => {
                        if (whisperTarget) {
                          onSendWhisper(whisperTarget, tmpl);
                        }
                        setShowQuickChat(false);
                      }}
                    >
                      <Text style={{ color: COLORS.cyan, fontSize: 10, fontWeight: '700' }}>
                        {tmpl}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            <View style={styles.inputRow}>
              <Pressable
                style={{
                  borderWidth: 1,
                  borderColor: showQuickChat ? COLORS.cyan : COLORS.glassBorder,
                  backgroundColor: showQuickChat ? COLORS.cyanBg : 'rgba(15,23,42,0.85)',
                  borderRadius: 10,
                  paddingHorizontal: 8,
                  justifyContent: 'center',
                }}
                onPress={() => setShowQuickChat((v) => !v)}
              >
                <Text style={{ color: COLORS.cyan, fontSize: 12, fontWeight: '900' }}>⚡</Text>
              </Pressable>
              <TextInput
                style={styles.input}
                placeholder="Private whisper..."
                placeholderTextColor={COLORS.textDim}
                value={whisperText}
                editable={Boolean(whisperTarget) && !snapshot.myState.isContained}
                onChangeText={setWhisperText}
              />
              <Pressable
                style={[styles.sendBtn, { backgroundColor: COLORS.amber }]}
                disabled={!whisperTarget || snapshot.myState.isContained}
                onPress={() => {
                  if (!whisperTarget) return;
                  onSendWhisper(whisperTarget, whisperText);
                  setWhisperText('');
                }}
              >
                <Text style={styles.sendBtnText}>Send</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Clue Action Modal (Share / Redact / Forge) */}
      <Modal
        visible={selectedClue !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedClue(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Case File Action</Text>
            <Text style={styles.clueHeadline}>{selectedClue?.headline}</Text>

            <View style={styles.actionStack}>
              <Pressable
                style={styles.primaryAction}
                onPress={() => {
                  if (!selectedClue) return;
                  onShareClue(selectedClue.clueId);
                  setSelectedClue(null);
                }}
              >
                <Text style={styles.primaryActionText}>Pin As-Is to Board</Text>
              </Pressable>

              <Text style={styles.miniHeading}>Or Pin with Redaction:</Text>
              <View style={styles.chipRow}>
                {(['actor', 'room', 'timeWindow'] as const).map((f) => (
                  <Pressable
                    key={f}
                    style={styles.redactBtn}
                    onPress={() => {
                      if (!selectedClue) return;
                      onShareClue(selectedClue.clueId, f);
                      setSelectedClue(null);
                    }}
                  >
                    <Text style={styles.redactBtnText}>Hide {f}</Text>
                  </Pressable>
                ))}
              </View>

              {canForge && (
                <View style={styles.forgeBox}>
                  <Text style={styles.forgeTitle}>
                    Saboteur Forge ({snapshot.myState.forgeCharges} left)
                  </Text>
                  <View style={styles.chipRow}>
                    {(['actor', 'room'] as const).map((f) => (
                      <Pressable
                        key={f}
                        style={[
                          styles.targetChip,
                          forgeField === f && { borderColor: COLORS.crimson },
                        ]}
                        onPress={() => {
                          setForgeField(f);
                          setForgeValue(
                            f === 'room'
                              ? 'POWER'
                              : snapshot.publicPlayers.find(
                                  (p) => p.playerId !== snapshot.myState.playerId
                                )?.playerId ?? ''
                          );
                        }}
                      >
                        <Text style={styles.targetChipText}>Alter {f}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.chipRow}>
                    {forgeField === 'room'
                      ? getMapTopology(snapshot.mapId).nodes.map((r) => (
                          <Pressable
                            key={r}
                            style={[
                              styles.targetChip,
                              forgeValue === r && { borderColor: COLORS.crimson },
                            ]}
                            onPress={() => setForgeValue(r)}
                          >
                            <Text style={styles.targetChipText}>{r}</Text>
                          </Pressable>
                        ))
                      : snapshot.publicPlayers.map((p) => (
                          <Pressable
                            key={p.playerId}
                            style={[
                              styles.targetChip,
                              forgeValue === p.playerId && { borderColor: COLORS.crimson },
                            ]}
                            onPress={() => setForgeValue(p.playerId)}
                          >
                            <Text style={styles.targetChipText}>{p.displayName}</Text>
                          </Pressable>
                        ))}
                  </View>
                  <Pressable
                    style={styles.forgeSubmitBtn}
                    onPress={() => {
                      if (!selectedClue || !forgeValue) return;
                      onForgeClue(selectedClue.clueId, forgeField, forgeValue);
                      onShareClue(selectedClue.clueId);
                      setSelectedClue(null);
                    }}
                  >
                    <Text style={styles.forgeSubmitText}>Forge & Pin Card</Text>
                  </Pressable>
                </View>
              )}

              <Pressable style={styles.cancelBtn} onPress={() => setSelectedClue(null)}>
                <Text style={styles.cancelText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <ReportModal
        visible={reportTarget !== null}
        targetName={reportTarget?.name ?? 'Player'}
        onClose={() => setReportTarget(null)}
        onBlock={() => {
          if (reportTarget) onBlockUser(reportTarget.userId);
        }}
        onReport={(category) => {
          if (reportTarget) {
            onReportPlayer(reportTarget.userId, category, reportTarget.excerpt);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 10 },
  pinboardPane: {
    flex: 1.15,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 10,
    gap: 8,
  },
  drawerPane: {
    flex: 1,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 10,
    gap: 8,
  },
  paneHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paneTitle: { color: COLORS.cyan, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  forgeBadge: {
    color: COLORS.crimson,
    backgroundColor: COLORS.crimsonBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    fontSize: 10,
    fontWeight: '800',
  },
  clueList: { gap: 8, paddingBottom: 8 },
  emptyText: { color: COLORS.textDim, fontSize: 12, paddingVertical: 8, textAlign: 'center' },
  clueCard: {
    backgroundColor: 'rgba(11,18,32,0.9)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  pinnedOutline: { borderColor: 'rgba(34,211,238,0.45)' },
  clueTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  clueMeta: { color: COLORS.textDim, fontSize: 10 },
  clueHeadline: { color: COLORS.text, fontSize: 12.5, lineHeight: 17 },
  tagsRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  redactedTag: { color: COLORS.amber, fontSize: 10, fontWeight: '800' },
  auditTrueTag: { color: COLORS.emerald, fontSize: 10, fontWeight: '800' },
  auditFakeTag: { color: COLORS.crimson, fontSize: 10, fontWeight: '800' },
  reactRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  reactBtn: {
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 7,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  reactBtnActive: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  reactText: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
  auditBtn: {
    marginLeft: 'auto',
    backgroundColor: COLORS.violetBg,
    borderWidth: 1,
    borderColor: COLORS.violet,
    borderRadius: 7,
    paddingVertical: 4,
    paddingHorizontal: 9,
  },
  auditBtnText: { color: COLORS.violet, fontSize: 10, fontWeight: '800' },
  tabRow: { flexDirection: 'row', gap: 6 },
  tabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: 'rgba(11,18,32,0.8)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    alignItems: 'center',
  },
  tabBtnActive: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanBg },
  tabText: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800' },
  chatWrap: { flex: 1, gap: 6 },
  chatScroll: { flex: 1 },
  chatBubble: {
    backgroundColor: 'rgba(11,18,32,0.85)',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  whisperBubble: { borderLeftWidth: 2, borderLeftColor: COLORS.amber },
  chatSender: { color: COLORS.cyan, fontSize: 10, fontWeight: '800' },
  chatBody: { color: COLORS.text, fontSize: 12 },
  whisperTargets: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  targetChip: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: 'rgba(11,18,32,0.9)',
  },
  targetChipActive: { borderColor: COLORS.amber, backgroundColor: COLORS.amberBg },
  targetChipText: { color: COLORS.text, fontSize: 11, fontWeight: '700' },
  inputRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    backgroundColor: 'rgba(6,10,19,0.95)',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: COLORS.text,
    fontSize: 12,
  },
  sendBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  sendBtnText: { color: '#060A13', fontWeight: '800', fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(3,6,14,0.84)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  actionStack: { gap: 10 },
  primaryAction: {
    backgroundColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryActionText: { color: '#060A13', fontWeight: '800', fontSize: 13 },
  miniHeading: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  redactBtn: {
    borderWidth: 1,
    borderColor: COLORS.amber,
    backgroundColor: COLORS.amberBg,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  redactBtnText: { color: COLORS.amber, fontWeight: '700', fontSize: 11 },
  forgeBox: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  forgeTitle: { color: COLORS.crimson, fontWeight: '800', fontSize: 12 },
  forgeSubmitBtn: {
    backgroundColor: COLORS.crimson,
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  forgeSubmitText: { color: '#FFF', fontWeight: '800', fontSize: 12 },
  cancelBtn: { alignItems: 'center', paddingVertical: 6 },
  cancelText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 12 },
});
