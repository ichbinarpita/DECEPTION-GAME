import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, G, Line, Rect, Text as SvgText } from 'react-native-svg';
import {
  areRoomsAdjacent,
  getMapTopology,
  type ClientMatchSnapshot,
  type RoomId,
  type SabotageKind,
} from '@deception/shared';
import { AEGIS_ROOM_META, COLORS, ROOM_META, SABOTAGE_META, formatCountdown } from '../theme';

interface FacilityMapProps {
  snapshot: ClientMatchSnapshot;
  colorblindMode?: boolean;
  onMove: (targetRoom: RoomId) => void;
  onOpenMission: (missionId: string, room: RoomId) => void;
  onSabotage: (kind: SabotageKind, targetRoom: RoomId) => void;
  onDiagnosticPing: (targetRoom: RoomId) => void;
}

export function FacilityMap({
  snapshot,
  colorblindMode = false,
  onMove,
  onOpenMission,
  onSabotage,
  onDiagnosticPing,
}: FacilityMapProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  const [pingMode, setPingMode] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 80);
    return () => clearInterval(id);
  }, []);

  const { myState, publicPlayers, activeSabotages, mapId } = snapshot;
  const topology = getMapTopology(mapId);
  const roomMeta = mapId === 'AEGIS_ORBITAL_STATION' ? AEGIS_ROOM_META : ROOM_META;
  const isMega = mapId === 'AEGIS_ORBITAL_STATION';
  const nodeR = isMega ? 20 : 29;
  const currentRoom = myState.currentRoom;
  const inTransit =
    myState.transitTargetRoom !== null &&
    myState.transitEndsAtMs !== null &&
    nowMs < myState.transitEndsAtMs;

  const transitProgress = inTransit && myState.transitEndsAtMs
    ? Math.max(
        0,
        Math.min(
          1,
          1 - (myState.transitEndsAtMs - nowMs) / topology.transitDurationMs
        )
      )
    : 0;

  const lockedRooms = new Set<RoomId>(
    activeSabotages
      .filter((s) => s.kind === 'BULKHEAD_LOCK' && s.targetRoom && s.endsAtMs > nowMs)
      .map((s) => s.targetRoom!)
  );
  const driftRooms = new Set<RoomId>(
    activeSabotages
      .filter((s) => s.kind === 'TIMESTAMP_DRIFT' && s.targetRoom && s.endsAtMs > nowMs)
      .map((s) => s.targetRoom!)
  );
  const blackoutActive = activeSabotages.some(
    (s) => s.kind === 'SENSOR_BLACKOUT' && s.endsAtMs > nowMs
  );

  // Count visible players per room using full display names (fixes "Player, Player" truncation)
  const occupantsByRoom: Partial<Record<RoomId, string[]>> = {};
  const occupantColorsByRoom: Partial<Record<RoomId, string[]>> = {};
  for (const p of publicPlayers) {
    if (p.visibleRoom && !p.isContained) {
      occupantsByRoom[p.visibleRoom] = [
        ...(occupantsByRoom[p.visibleRoom] ?? []),
        p.displayName,
      ];
      occupantColorsByRoom[p.visibleRoom] = [
        ...(occupantColorsByRoom[p.visibleRoom] ?? []),
        p.avatarColor ?? COLORS.cyan,
      ];
    }
  }
  const radarPulse = (Math.sin(nowMs / 260) + 1) / 2; // 0 -> 1 smooth pulse

  const roomMissions = topology.roomMissions[currentRoom] ?? [];
  const isSaboteur = myState.team === 'SABOTEUR' && !myState.isContained;
  const canPing = myState.isContained && myState.diagnosticPingAvailable;

  const handleNodePress = (roomId: RoomId) => {
    if (pingMode && canPing) {
      onDiagnosticPing(roomId);
      setPingMode(false);
      return;
    }
    if (myState.isContained || inTransit || roomId === currentRoom) return;
    if (!areRoomsAdjacent(currentRoom, roomId, mapId)) return;
    if (lockedRooms.has(currentRoom) || lockedRooms.has(roomId)) return;
    onMove(roomId);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Active Sabotage Alerts */}
      {(blackoutActive || lockedRooms.size > 0 || driftRooms.size > 0) && (
        <View style={styles.sabBanner}>
          <Text style={styles.sabBannerText}>
            {blackoutActive ? '⚠ SENSOR BLACKOUT  ' : ''}
            {lockedRooms.size > 0 ? `🔒 LOCK: ${[...lockedRooms].join(', ')}  ` : ''}
            {driftRooms.size > 0 ? `⏱ DRIFT: ${[...driftRooms].join(', ')}` : ''}
          </Text>
        </View>
      )}

      {/* Containment Notice */}
      {myState.isContained && (
        <View style={styles.containedBanner}>
          <Text style={styles.containedTitle}>IN CONTAINMENT</Text>
          <Text style={styles.containedSub}>
            {canPing
              ? 'Tap Diagnostic Ping, then tap any room to drop an anonymous clue.'
              : 'Diagnostic Ping used for this round.'}
          </Text>
          {canPing && (
            <Pressable
              style={[styles.pingToggle, pingMode && styles.pingToggleActive]}
              onPress={() => setPingMode((v) => !v)}
            >
              <Text style={styles.pingToggleText}>
                {pingMode ? 'Cancel Ping Selection' : 'Arm Diagnostic Ping'}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Facility Tactical SVG Graph (6 rooms or 10-room Mega-Map) */}
      <View style={styles.mapCard}>
        <Svg width="100%" height={isMega ? 316 : 290} viewBox={isMega ? '0 0 360 318' : '0 0 360 296'}>
          {/* Corridor Edges & Door Labels */}
          {topology.edges.map((edge) => {
            const a = roomMeta[edge.from];
            const b = roomMeta[edge.to];
            const isConnectedToCurrent =
              edge.from === currentRoom || edge.to === currentRoom;
            const isLockedEdge =
              lockedRooms.has(edge.from) || lockedRooms.has(edge.to);
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;

            return (
              <G key={edge.doorId}>
                <Line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={
                    isLockedEdge
                      ? COLORS.crimson
                      : isConnectedToCurrent
                      ? COLORS.cyan
                      : 'rgba(148,163,184,0.32)'
                  }
                  strokeWidth={isConnectedToCurrent ? 3 : 2}
                  strokeDasharray={isLockedEdge ? '6,5' : undefined}
                />
                <Rect
                  x={mx - 14}
                  y={my - 9}
                  width={28}
                  height={18}
                  rx={5}
                  fill="#0B1220"
                  stroke={isLockedEdge ? COLORS.crimson : 'rgba(148,163,184,0.35)'}
                  strokeWidth={1}
                />
                <SvgText
                  x={mx}
                  y={my + 4}
                  fill={isLockedEdge ? COLORS.crimson : COLORS.textMuted}
                  fontSize={9}
                  fontWeight="bold"
                  textAnchor="middle"
                >
                  {edge.doorId}
                </SvgText>
              </G>
            );
          })}

          {/* Glowing Live Transit Beam & Moving Dot (3.5s corridor animation) */}
          {inTransit && myState.transitTargetRoom && (() => {
            const fromMeta = roomMeta[currentRoom];
            const toMeta = roomMeta[myState.transitTargetRoom];
            const beamX = fromMeta.x + (toMeta.x - fromMeta.x) * transitProgress;
            const beamY = fromMeta.y + (toMeta.y - fromMeta.y) * transitProgress;
            return (
              <G>
                <Line
                  x1={fromMeta.x}
                  y1={fromMeta.y}
                  x2={beamX}
                  y2={beamY}
                  stroke={COLORS.amber}
                  strokeWidth={5}
                  strokeOpacity={0.75}
                />
                <Circle
                  cx={beamX}
                  cy={beamY}
                  r={9}
                  fill="rgba(245,158,11,0.3)"
                />
                <Circle cx={beamX} cy={beamY} r={4.5} fill="#FEF08A" />
              </G>
            );
          })()}

          {/* Facility Room Nodes */}
          {topology.nodes.map((roomId) => {
            const meta = roomMeta[roomId];
            const isCurrent = roomId === currentRoom;
            const isTarget = inTransit && roomId === myState.transitTargetRoom;
            const isAdj =
              !myState.isContained &&
              !inTransit &&
              areRoomsAdjacent(currentRoom, roomId, mapId) &&
              !lockedRooms.has(currentRoom) &&
              !lockedRooms.has(roomId);
            const isLocked = lockedRooms.has(roomId);
            const isDrifted = driftRooms.has(roomId);
            const count = occupantsByRoom[roomId]?.length ?? 0;
            const colors = occupantColorsByRoom[roomId] ?? [];

            const fill = isCurrent
              ? 'rgba(34,211,238,0.22)'
              : isTarget
              ? 'rgba(245,158,11,0.22)'
              : isLocked
              ? 'rgba(244,63,94,0.20)'
              : pingMode
              ? 'rgba(167,139,250,0.20)'
              : 'rgba(15,23,42,0.92)';

            const stroke = isCurrent
              ? COLORS.cyan
              : isTarget
              ? COLORS.amber
              : isLocked
              ? COLORS.crimson
              : pingMode
              ? COLORS.violet
              : isAdj
              ? 'rgba(34,211,238,0.7)'
              : 'rgba(148,163,184,0.38)';

            return (
              <G key={roomId} onPress={() => handleNodePress(roomId)}>
                {isCurrent && (
                  <Circle
                    cx={meta.x}
                    cy={meta.y}
                    r={nodeR + 6 + radarPulse * 12}
                    fill="none"
                    stroke={COLORS.cyan}
                    strokeWidth={1.8}
                    strokeOpacity={0.55 - radarPulse * 0.45}
                  />
                )}
                <Circle
                  cx={meta.x}
                  cy={meta.y}
                  r={isCurrent ? nodeR + 4 : nodeR}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isCurrent || isAdj || isTarget ? 2.8 : 1.5}
                />
                {/* Distinct colored Agent Avatar dots on visible rooms */}
                {colors.length > 0 && (
                  <G>
                    {colors.slice(0, 4).map((hex, i) => (
                      <Circle
                        key={`${roomId}_dot_${i}`}
                        cx={meta.x - ((Math.min(colors.length, 4) - 1) * 5) + i * 10}
                        cy={meta.y + nodeR + 8}
                        r={4.2}
                        fill={hex}
                        stroke="#060A13"
                        strokeWidth={1}
                      />
                    ))}
                  </G>
                )}
                <SvgText
                  x={meta.x}
                  y={meta.y + 3}
                  fill={COLORS.text}
                  fontSize={isMega ? 8.5 : 11}
                  fontWeight="bold"
                  textAnchor="middle"
                >
                  {meta.short}
                </SvgText>
                {count > 0 && (
                  <G>
                    <Circle
                      cx={meta.x + nodeR - 4}
                      cy={meta.y - nodeR + 4}
                      r={isMega ? 8 : 10}
                      fill={COLORS.cyan}
                    />
                    <SvgText
                      x={meta.x + nodeR - 4}
                      y={meta.y - nodeR + (isMega ? 7 : 7.5)}
                      fill="#060A13"
                      fontSize={isMega ? 8.5 : 10}
                      fontWeight="bold"
                      textAnchor="middle"
                    >
                      {count}
                    </SvgText>
                  </G>
                )}
                {isDrifted && (
                  <SvgText
                    x={meta.x}
                    y={meta.y - 16}
                    fill={COLORS.amber}
                    fontSize={9}
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    +30s
                  </SvgText>
                )}
                {isAdj && (
                  <SvgText
                    x={meta.x}
                    y={meta.y + 18}
                    fill={COLORS.cyan}
                    fontSize={8}
                    textAnchor="middle"
                  >
                    TAP MOVE
                  </SvgText>
                )}
              </G>
            );
          })}
        </Svg>

        {/* Live 3.5s Transit Bar */}
        {inTransit && myState.transitTargetRoom && (
          <View style={styles.transitBox}>
            <Text style={styles.transitLabel}>
              IN TRANSIT → {ROOM_META[myState.transitTargetRoom].label} (
              {formatCountdown(myState.transitEndsAtMs ?? nowMs, nowMs)})
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[styles.progressFill, { width: `${Math.round(transitProgress * 100)}%` }]}
              />
            </View>
          </View>
        )}

        {/* Visible players in current/visible rooms */}
        <View style={styles.playersRow}>
          <Text style={styles.sectionMini}>
            Location:{' '}
            <Text style={styles.boldCyan}>
              {colorblindMode ? '● ' : ''}
              {ROOM_META[currentRoom].label}
            </Text>
          </Text>
          <Text style={[styles.sectionMini, styles.visibleNames]} numberOfLines={2}>
            Visible: {(occupantsByRoom[currentRoom] ?? []).join(', ') || 'Alone'}
          </Text>
        </View>
      </View>

      {/* Quick Adjacent Move Buttons (great for touch ergonomics on small phones) */}
      {!myState.isContained && !inTransit && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Corridor Controls</Text>
          <View style={styles.chipWrap}>
            {topology.nodes
              .filter((r) => areRoomsAdjacent(currentRoom, r, mapId))
              .map((roomId) => {
                const blocked = lockedRooms.has(currentRoom) || lockedRooms.has(roomId);
                return (
                  <Pressable
                    key={roomId}
                    disabled={blocked}
                    style={[styles.moveBtn, blocked && styles.disabledBtn]}
                    onPress={() => handleNodePress(roomId)}
                  >
                    <Text style={styles.moveBtnText}>
                      {blocked ? `🔒 ${ROOM_META[roomId].short}` : `→ ${ROOM_META[roomId].label}`}
                    </Text>
                  </Pressable>
                );
              })}
          </View>
        </View>
      )}

      {/* Room Missions */}
      {!myState.isContained && !inTransit && roomMissions.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            Available Missions in {ROOM_META[currentRoom].label}
          </Text>
          <View style={styles.chipWrap}>
            {roomMissions.map((mid) => {
              const isDone = (myState.completedMissionIds ?? []).includes(mid);
              return (
                <Pressable
                  key={mid}
                  disabled={isDone}
                  style={[styles.missionBtn, isDone && styles.missionBtnDone]}
                  onPress={() => onOpenMission(mid, currentRoom)}
                >
                  <Text style={[styles.missionBtnText, isDone && styles.missionBtnDoneText]}>
                    {isDone
                      ? `✓ ${mid.replace(/_/g, ' ')} (DONE)`
                      : mid === 'CONTROL_CLOCK_CALIBRATION'
                      ? '⏱ Calibrate Clocks'
                      : `⚡ ${mid.replace(/_/g, ' ')}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Saboteur Disruption Toolkit */}
      {isSaboteur && (
        <View style={[styles.card, styles.sabCard]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.cardTitle, { color: COLORS.crimson }]}>
              Sabotage Toolkit
            </Text>
            <Text style={styles.energyBadge}>
              Energy: {myState.disruptionEnergy ?? 0}
            </Text>
          </View>
          <View style={styles.chipWrap}>
            {(['SENSOR_BLACKOUT', 'TIMESTAMP_DRIFT', 'BULKHEAD_LOCK'] as const).map(
              (kind) => {
                const meta = SABOTAGE_META[kind];
                const canAfford = (myState.disruptionEnergy ?? 0) >= meta.cost;
                return (
                  <Pressable
                    key={kind}
                    disabled={!canAfford}
                    style={[styles.sabBtn, !canAfford && styles.disabledBtn]}
                    onPress={() => onSabotage(kind, currentRoom)}
                  >
                    <Text style={styles.sabBtnTitle}>
                      {meta.label} ({meta.cost})
                    </Text>
                    <Text style={styles.sabBtnSub}>{meta.desc}</Text>
                  </Pressable>
                );
              }
            )}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingBottom: 24, gap: 12 },
  sabBanner: {
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  sabBannerText: { color: COLORS.crimson, fontWeight: '700', fontSize: 12, textAlign: 'center' },
  containedBanner: {
    backgroundColor: COLORS.violetBg,
    borderWidth: 1,
    borderColor: COLORS.violet,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  containedTitle: { color: COLORS.violet, fontWeight: '800', fontSize: 13 },
  containedSub: { color: COLORS.textMuted, fontSize: 12 },
  pingToggle: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.violet,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginTop: 4,
  },
  pingToggleActive: { backgroundColor: COLORS.crimson },
  pingToggleText: { color: '#060A13', fontWeight: '800', fontSize: 12 },
  mapCard: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 16,
    padding: 10,
    gap: 8,
  },
  transitBox: { gap: 4, paddingHorizontal: 6 },
  transitLabel: { color: COLORS.amber, fontSize: 11, fontWeight: '700' },
  progressTrack: {
    height: 6,
    borderRadius: 4,
    backgroundColor: 'rgba(148,163,184,0.2)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: COLORS.amber },
  playersRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.12)',
  },
  sectionMini: { color: COLORS.textMuted, fontSize: 12 },
  visibleNames: { flex: 1, textAlign: 'right' },
  boldCyan: { color: COLORS.cyan, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 14,
    padding: 10,
    gap: 6,
  },
  sabCard: { borderColor: 'rgba(244,63,94,0.45)' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: COLORS.text, fontWeight: '700', fontSize: 13 },
  energyBadge: {
    color: COLORS.crimson,
    backgroundColor: COLORS.crimsonBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    fontSize: 11,
    fontWeight: '700',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  moveBtn: {
    backgroundColor: COLORS.cyanBg,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  moveBtnText: { color: COLORS.cyan, fontWeight: '700', fontSize: 12 },
  missionBtn: {
    backgroundColor: COLORS.emeraldBg,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  missionBtnText: { color: COLORS.emerald, fontWeight: '700', fontSize: 12 },
  missionBtnDone: {
    backgroundColor: 'rgba(51,65,85,0.35)',
    borderColor: 'rgba(148,163,184,0.35)',
    opacity: 0.65,
  },
  missionBtnDoneText: { color: COLORS.textMuted },
  sabBtn: {
    flexGrow: 1,
    minWidth: '45%',
    backgroundColor: COLORS.crimsonBg,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.6)',
    borderRadius: 10,
    padding: 9,
  },
  sabBtnTitle: { color: COLORS.crimson, fontWeight: '800', fontSize: 12 },
  sabBtnSub: { color: COLORS.textMuted, fontSize: 10, marginTop: 2 },
  disabledBtn: { opacity: 0.4 },
});
