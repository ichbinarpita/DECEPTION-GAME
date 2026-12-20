import {
  ARENA_PHYSICS,
  ROOM_MISSIONS,
  areRoomsAdjacent,
  findShortestPath,
  getCorridorWaypoints3D,
  getDoorBetween,
  getMapLayout3D,
  getMapTopology,
  type BotDifficulty,
  type ClientMatchSnapshot,
  type ClueCard,
  type ClueReaction,
  type EmoteKind,
  type RoomId,
} from '@deception/shared';
import type { EngineDomainEvent, MatchEngine } from '../engine/index.js';
import { SeededRng } from '../engine/rng.js';

export const BOT_CALLSIGNS = [
  'AI-Vega',
  'AI-Kira',
  'AI-Orion',
  'AI-Nova',
  'AI-Rhea',
  'AI-Zed',
  'AI-Sol',
] as const;

export type LiveBotPersona =
  | 'LogicalCrew'
  | 'NoisyCrew'
  | 'StealthSab'
  | 'AggroSab'
  | 'WhistleblowerBot';

interface BotRuntimeState {
  botId: string;
  persona: LiveBotPersona;
  rng: SeededRng;
  actionCounter: number;
  nextMissionAtMs: number;
  lastTaskRound: number;
  sabotagedR1: boolean;
  lastDoorCrossed: { doorId: string; room: RoomId } | null;
  lastRoomMateName: { name: string; room: RoomId } | null;
  framedTargetId: string | null;

  // Staggered Discussion tracking per round
  discussionRound: number;
  discussionStage: number; // 0: pin, 1: react/audit/chat, 2: done
  nextDiscussionAtMs: number;

  // Voting tracking per round
  votingRound: number;
  voteAtMs: number;
  votedInRound: number;

  // Reactive defense cooldown (avoid spam when multiple players doubt same card)
  defendedClueKeys: Set<string>;

  // Smooth 3D corridor waypoint walking state
  waypoints3D: Array<{ x: number; z: number }>;
  posX: number;
  posZ: number;
  yaw: number;
  lastWalkStepMs: number;
  pauseUntilMs: number;
}

export interface BotSideChannel {
  onEmote?: (botId: string, emote: EmoteKind) => void;
  onTyping?: (botId: string, activity: string, isActive: boolean) => void;
}

function nextActionId(bot: BotRuntimeState, prefix: string): string {
  bot.actionCounter += 1;
  return `${bot.botId}_${prefix}_${bot.actionCounter}`;
}

function roomForMission(missionId: string): RoomId {
  for (const [room, list] of Object.entries(ROOM_MISSIONS)) {
    if (list.includes(missionId)) return room as RoomId;
  }
  return 'HUB';
}

function parseClockToSec(token: string): number | null {
  const m = token.trim().match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function timeWindowsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const parseRange = (s: string): [number, number] | null => {
    if (s.includes('-')) {
      const [lo, hi] = s.split('-');
      const loSec = lo ? parseClockToSec(lo) : null;
      const hiSec = hi ? parseClockToSec(hi) : null;
      if (loSec !== null && hiSec !== null) return [loSec, hiSec];
      return null;
    }
    const exact = parseClockToSec(s);
    return exact !== null ? [exact, exact] : null;
  };
  const ra = parseRange(a);
  const rb = parseRange(b);
  if (!ra || !rb) return false;
  const aExact = ra[0] === ra[1];
  const bExact = rb[0] === rb[1];
  if (aExact && !bExact) return ra[0] >= rb[0] && ra[0] <= rb[1];
  if (bExact && !aExact) return rb[0] >= ra[0] && rb[0] <= ra[1];
  return false;
}

function cluesContradict(a: ClueCard, b: ClueCard): boolean {
  if (a.clueId === b.clueId || a.round !== b.round) return false;
  if (!a.fields.timeWindow || !b.fields.timeWindow) return false;
  if (a.fields.timeWindow === 'REDACTED' || b.fields.timeWindow === 'REDACTED') return false;
  if (!timeWindowsMatch(a.fields.timeWindow, b.fields.timeWindow)) return false;
  if (!a.fields.room || !b.fields.room) return false;
  if (a.fields.room === 'REDACTED' || b.fields.room === 'REDACTED') return false;
  if (a.fields.room !== b.fields.room) return false;
  if (!a.fields.actor || !b.fields.actor) return false;
  if (a.fields.actor === 'REDACTED' || b.fields.actor === 'REDACTED') return false;
  if (a.fields.actor === b.fields.actor) return false;

  const doorA = a.headline.match(/\b(D(?:[1-9]|1[0-4]))\s+Sensor:/)?.[1];
  const doorB = b.headline.match(/\b(D(?:[1-9]|1[0-4]))\s+Sensor:/)?.[1];
  if (doorA && doorB && doorA !== doorB) return false;
  return true;
}

/**
 * Live server-side AI Bot Manager driving 1P/2P/3P/4P+ matches.
 * ZERO-LEAK GUARANTEE: Bots read strictly from `engine.getSnapshotForPlayer(botId)`
 * and never inspect hidden server roles, forgedBy metadata, or GroundTruthLog.
 */
export class LiveBotManager {
  private readonly botsByMatch = new Map<string, Map<string, BotRuntimeState>>();

  public initMatch(
    matchId: string,
    engine: MatchEngine,
    botIds: string[],
    difficulty: BotDifficulty,
    seed: number
  ): void {
    const rng = new SeededRng(seed);
    const botMap = new Map<string, BotRuntimeState>();
    let crewIdx = 0;
    let sabIdx = 0;

    for (const botId of botIds) {
      const snap = engine.getSnapshotForPlayer(botId);
      let persona: LiveBotPersona;
      if (snap.myState.team === 'SABOTEUR') {
        persona = sabIdx % 2 === 0 ? 'StealthSab' : 'AggroSab';
        sabIdx += 1;
      } else if (snap.myState.role === 'WHISTLEBLOWER') {
        persona = 'WhistleblowerBot';
      } else if (difficulty === 'SHARP') {
        persona = crewIdx % 3 === 0 ? 'NoisyCrew' : 'LogicalCrew';
        crewIdx += 1;
      } else {
        persona = crewIdx % 2 === 0 ? 'LogicalCrew' : 'NoisyCrew';
        crewIdx += 1;
      }

      botMap.set(botId, {
        botId,
        persona,
        rng: new SeededRng(rng.int(1, 2_000_000_000)),
        actionCounter: 0,
        nextMissionAtMs: 0,
        lastTaskRound: 0,
        sabotagedR1: false,
        lastDoorCrossed: null,
        lastRoomMateName: null,
        framedTargetId: null,
        discussionRound: -1,
        discussionStage: 0,
        nextDiscussionAtMs: 0,
        votingRound: -1,
        voteAtMs: 0,
        votedInRound: -1,
        defendedClueKeys: new Set(),
        waypoints3D: [],
        posX: (getMapLayout3D(snap.mapId).rooms[snap.myState.currentRoom]?.center ?? { x: 0, z: 0 }).x,
        posZ: (getMapLayout3D(snap.mapId).rooms[snap.myState.currentRoom]?.center ?? { x: 0, z: 0 }).z,
        yaw: 0,
        lastWalkStepMs: 0,
        pauseUntilMs: 0,
      });
    }
    this.botsByMatch.set(matchId, botMap);
  }

  public clearMatch(matchId: string): void {
    this.botsByMatch.delete(matchId);
  }

  /**
   * Reactive AI banter: whenever someone taps DOUBT or CONTRADICTS on a bot's
   * pinned clue, that bot fires an in-character defense/deflection + emote!
   * Strictly reads only from the bot's own zero-leak ClientMatchSnapshot.
   */
  public reactToClueChallenge(
    matchId: string,
    engine: MatchEngine,
    clueId: string,
    challengerId: string,
    reaction: ClueReaction,
    side?: BotSideChannel
  ): EngineDomainEvent[] {
    if (reaction !== 'DOUBT' && reaction !== 'CONTRADICTS') return [];
    const botMap = this.botsByMatch.get(matchId);
    if (!botMap || engine.getPhase() !== 'DISCUSSION') return [];

    const events: EngineDomainEvent[] = [];
    for (const bot of botMap.values()) {
      if (bot.botId === challengerId) continue;
      const snap = engine.getSnapshotForPlayer(bot.botId);
      if (snap.myState.isContained) continue;

      const card = snap.pinnedClues.find((c) => c.clueId === clueId);
      if (!card || card.provenance.sharedBy !== bot.botId) continue;

      const key = `${clueId}:${reaction}`;
      if (bot.defendedClueKeys.has(key)) continue;
      bot.defendedClueKeys.add(key);

      const challengerName = this.playerName(snap, challengerId);
      let reply: string;
      let emote: EmoteKind;

      if (snap.myState.team === 'SABOTEUR') {
        emote = 'LIAR';
        reply = bot.lastDoorCrossed
          ? `${challengerName}, my terminal glitched — I was near ${bot.lastDoorCrossed.room}! Check someone else's log.`
          : `Nice try, ${challengerName}. You're twisting incomplete logs to frame me!`;
      } else {
        emote = 'ALIBI';
        reply = bot.lastRoomMateName
          ? `${challengerName}, I shared it verbatim! Ask ${bot.lastRoomMateName.name} — we were in ${bot.lastRoomMateName.room}.`
          : bot.lastDoorCrossed
          ? `${challengerName}, that card came straight off my pocket file after crossing ${bot.lastDoorCrossed.doorId}.`
          : `Easy ${challengerName}, I didn't alter anything — cross-check the timestamp!`;
      }

      side?.onTyping?.(bot.botId, 'is responding...', true);
      const chatRes = engine.sendChatMessage(
        bot.botId,
        reply,
        nextActionId(bot, 'defend'),
        snap.myState.team === 'SABOTEUR' ? 'SMUG' : 'DEFEND',
        challengerId
      );
      events.push(...chatRes.events);
      side?.onEmote?.(bot.botId, emote);
      side?.onTyping?.(bot.botId, 'is responding...', false);
    }
    return events;
  }

  /**
   * Advances all AI bots for one tick. Returns any emitted EngineDomainEvents
   * so Socket.IO broadcasts live bot moves, pins, reactions, chat, and votes!
   */
  public stepMatch(
    matchId: string,
    engine: MatchEngine,
    difficulty: BotDifficulty,
    nowMs: number,
    side?: BotSideChannel
  ): EngineDomainEvent[] {
    const botMap = this.botsByMatch.get(matchId);
    if (!botMap || botMap.size === 0) return [];
    const phase = engine.getPhase();
    if (phase === 'LOBBY' || phase === 'BRIEFING' || phase === 'ENDED') return [];

    const emitted: EngineDomainEvent[] = [];

    for (const bot of botMap.values()) {
      const snap = engine.getSnapshotForPlayer(bot.botId);

      // Track recent visible roommate strictly from zero-leak snapshot
      const mate = snap.publicPlayers.find(
        (p) =>
          p.playerId !== bot.botId &&
          !p.isContained &&
          p.visibleRoom === snap.myState.currentRoom
      );
      if (mate) {
        bot.lastRoomMateName = {
          name: mate.displayName,
          room: snap.myState.currentRoom,
        };
      }

      if (phase === 'MISSION') {
        emitted.push(...this.stepMission(engine, bot, snap, difficulty, nowMs));
      } else if (phase === 'DISCUSSION') {
        emitted.push(...this.stepDiscussion(engine, bot, snap, difficulty, nowMs, false, side));
      } else if (phase === 'VOTING') {
        emitted.push(...this.stepVoting(engine, bot, snap, difficulty, nowMs, false));
      }
    }

    return emitted;
  }

  /**
   * Forces bots to immediately complete their Discussion clue pins & reactions
   * before fast-forwarding straight to Voting when all active humans are ready.
   */
  public flushDiscussionActions(
    matchId: string,
    engine: MatchEngine,
    difficulty: BotDifficulty,
    nowMs: number
  ): EngineDomainEvent[] {
    const botMap = this.botsByMatch.get(matchId);
    if (!botMap || engine.getPhase() !== 'DISCUSSION') return [];
    const emitted: EngineDomainEvent[] = [];

    for (const pass of [0, 1]) {
      for (const bot of botMap.values()) {
        const snap = engine.getSnapshotForPlayer(bot.botId);
        if (pass === 0 && bot.discussionStage < 1) {
          bot.discussionStage = 0;
        }
        emitted.push(...this.stepDiscussion(engine, bot, snap, difficulty, nowMs, true));
      }
    }
    return emitted;
  }

  private playerName(snap: ClientMatchSnapshot, pid?: string): string {
    if (!pid) return 'someone';
    return snap.publicPlayers.find((p) => p.playerId === pid)?.displayName ?? pid;
  }

  private buildSuspicion(
    snap: ClientMatchSnapshot,
    bot: BotRuntimeState,
    difficulty: BotDifficulty
  ): Map<string, number> {
    const scores = new Map<string, number>();
    for (const p of snap.publicPlayers) {
      if (!p.isContained && p.playerId !== bot.botId) {
        scores.set(p.playerId, 0);
      }
    }
    const bump = (pid: string | undefined, delta: number) => {
      if (!pid || !scores.has(pid)) return;
      scores.set(pid, (scores.get(pid) ?? 0) + delta);
    };

    const myAnchors = snap.myState.privateClues.filter(
      (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
    );
    const sharpMul = difficulty === 'SHARP' ? 1.35 : 0.9;

    for (const pinned of snap.pinnedClues) {
      const sharer = pinned.provenance.sharedBy;
      if (pinned.provenance.auditedStatus === 'EXPOSED_FORGERY') {
        bump(sharer, 16);
        continue;
      }
      if (pinned.provenance.auditedStatus === 'CONFIRMED_TRUE') {
        bump(sharer, -3);
        continue;
      }
      if (bot.persona === 'LogicalCrew' || (snap.round >= 2 && bot.persona === 'NoisyCrew')) {
        for (const a of myAnchors) {
          if (cluesContradict(a, pinned)) {
            bump(sharer, 10 * sharpMul);
          }
        }
        bump(sharer, pinned.reactions.CONTRADICTS.length * 6 * sharpMul);
      }
      if (bot.persona === 'NoisyCrew' && pinned.reactions.CONTRADICTS.length === 0) {
        const isAlarm = pinned.headline.toLowerCase().includes('alarm');
        if (isAlarm && pinned.fields.actor && pinned.fields.actor !== 'REDACTED') {
          bump(pinned.fields.actor, 1.5);
        }
      }
      bump(pinned.fields.actor, pinned.reactions.DOUBT.length * 0.4);
    }

    return scores;
  }

  private stepMission(
    engine: MatchEngine,
    bot: BotRuntimeState,
    snap: ClientMatchSnapshot,
    difficulty: BotDifficulty,
    nowMs: number
  ): EngineDomainEvent[] {
    // Sync initial 3D coordinates from engine on first tick
    if (bot.lastWalkStepMs === 0) {
      bot.lastWalkStepMs = nowMs;
      const myPos = engine
        .getVisiblePositionsForPlayer(bot.botId)
        .find((p) => p.playerId === bot.botId);
      if (myPos) {
        bot.posX = myPos.x;
        bot.posZ = myPos.z;
      }
    }

    const dtSec = Math.max(0.016, Math.min(0.4, (nowMs - bot.lastWalkStepMs) / 1000));
    bot.lastWalkStepMs = nowMs;

    const events: EngineDomainEvent[] = [];

    // Smooth 3D waypoint walking along corridors every tick (even between task pauses!)
    if (!snap.myState.isContained && nowMs >= bot.pauseUntilMs) {
      if (bot.waypoints3D.length > 0) {
        const nextWp = bot.waypoints3D[0]!;
        const dx = nextWp.x - bot.posX;
        const dz = nextWp.z - bot.posZ;
        const dist = Math.hypot(dx, dz);
        const step = ARENA_PHYSICS.botSpeedUnitsPerSec * dtSec;
        if (dist <= Math.max(0.35, step)) {
          bot.posX = nextWp.x;
          bot.posZ = nextWp.z;
          bot.waypoints3D.shift();
          // Pause briefly at terminals when arriving
          if (bot.waypoints3D.length === 0) {
            bot.pauseUntilMs = nowMs + bot.rng.int(2_200, 4_500);
          }
        } else {
          const dirX = dx / dist;
          const dirZ = dz / dist;
          bot.yaw = Math.atan2(dirX, dirZ);
          bot.posX += dirX * step;
          bot.posZ += dirZ * step;
        }
        const moveRes = engine.movePosition3D(
          bot.botId,
          bot.posX,
          bot.posZ,
          bot.yaw,
          bot.waypoints3D.length > 0,
          nowMs
        );
        bot.posX = moveRes.x;
        bot.posZ = moveRes.z;
        events.push(...moveRes.events);
        if (moveRes.events.some((e) => e.type === 'TRANSIT_COMPLETED')) {
          const dId = moveRes.events.find((e) => e.type === 'TRANSIT_COMPLETED')?.data
            ?.doorId as string | undefined;
          if (dId) {
            bot.lastDoorCrossed = { doorId: dId, room: moveRes.roomId };
          }
        }
      }
    }

    if (bot.nextMissionAtMs === 0) {
      bot.nextMissionAtMs = nowMs + bot.rng.int(1_200, 3_500);
    }
    if (nowMs < bot.nextMissionAtMs) return events;

    const topology = getMapTopology(snap.mapId);
    const layout3d = getMapLayout3D(snap.mapId);

    // Contained bot uses Diagnostic Ping once per round
    if (snap.myState.isContained) {
      if (snap.myState.diagnosticPingAvailable) {
        const room = bot.rng.pick(topology.nodes);
        const res = engine.diagnosticPing(bot.botId, room, nextActionId(bot, 'ping'));
        bot.nextMissionAtMs = nowMs + 15_000;
        events.push(...res.events);
        return events;
      }
      bot.nextMissionAtMs = nowMs + 12_000;
      return events;
    }

    // Wait while still walking waypoints to destination
    if (bot.waypoints3D.length > 0) {
      bot.nextMissionAtMs = nowMs + 1_500;
      return events;
    }

    // Saboteur actions
    if (snap.myState.team === 'SABOTEUR' && snap.myState.disruptionEnergy !== undefined) {
      if (!bot.sabotagedR1 && snap.myState.disruptionEnergy >= 35) {
        const kind = bot.persona === 'AggroSab' ? 'BULKHEAD_LOCK' : 'SENSOR_BLACKOUT';
        const res = engine.triggerSabotage(
          bot.botId,
          kind,
          snap.myState.currentRoom,
          nextActionId(bot, 'sab')
        );
        if (res.ok) {
          bot.sabotagedR1 = true;
          events.push(...res.events);
        }
      } else if (snap.round >= 2 && snap.myState.disruptionEnergy >= 40 && bot.rng.next() < 0.28) {
        const res = engine.triggerSabotage(
          bot.botId,
          'TIMESTAMP_DRIFT',
          bot.rng.pick(['POWER', 'CONTROL', 'LAB'] as const),
          nextActionId(bot, 'drift')
        );
        if (res.ok) events.push(...res.events);
      }

      if (bot.rng.next() < 0.4) {
        const fakeMission = ROOM_MISSIONS[snap.myState.currentRoom][0]!;
        const res = engine.submitTask(
          bot.botId,
          fakeMission,
          'fake_hash',
          bot.rng.int(3_500, 8_500),
          nextActionId(bot, 'fake_task')
        );
        events.push(...res.events);
        bot.nextMissionAtMs = nowMs + bot.rng.int(6_000, 11_000);
        return events;
      }

      // Sprint 10A/11B: Saboteur bots occasionally slip through map-scoped maintenance vents
      const originVent = layout3d.vents.find((v) => v.roomId === snap.myState.currentRoom);
      if (
        originVent &&
        nowMs >= snap.myState.ventCooldownEndsAtMs &&
        bot.rng.next() < (bot.persona === 'AggroSab' ? 0.35 : 0.2)
      ) {
        const targetRoom = bot.rng.pick(originVent.linkedRooms);
        const ventRes = engine.useVent(bot.botId, targetRoom, nextActionId(bot, 'vent'));
        if (ventRes.ok) {
          const destVent = layout3d.vents.find((v) => v.roomId === targetRoom)!;
          bot.posX = destVent.x;
          bot.posZ = destVent.z;
          bot.waypoints3D = [];
          events.push(...ventRes.events);
          bot.nextMissionAtMs = nowMs + bot.rng.int(5_000, 9_000);
          return events;
        }
      }
    }

    // Sprint 10A: Crew bots scan nearby glowing crime-scene Data Shards
    if (snap.myState.team === 'CREW') {
      const shardInRoom = engine
        .getShards()
        .find((s) => s.roomId === snap.myState.currentRoom);
      if (shardInRoom && bot.rng.next() < (difficulty === 'SHARP' ? 0.75 : 0.5)) {
        const scanRes = engine.scanShard(
          bot.botId,
          shardInRoom.shardId,
          nextActionId(bot, 'scan_shard')
        );
        if (scanRes.ok) {
          events.push(...scanRes.events);
          bot.nextMissionAtMs = nowMs + bot.rng.int(3_000, 6_000);
          return events;
        }
      }
    }

    // Crew task submission when paused at room terminal
    if (snap.myState.team === 'CREW' && bot.lastTaskRound !== snap.round) {
      const assigned = snap.myState.assignedMissionIds[snap.round - 1];
      const desiredRoom = assigned ? roomForMission(assigned) : snap.myState.currentRoom;
      if (snap.myState.currentRoom === desiredRoom && bot.rng.next() < (difficulty === 'SHARP' ? 0.65 : 0.45)) {
        const missionId = assigned ?? ROOM_MISSIONS[snap.myState.currentRoom][0]!;
        const res = engine.submitTask(
          bot.botId,
          missionId,
          `bot_sol_${missionId}`,
          bot.rng.int(3_500, 9_500),
          nextActionId(bot, 'task')
        );
        if (res.ok) {
          bot.lastTaskRound = snap.round;
          events.push(...res.events);
          bot.nextMissionAtMs = nowMs + bot.rng.int(6_000, 10_000);
          return events;
        }
      }
    }

    // Queue next 3D corridor waypoint path to an adjacent room + terminal
    const assignedTarget = snap.myState.assignedMissionIds[snap.round - 1];
    const desiredRoom =
      bot.lastTaskRound !== snap.round && assignedTarget
        ? roomForMission(assignedTarget)
        : bot.rng.pick(topology.nodes);
    const path = findShortestPath(snap.myState.currentRoom, desiredRoom, snap.mapId);
    const neighbors = topology.nodes.filter((r) =>
      areRoomsAdjacent(snap.myState.currentRoom, r, snap.mapId)
    );
    const nextRoom = path[0] ?? (neighbors.length > 0 ? bot.rng.pick(neighbors) : null);

    if (nextRoom) {
      const wps = [...getCorridorWaypoints3D(snap.myState.currentRoom, nextRoom, snap.mapId)];
      const terminal = layout3d.terminals.find((t) => t.roomId === nextRoom);
      if (terminal) {
        wps.push({ x: terminal.x, z: terminal.z + (terminal.z > 0 ? -1.4 : 1.4) });
      }
      bot.waypoints3D = wps;
      const dId = getDoorBetween(snap.myState.currentRoom, nextRoom, snap.mapId);
      if (dId) {
        bot.lastDoorCrossed = { doorId: dId, room: nextRoom };
      }
    }
    bot.nextMissionAtMs = nowMs + bot.rng.int(4_000, 8_000);
    return events;
  }

  private stepDiscussion(
    engine: MatchEngine,
    bot: BotRuntimeState,
    snap: ClientMatchSnapshot,
    difficulty: BotDifficulty,
    nowMs: number,
    flush: boolean,
    side?: BotSideChannel
  ): EngineDomainEvent[] {
    if (snap.myState.isContained) return [];
    if (bot.discussionRound !== snap.round) {
      bot.discussionRound = snap.round;
      bot.discussionStage = 0;
      bot.nextDiscussionAtMs = nowMs + bot.rng.int(1_200, 5_000);
    }
    if (bot.discussionStage >= 2) return [];
    if (!flush && nowMs < bot.nextDiscussionAtMs) return [];

    const events: EngineDomainEvent[] = [];
    const alreadyPinned = new Set(snap.pinnedClues.map((c) => c.clueId));
    const ownUnpinned = snap.myState.privateClues.filter((c) => !alreadyPinned.has(c.clueId));
    const activeOthers = snap.publicPlayers.filter(
      (p) => !p.isContained && p.playerId !== bot.botId
    );

    // Stage 0: Pin (or Saboteur Forge + Pin) a Clue Card + brief movement report
    if (bot.discussionStage === 0) {
      if (
        snap.myState.team === 'SABOTEUR' &&
        snap.myState.forgeCharges > 0 &&
        ownUnpinned.length > 0 &&
        activeOthers.length > 0 &&
        (bot.persona === 'AggroSab' || bot.rng.next() < (difficulty === 'SHARP' ? 0.55 : 0.7))
      ) {
        const card = ownUnpinned[0]!;
        const frameTarget = bot.rng.pick(activeOthers).playerId;
        bot.framedTargetId = frameTarget;
        const fRes = engine.forgeClue(
          bot.botId,
          card.clueId,
          'actor',
          frameTarget,
          nextActionId(bot, 'forge')
        );
        if (fRes.ok) {
          events.push(...fRes.events);
          const sRes = engine.shareClue(bot.botId, card.clueId, nextActionId(bot, 'share_f'));
          events.push(...sRes.events);
        }
      } else if (ownUnpinned.length > 0) {
        const preferred =
          bot.persona === 'LogicalCrew'
            ? ownUnpinned.find((c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE') ??
              ownUnpinned[0]!
            : ownUnpinned[0]!;
        const redact =
          snap.myState.team === 'SABOTEUR' && bot.rng.next() < 0.35
            ? ('timeWindow' as const)
            : undefined;
        const sRes = engine.shareClue(bot.botId, preferred.clueId, nextActionId(bot, 'share'), redact);
        events.push(...sRes.events);
      }

      if (bot.lastDoorCrossed) {
        side?.onTyping?.(bot.botId, 'is inspecting logs...', true);
        const chatRes = engine.sendChatMessage(
          bot.botId,
          `I crossed ${bot.lastDoorCrossed.doorId} into ${bot.lastDoorCrossed.room}.`,
          nextActionId(bot, 'chat_mv')
        );
        events.push(...chatRes.events);
        side?.onTyping?.(bot.botId, 'is inspecting logs...', false);
      }

      if (bot.rng.next() < 0.35) {
        side?.onEmote?.(bot.botId, snap.myState.team === 'SABOTEUR' ? 'THINK' : 'ALIBI');
      }

      bot.discussionStage = 1;
      bot.nextDiscussionAtMs = nowMs + bot.rng.int(2_500, 6_500);
      return events;
    }

    // Stage 1: Cross-reference, react VOUCH/DOUBT/CONTRADICTS, Analyst Audit, tactical chat
    const myAnchors = snap.myState.privateClues.filter(
      (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
    );
    let postedTacticalChat = false;

    for (const pinned of snap.pinnedClues) {
      if (pinned.provenance.sharedBy === bot.botId) continue;

      const contradicts = myAnchors.some((a) => cluesContradict(a, pinned));
      if (
        contradicts &&
        (bot.persona === 'LogicalCrew' ||
          bot.persona === 'WhistleblowerBot' ||
          snap.round >= 2)
      ) {
        const rRes = engine.reactToClue(
          bot.botId,
          pinned.clueId,
          'CONTRADICTS',
          nextActionId(bot, 'contra')
        );
        events.push(...rRes.events);

        // Sprint 10B: If the matching anchor is also pinned, draw a Red String link!
        const pinnedAnchor = snap.pinnedClues.find(
          (other) =>
            other.clueId !== pinned.clueId && cluesContradict(other, pinned)
        );
        if (pinnedAnchor) {
          const linkRes = engine.linkClues(
            bot.botId,
            pinnedAnchor.clueId,
            pinned.clueId,
            'CONTRADICTS',
            nextActionId(bot, 'link')
          );
          events.push(...linkRes.events);
        }
        if (!postedTacticalChat) {
          postedTacticalChat = true;
          const cRes = engine.sendChatMessage(
            bot.botId,
            `Pinned card by ${this.playerName(snap, pinned.provenance.sharedBy)} conflicts with my Verified log!`,
            nextActionId(bot, 'chat_contra'),
            'ACCUSE',
            pinned.provenance.sharedBy
          );
          events.push(...cRes.events);
          side?.onEmote?.(bot.botId, 'SUS');
        }
      }
    }

    if (snap.myState.role === 'ANALYST' && snap.pinnedClues.length > 0 && snap.round >= 2) {
      const targetClue =
        snap.pinnedClues.find(
          (c) =>
            !c.provenance.auditedStatus &&
            c.reactions.CONTRADICTS.length > 0 &&
            c.provenance.sharedBy !== bot.botId
        ) ??
        snap.pinnedClues.find(
          (c) =>
            !c.provenance.auditedStatus &&
            c.provenance.sharedBy !== undefined &&
            c.provenance.sharedBy !== 'CONTAINMENT_PING' &&
            c.provenance.sharedBy !== bot.botId
        );
      if (targetClue) {
        const aRes = engine.analystAudit(bot.botId, targetClue.clueId, nextActionId(bot, 'audit'));
        if (aRes.ok) {
          events.push(...aRes.events);
          const status = aRes.events[0]?.data?.status;
          const msg =
            status === 'EXPOSED_FORGERY'
              ? `I audited ${this.playerName(snap, targetClue.provenance.sharedBy)}'s card — it's a FORGERY!`
              : `I audited ${this.playerName(snap, targetClue.provenance.sharedBy)}'s card — confirmed TRUE.`;
          const cRes = engine.sendChatMessage(
            bot.botId,
            msg,
            nextActionId(bot, 'chat_audit'),
            status === 'EXPOSED_FORGERY' ? 'ACCUSE' : 'CALM',
            targetClue.provenance.sharedBy
          );
          events.push(...cRes.events);
          postedTacticalChat = true;
        }
      }
    }

    if (!postedTacticalChat) {
      if (bot.lastRoomMateName && snap.myState.team !== 'SABOTEUR' && bot.rng.next() < 0.6) {
        const cRes = engine.sendChatMessage(
          bot.botId,
          `Vouching for ${bot.lastRoomMateName.name}, we were in ${bot.lastRoomMateName.room} together.`,
          nextActionId(bot, 'chat_vouch'),
          'CALM'
        );
        events.push(...cRes.events);
      } else if (snap.pinnedClues.length > 0 && bot.rng.next() < 0.55) {
        const targetCard = bot.rng.pick(snap.pinnedClues);
        const rx = snap.myState.team === 'SABOTEUR' ? 'DOUBT' : 'VOUCH';
        const rRes = engine.reactToClue(bot.botId, targetCard.clueId, rx, nextActionId(bot, 'rx'));
        events.push(...rRes.events);
        const botMood =
          snap.myState.team === 'SABOTEUR'
            ? 'SMUG'
            : snap.lastVoteResolution?.outcome === 'CONTAINED'
            ? 'SHOCKED'
            : 'CALM';
        const cRes = engine.sendChatMessage(
          bot.botId,
          snap.round === 1
            ? 'Skipping — not enough proof yet.'
            : `Keeping an eye on ${this.playerName(snap, targetCard.provenance.sharedBy)}.`,
          nextActionId(bot, 'chat_gen'),
          botMood,
          targetCard.provenance.sharedBy
        );
        events.push(...cRes.events);
      }
    }

    bot.discussionStage = 2;
    return events;
  }

  private stepVoting(
    engine: MatchEngine,
    bot: BotRuntimeState,
    snap: ClientMatchSnapshot,
    difficulty: BotDifficulty,
    nowMs: number,
    flush: boolean,
    side?: BotSideChannel
  ): EngineDomainEvent[] {
    if (snap.myState.isContained || bot.votedInRound === snap.round) return [];
    if (bot.votingRound !== snap.round) {
      bot.votingRound = snap.round;
      bot.voteAtMs = nowMs + bot.rng.int(3_500, 9_000);
    }
    if (!flush && nowMs < bot.voteAtMs) return [];

    const events: EngineDomainEvent[] = [];
    const activeOthers = snap.publicPlayers.filter(
      (p) => !p.isContained && p.playerId !== bot.botId
    );

    if (snap.myState.role === 'MEDIC' && snap.round >= 2 && activeOthers.length > 0 && bot.rng.next() < 0.6) {
      const shieldTarget = bot.rng.next() < 0.45 ? bot.botId : bot.rng.pick(activeOthers).playerId;
      const sRes = engine.setMedicShield(bot.botId, shieldTarget, nextActionId(bot, 'shield'));
      if (sRes.ok) events.push(...sRes.events);
    }

    let voteTarget: string | 'SKIP' = 'SKIP';
    if (activeOthers.length > 0) {
      if (snap.myState.team === 'SABOTEUR') {
        voteTarget =
          bot.framedTargetId && activeOthers.some((p) => p.playerId === bot.framedTargetId)
            ? bot.framedTargetId
            : snap.round === 1 && bot.persona === 'StealthSab'
            ? 'SKIP'
            : bot.rng.pick(activeOthers).playerId;
      } else {
        const scores = this.buildSuspicion(snap, bot, difficulty);
        let bestId: string | null = null;
        let bestScore = -Infinity;
        for (const [pid, sc] of scores.entries()) {
          if (sc > bestScore) {
            bestScore = sc;
            bestId = pid;
          }
        }
        if (snap.round === 1 && bestScore < 3.0) {
          voteTarget = 'SKIP';
        } else if (bestId && bestScore > 0) {
          voteTarget = bestId;
        } else {
          voteTarget = snap.round === 3 ? bot.rng.pick(activeOthers).playerId : 'SKIP';
        }
      }
    }

    const vRes = engine.castVote(bot.botId, voteTarget, nextActionId(bot, 'vote'));
    if (vRes.ok) {
      bot.votedInRound = snap.round;
      events.push(...vRes.events);
    }
    return events;
  }
}
