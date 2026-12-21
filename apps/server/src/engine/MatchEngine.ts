import {
  ARENA_PHYSICS,
  AVATAR_COLORS,
  AVATAR_IDS,
  DEFAULT_CUSTOM_RULES,
  ROLE_TO_TEAM,
  areRoomsAdjacent,
  getDoorBetween,
  getMapLayout3D,
  getMapTopology,
  getNearestDoorId3D,
  getRoomAtPosition3D,
  resolveSlidePosition3D,
  type ArenaPlayerPosition,
  type ChaosPreset,
  type ClientMatchSnapshot,
  type ClueCard,
  type ClueLink,
  type ClueReaction,
  type CustomMatchRules,
  type DataShard3D,
  type DialogueMood,
  type GroundTruthEvent,
  type GroundTruthEventType,
  type MapId,
  type Phase,
  type RoomId,
  type SabotageKind,
  type ServerClueRecord,
  type TechDoorLogEntry,
  type TruthTimelinePayload,
} from '@deception/shared';
import { EvidenceEngine } from './EvidenceEngine.js';
import { buildTruthTimeline, projectForPlayer, sanitizeClueCard } from './Projection.js';
import { SeededRng } from './rng.js';
import {
  DEFAULT_BALANCE_CONFIG,
  SPEED_RUN_PHASE_DURATIONS,
  getRoleAllocation,
  type BalanceConfig,
  type EngineCommandResult,
  type EngineDomainEvent,
  type PlayerLobbyInput,
  type ServerMatchState,
  type ServerPlayerState,
  type VoteResolutionSummary,
} from './types.js';

const MAX_PROCESSED_ACTIONS = 2048;

export interface MatchEngineOptions {
  matchId: string;
  players: PlayerLobbyInput[];
  seed?: number;
  preset?: ChaosPreset;
  mapId?: MapId;
  wildcardsEnabled?: boolean;
  customRules?: Partial<CustomMatchRules>;
  startTimeMs?: number;
  config?: Partial<BalanceConfig>;
  /** Optional explicit role map for deterministic unit testing. */
  forcedRoles?: Record<string, ServerPlayerState['role']>;
}

/**
 * Pure, transport-agnostic authoritative MatchEngine implementing the
 * 3-round escalating FSM from DECEPTION v2.0 Blueprint.
 * Zero timers, zero sockets, zero Express dependencies.
 */
export class MatchEngine {
  private readonly rng: SeededRng;
  private readonly config: BalanceConfig;
  private readonly evidenceEngine: EvidenceEngine;
  private readonly state: ServerMatchState;
  private eventSeq = 0;

  constructor(options: MatchEngineOptions) {
    if (options.players.length < 4 || options.players.length > 8) {
      throw new Error(
        `MatchEngine requires 4-8 players (received ${options.players.length})`
      );
    }

    const seed = options.seed ?? 1337;
    const preset: ChaosPreset = options.preset ?? 'STANDARD';
    const baseDurations =
      preset === 'SPEED_RUN'
        ? SPEED_RUN_PHASE_DURATIONS
        : DEFAULT_BALANCE_CONFIG.phaseDurations;

    const customRules: CustomMatchRules = {
      ...DEFAULT_CUSTOM_RULES,
      ...options.customRules,
    };

    const customPhaseDurations = options.customRules
      ? {
          missionMs: customRules.missionDurationSec * 1000,
          discussionMs: customRules.discussionDurationSec * 1000,
          votingMs: customRules.votingDurationSec * 1000,
        }
      : {};

    this.config = {
      ...DEFAULT_BALANCE_CONFIG,
      ...options.config,
      maxForgeCharges: Math.max(
        DEFAULT_BALANCE_CONFIG.maxForgeCharges,
        customRules.forgeChargesPerSaboteur
      ),
      sabotageCosts: {
        ...DEFAULT_BALANCE_CONFIG.sabotageCosts,
        ...options.config?.sabotageCosts,
      },
      sabotageDurationsMs: {
        ...DEFAULT_BALANCE_CONFIG.sabotageDurationsMs,
        ...options.config?.sabotageDurationsMs,
      },
      phaseDurations: {
        ...baseDurations,
        ...customPhaseDurations,
        ...options.config?.phaseDurations,
      },
    };

    this.rng = new SeededRng(seed);
    this.evidenceEngine = new EvidenceEngine(this.rng, this.config);

    const startTimeMs = options.startTimeMs ?? 0;
    const wildcardsEnabled = options.wildcardsEnabled ?? false;
    const allocation = getRoleAllocation(options.players.length, wildcardsEnabled);
    const shuffledRoles = this.rng.shuffle(allocation.roles);

    const players = new Map<string, ServerPlayerState>();
    const playerOrder: string[] = [];
    const privateClueIdsByPlayer = new Map<string, string[]>();

    const mapId: MapId = options.mapId ?? 'LAST_FACILITY';
    const topology = getMapTopology(mapId);
    const layout3d = getMapLayout3D(mapId);
    const allMissionIds = topology.allMissionIds;

    options.players.forEach((p, idx) => {
      const role = options.forcedRoles?.[p.playerId] ?? shuffledRoles[idx]!;
      const team = ROLE_TO_TEAM[role];
      const assignedMissions = this.rng.shuffle(allMissionIds).slice(0, 3);
      const startRoom: RoomId =
        idx % 2 === 0 ? 'HUB' : this.rng.pick(topology.nodes);
      const roomCenter = layout3d.rooms[startRoom]?.center ?? { x: 0, z: 0 };
      const angle = (idx / options.players.length) * Math.PI * 2;
      const spawnOffset = 1.4;

      players.set(p.playerId, {
        playerId: p.playerId,
        displayName: p.displayName,
        avatarId: p.avatarId ?? AVATAR_IDS[idx % AVATAR_IDS.length]!,
        avatarColor: p.avatarColor ?? AVATAR_COLORS[idx % AVATAR_COLORS.length]!,
        headgear: p.headgear ?? 'NONE',
        visorTint: p.visorTint ?? 'CYAN',
        pet: p.pet ?? 'NONE',
        role,
        team,
        isConnected: true,
        isContained: false,
        currentRoom: startRoom,
        transitTargetRoom: null,
        transitEndsAtMs: null,
        diagnosticPingAvailable: false,
        emergencyMeetingUsed: false,
        ventCooldownEndsAtMs: 0,
        forgeCharges: 0,
        assignedMissionIds: assignedMissions,
        completedMissionIds: [],
        whisperUsedThisRound: false,
        whisperTargetsAvailable: [],
        medicShieldUsed: false,
        analystAuditUsed: false,
        securityChosenDoor: null,
        exposedForgeriesCount: 0,
        posX: roomCenter.x + Math.cos(angle) * spawnOffset,
        posZ: roomCenter.z + Math.sin(angle) * spawnOffset,
        yaw: 0,
        moving: false,
        lastPosUpdateMs: startTimeMs,
      });
      playerOrder.push(p.playerId);
      privateClueIdsByPlayer.set(p.playerId, []);
    });

    this.state = {
      matchId: options.matchId,
      seq: 0,
      seed,
      preset,
      mapId,
      wildcardsEnabled,
      customRules,
      round: 0,
      maxRounds: 3,
      phase: 'LOBBY',
      startedAtMs: startTimeMs,
      nowMs: startTimeMs,
      phaseEndsAtMs: startTimeMs,
      facilityProgress: 0,
      missionsCompletedTotal: 0,
      missionsTargetTotal: this.config.missionTargetOverride ?? allocation.missionsTarget,
      // Single-Saboteur Compact modes (4-5p) start with boosted Disruption Energy for parity
      disruptionEnergy:
        options.players.length <= 5
          ? Math.min(this.config.maxDisruptionEnergy, this.config.initialDisruptionEnergy + 20)
          : this.config.initialDisruptionEnergy,
      players,
      playerOrder,
      activeSabotages: [],
      activeShards: [],
      activeCctvByPlayer: new Map(),
      timestampDriftOffsetsMs: {},
      groundTruthLog: [],
      serverClues: new Map(),
      privateClueIdsByPlayer,
      pinnedClueIds: [],
      clueLinks: [],
      scapegoatContainedWinnerId: null,
      votesByRound: new Map(),
      lastVoteResolution: null,
      voteResolutions: [],
      medicShieldTargetThisRound: null,
      coLocationMs: new Map(),
      processedActionIds: new Set(),
      processedActionQueue: [],
      chatLog: [],
      whisperLog: [],
      solvabilityStats: {
        totalForgeries: 0,
        totalDrifts: 0,
        anchorsEnsured: 0,
        violations: 0,
      },
      winningTeam: null,
      winReason: null,
      endedAtMs: null,
    };
  }

  private bumpSeq(): number {
    this.state.seq += 1;
    return this.state.seq;
  }

  private recordGroundTruth(
    type: GroundTruthEventType,
    actorId: string,
    roomId?: RoomId,
    doorId?: string,
    meta: Record<string, unknown> = {}
  ): GroundTruthEvent {
    this.eventSeq += 1;
    const ev: GroundTruthEvent = {
      seq: this.bumpSeq(),
      eventId: `gt_${this.eventSeq}`,
      round: this.state.round,
      timestampMs: this.state.nowMs,
      type,
      actorId,
      meta,
    };
    if (roomId !== undefined) ev.roomId = roomId;
    if (doorId !== undefined) ev.doorId = doorId;
    this.state.groundTruthLog.push(ev);
    return ev;
  }

  private makeDomainEvent(
    type: EngineDomainEvent['type'],
    message?: string,
    data?: Record<string, unknown>
  ): EngineDomainEvent {
    const ev: EngineDomainEvent = {
      type,
      seq: this.state.seq,
      round: this.state.round,
      timestampMs: this.state.nowMs,
    };
    if (message !== undefined) ev.message = message;
    if (data !== undefined) ev.data = data;
    return ev;
  }

  private fail(code: string, message: string): EngineCommandResult {
    return { ok: false, errorCode: code, errorMessage: message, events: [] };
  }

  /**
   * Per-match LRU idempotency check (Directive #5).
   * Returns true if this clientActionId was already processed.
   */
  private checkAndMarkActionId(clientActionId: string): boolean {
    if (this.state.processedActionIds.has(clientActionId)) {
      return true;
    }
    this.state.processedActionIds.add(clientActionId);
    this.state.processedActionQueue.push(clientActionId);
    if (this.state.processedActionQueue.length > MAX_PROCESSED_ACTIONS) {
      const oldest = this.state.processedActionQueue.shift()!;
      this.state.processedActionIds.delete(oldest);
    }
    return false;
  }

  private isRoomLocked(roomId: RoomId): boolean {
    return this.state.activeSabotages.some(
      (sab) =>
        sab.kind === 'BULKHEAD_LOCK' &&
        sab.targetRoom === roomId &&
        sab.endsAtMs > this.state.nowMs
    );
  }

  private getPhaseDurationMs(phase: Phase): number {
    switch (phase) {
      case 'BRIEFING':
        return this.config.phaseDurations.briefingMs;
      case 'MISSION':
        return this.config.phaseDurations.missionMs;
      case 'EVIDENCE':
        return this.config.phaseDurations.evidenceMs;
      case 'DISCUSSION':
        return this.config.phaseDurations.discussionMs;
      case 'VOTING':
        return this.config.phaseDurations.votingMs;
      case 'RESOLUTION':
        return this.config.phaseDurations.resolutionMs;
      default:
        return 0;
    }
  }

  private transitionTo(phase: Phase, events: EngineDomainEvent[]): void {
    this.state.phase = phase;
    this.bumpSeq();
    const duration = this.getPhaseDurationMs(phase);
    this.state.phaseEndsAtMs = this.state.nowMs + duration;

    if (phase !== 'MISSION') {
      this.state.activeCctvByPlayer.clear();
    }

    if (phase === 'BRIEFING') {
      this.state.round = 1;
    } else if (phase === 'MISSION') {
      this.state.medicShieldTargetThisRound = null;
      this.state.lastVoteResolution = null;
      this.state.coLocationMs.clear();
      this.state.activeShards = [];
      this.state.activeSabotages = this.state.activeSabotages.filter(
        (s) => s.endsAtMs > this.state.nowMs
      );
      for (const pid of this.state.playerOrder) {
        const p = this.state.players.get(pid)!;
        p.whisperUsedThisRound = false;
        p.whisperTargetsAvailable = [];
        p.transitTargetRoom = null;
        p.transitEndsAtMs = null;
        if (p.isContained) {
          p.diagnosticPingAvailable = true;
        }
        // Round 2+ grants Saboteurs Forge Charges per custom rules
        if (p.team === 'SABOTEUR' && !p.isContained && this.state.round >= this.config.forgeUnlockRound) {
          p.forgeCharges = Math.min(
            this.config.maxForgeCharges,
            p.forgeCharges + this.state.customRules.forgeChargesPerSaboteur
          );
        }
      }
    } else if (phase === 'EVIDENCE') {
      // Snap any in-flight transits to completion before generating telemetry
      for (const pid of this.state.playerOrder) {
        const p = this.state.players.get(pid)!;
        if (p.transitTargetRoom) {
          const from = p.currentRoom;
          const to = p.transitTargetRoom;
          const doorId = getDoorBetween(from, to, this.state.mapId) ?? undefined;
          p.currentRoom = to;
          p.transitTargetRoom = null;
          p.transitEndsAtMs = null;
          this.recordGroundTruth('TRANSIT', pid, to, doorId, { from, to, forcedAtPhaseEnd: true });
        }
      }
      const clues = this.evidenceEngine.generateRoundEvidence(this.state);
      events.push(
        this.makeDomainEvent('CLUE_ISSUED', `Issued ${clues.length} clues for Round ${this.state.round}`, {
          count: clues.length,
        })
      );
    } else if (phase === 'VOTING') {
      if (!this.state.votesByRound.has(this.state.round)) {
        this.state.votesByRound.set(this.state.round, new Map());
      }
    } else if (phase === 'ENDED') {
      this.state.endedAtMs = this.state.nowMs;
      events.push(
        this.makeDomainEvent('MATCH_ENDED', this.state.winReason ?? 'ENDED', {
          winningTeam: this.state.winningTeam,
          winReason: this.state.winReason,
        })
      );
      return;
    }

    events.push(
      this.makeDomainEvent('PHASE_CHANGED', `Entered ${phase}`, {
        phase,
        round: this.state.round,
        endsAtMs: this.state.phaseEndsAtMs,
      })
    );
  }

  private endMatch(
    winningTeam: ServerMatchState['winningTeam'],
    winReason: string,
    events: EngineDomainEvent[]
  ): void {
    this.state.winningTeam = winningTeam;
    this.state.winReason = winReason;
    this.transitionTo('ENDED', events);
  }

  private checkWinConditions(
    isEndOfResolution: boolean,
    events: EngineDomainEvent[]
  ): boolean {
    if (this.state.phase === 'ENDED') return true;

    let activeCrew = 0;
    let activeSaboteurs = 0;
    let whistleblowerWinner: ServerPlayerState | null = null;

    for (const pid of this.state.playerOrder) {
      const p = this.state.players.get(pid)!;
      if (p.isContained) continue;
      if (p.team === 'CREW') activeCrew += 1;
      if (p.team === 'SABOTEUR') activeSaboteurs += 1;
      if (p.role === 'WHISTLEBLOWER' && p.exposedForgeriesCount >= 2) {
        whistleblowerWinner = p;
      }
    }

    // Neutral Whistleblower win blocks Saboteur win if triggered first (Section 4)
    if (whistleblowerWinner && (isEndOfResolution || activeSaboteurs === 0 || activeSaboteurs >= activeCrew)) {
      this.endMatch('NEUTRAL', 'WHISTLEBLOWER_EXPOSED_FORGERIES', events);
      return true;
    }

    // Neutral Scapegoat solo win if voted into Containment during Voting
    if (isEndOfResolution && this.state.scapegoatContainedWinnerId) {
      this.endMatch('NEUTRAL', 'SCAPEGOAT_CONTAINED', events);
      return true;
    }

    if (activeSaboteurs === 0) {
      this.endMatch('CREW', 'ALL_SABOTEURS_CONTAINED', events);
      return true;
    }

    if (this.state.facilityProgress >= 100) {
      this.endMatch('CREW', 'MISSIONS_COMPLETED', events);
      return true;
    }

    if (activeSaboteurs >= activeCrew) {
      this.endMatch('SABOTEUR', 'SABOTEURS_OUTNUMBER_CREW', events);
      return true;
    }

    if (isEndOfResolution && this.state.round >= this.state.maxRounds) {
      this.endMatch('SABOTEUR', 'TIMER_EXPIRED', events);
      return true;
    }

    return false;
  }

  private resolveVotes(events: EngineDomainEvent[]): VoteResolutionSummary {
    const roundVotes = this.state.votesByRound.get(this.state.round) ?? new Map();
    const tallies: Record<string, number> = {};
    let skipCount = 0;

    for (const [, targetId] of roundVotes.entries()) {
      if (targetId === 'SKIP') {
        skipCount += 1;
        tallies['SKIP'] = skipCount;
      } else {
        tallies[targetId] = (tallies[targetId] ?? 0) + 1;
      }
    }

    // Find top player vote-getter and check ties
    let topPlayerId: string | null = null;
    let topPlayerVotes = 0;
    let tiedTop = false;

    for (const [targetId, count] of Object.entries(tallies)) {
      if (targetId === 'SKIP') continue;
      if (count > topPlayerVotes) {
        topPlayerVotes = count;
        topPlayerId = targetId;
        tiedTop = false;
      } else if (count === topPlayerVotes && count > 0) {
        tiedTop = true;
      }
    }

    let summary: VoteResolutionSummary;

    if (topPlayerId === null || skipCount > topPlayerVotes) {
      summary = {
        round: this.state.round,
        tallies,
        topTargetId: skipCount > 0 ? 'SKIP' : null,
        containedPlayerId: null,
        outcome: 'SKIP_PLURALITY',
      };
    } else if (tiedTop || skipCount === topPlayerVotes) {
      // Locked Blueprint Rule: Ties result in NO CONTAINMENT.
      summary = {
        round: this.state.round,
        tallies,
        topTargetId: null,
        containedPlayerId: null,
        outcome: 'TIE_SKIP',
        alertMessage: 'Vote tied. No player Contained.',
      };
      events.push(
        this.makeDomainEvent('PUBLIC_ALERT', 'Vote tied. No player Contained.', {
          round: this.state.round,
        })
      );
    } else if (this.state.medicShieldTargetThisRound === topPlayerId) {
      // Locked Blueprint Rule: Medic Shield overrides Containment!
      const medic = [...this.state.players.values()].find((p) => p.role === 'MEDIC');
      if (medic) {
        medic.medicShieldUsed = true;
      }
      this.state.medicShieldTargetThisRound = null;
      summary = {
        round: this.state.round,
        tallies,
        topTargetId: topPlayerId,
        containedPlayerId: null,
        outcome: 'MEDIC_SHIELD_OVERRIDE',
        alertMessage: 'Containment Override Detected.',
      };
      events.push(
        this.makeDomainEvent('PUBLIC_ALERT', 'Containment Override Detected.', {
          shieldedPlayerId: topPlayerId,
        })
      );
    } else {
      const target = this.state.players.get(topPlayerId)!;
      target.isContained = true;
      target.diagnosticPingAvailable = true;
      if (target.role === 'SCAPEGOAT') {
        this.state.scapegoatContainedWinnerId = target.playerId;
      }
      this.recordGroundTruth('CONTAINED', topPlayerId, target.currentRoom, undefined, {
        round: this.state.round,
        votes: topPlayerVotes,
      });
      summary = {
        round: this.state.round,
        tallies,
        topTargetId: topPlayerId,
        containedPlayerId: topPlayerId,
        outcome: 'CONTAINED',
      };
      events.push(
        this.makeDomainEvent('PLAYER_CONTAINED', `${target.displayName} moved to Containment.`, {
          playerId: topPlayerId,
          votes: topPlayerVotes,
        })
      );
    }

    this.state.lastVoteResolution = summary;
    this.state.voteResolutions.push(summary);
    events.push(this.makeDomainEvent('VOTE_RESOLVED', summary.outcome, { ...summary }));
    return summary;
  }

  public startMatch(): EngineCommandResult {
    if (this.state.phase !== 'LOBBY') {
      return this.fail('INVALID_PHASE', `Cannot start match from ${this.state.phase}`);
    }
    const events: EngineDomainEvent[] = [];
    this.state.startedAtMs = this.state.nowMs;
    this.transitionTo('BRIEFING', events);
    return { ok: true, events };
  }

  /**
   * Advances simulation clock to `targetNowMs`, completing transits, ticking
   * proximity meets & disruption energy, expiring sabotages, and transitioning
   * phases deterministically.
   */
  public tick(targetNowMs: number): EngineDomainEvent[] {
    if (targetNowMs < this.state.nowMs) return [];
    const events: EngineDomainEvent[] = [];
    const deltaMs = targetNowMs - this.state.nowMs;

    if (this.state.phase === 'ENDED' || this.state.phase === 'LOBBY') {
      this.state.nowMs = targetNowMs;
      return events;
    }

    // Regenerate Saboteur Disruption Energy & track co-location during MISSION
    if (this.state.phase === 'MISSION' && deltaMs > 0) {
      this.state.disruptionEnergy = Math.min(
        this.config.maxDisruptionEnergy,
        this.state.disruptionEnergy +
          (deltaMs / 1000) * this.config.disruptionEnergyRegenPerSec
      );

      // Update co-location timers in 500ms-accurate single step
      for (let i = 0; i < this.state.playerOrder.length; i++) {
        const a = this.state.players.get(this.state.playerOrder[i]!)!;
        if (a.isContained || a.transitTargetRoom !== null) continue;
        for (let j = i + 1; j < this.state.playerOrder.length; j++) {
          const b = this.state.players.get(this.state.playerOrder[j]!)!;
          if (b.isContained || b.transitTargetRoom !== null) continue;
          if (a.currentRoom !== b.currentRoom) continue;

          const key = a.playerId < b.playerId
            ? `${a.playerId}|${b.playerId}`
            : `${b.playerId}|${a.playerId}`;
          const nextMs = (this.state.coLocationMs.get(key) ?? 0) + deltaMs;
          this.state.coLocationMs.set(key, nextMs);

          const topology = getMapTopology(this.state.mapId);
          if (nextMs >= topology.proximityMeetThresholdMs) {
            if (!a.whisperTargetsAvailable.includes(b.playerId)) {
              a.whisperTargetsAvailable.push(b.playerId);
            }
            if (!b.whisperTargetsAvailable.includes(a.playerId)) {
              b.whisperTargetsAvailable.push(a.playerId);
            }
          }
        }
      }
    }

    this.state.nowMs = targetNowMs;

    // Complete finished transits
    for (const pid of this.state.playerOrder) {
      const p = this.state.players.get(pid)!;
      if (p.transitTargetRoom !== null && p.transitEndsAtMs !== null && this.state.nowMs >= p.transitEndsAtMs) {
        const from = p.currentRoom;
        const to = p.transitTargetRoom;
        const doorId = getDoorBetween(from, to, this.state.mapId) ?? undefined;
        p.currentRoom = to;
        p.transitTargetRoom = null;
        p.transitEndsAtMs = null;
        // Keep 3D coords synced when moving via 2D map fallback or sim-bot
        const destCenter = getMapLayout3D(this.state.mapId).rooms[to]?.center ?? { x: 0, z: 0 };
        p.posX = destCenter.x;
        p.posZ = destCenter.z;
        p.moving = false;
        const ev = this.recordGroundTruth('TRANSIT', pid, to, doorId, { from, to });
        events.push(
          this.makeDomainEvent('TRANSIT_COMPLETED', `${p.displayName} arrived at ${to}`, {
            playerId: pid,
            from,
            to,
            doorId,
            eventId: ev.eventId,
          })
        );
      }
    }

    // Expire sabotages (keep TIMESTAMP_DRIFT until calibrated or round resets)
    this.state.activeSabotages = this.state.activeSabotages.filter(
      (s) => s.endsAtMs > this.state.nowMs
    );

    // Phase deadline transitions
    while ((this.state.phase as Phase) !== 'ENDED' && this.state.nowMs >= this.state.phaseEndsAtMs) {
      switch (this.state.phase) {
        case 'BRIEFING':
          this.transitionTo('MISSION', events);
          break;
        case 'MISSION':
          this.transitionTo('EVIDENCE', events);
          break;
        case 'EVIDENCE':
          this.transitionTo('DISCUSSION', events);
          break;
        case 'DISCUSSION':
          this.transitionTo('VOTING', events);
          break;
        case 'VOTING':
          this.resolveVotes(events);
          this.transitionTo('RESOLUTION', events);
          break;
        case 'RESOLUTION': {
          const ended = this.checkWinConditions(true, events);
          if (!ended) {
            this.state.round += 1;
            this.state.timestampDriftOffsetsMs = {};
            this.transitionTo('MISSION', events);
          }
          break;
        }
        default:
          break;
      }
    }

    return events;
  }

  public advanceTime(deltaMs: number): EngineDomainEvent[] {
    return this.tick(this.state.nowMs + Math.max(0, deltaMs));
  }

  /**
   * Immediately skips the remaining Discussion timer into Voting (used when all
   * active human players tap "Ready to Vote").
   */
  public fastForwardToVoting(): EngineDomainEvent[] {
    if (this.state.phase !== 'DISCUSSION') return [];
    const events: EngineDomainEvent[] = [];
    this.transitionTo('VOTING', events);
    return events;
  }

  /**
   * Authoritative 3D walking step during MISSION.
   * - Clamps maximum speed against ARENA_PHYSICS.maxSpeedUnitsPerSec (anti-speed-hack).
   * - Blocks walking through walls or sealed BULKHEAD_LOCK laser doors.
   * - Automatically updates currentRoom & logs the exact GroundTruthEvent TRANSIT
   *   when crossing Sensor Doors D1–D8 into a new room!
   */
  public movePosition3D(
    playerId: string,
    targetX: number,
    targetZ: number,
    yaw: number,
    moving: boolean,
    nowMs = this.state.nowMs
  ): {
    accepted: boolean;
    x: number;
    z: number;
    roomId: RoomId;
    events: EngineDomainEvent[];
  } {
    const player = this.state.players.get(playerId);
    if (!player) {
      return { accepted: false, x: 0, z: 0, roomId: 'HUB', events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return {
        accepted: false,
        x: player.posX,
        z: player.posZ,
        roomId: player.currentRoom,
        events: [],
      };
    }

    const dtSec = Math.max(
      0.016,
      Math.min(0.5, (nowMs - player.lastPosUpdateMs) / 1000)
    );
    const maxStep =
      ARENA_PHYSICS.maxSpeedUnitsPerSec *
      this.state.customRules.walkSpeedMultiplier *
      dtSec *
      1.15;

    const dx = targetX - player.posX;
    const dz = targetZ - player.posZ;
    const dist = Math.hypot(dx, dz);
    let clampedX = targetX;
    let clampedZ = targetZ;
    if (dist > maxStep && dist > 0.0001) {
      const ratio = maxStep / dist;
      clampedX = player.posX + dx * ratio;
      clampedZ = player.posZ + dz * ratio;
    }

    // Active BULKHEAD_LOCK rooms seal their connected doors
    const lockedRooms = new Set<RoomId>();
    for (const sab of this.state.activeSabotages) {
      if (sab.kind === 'BULKHEAD_LOCK' && sab.targetRoom && sab.endsAtMs > nowMs) {
        lockedRooms.add(sab.targetRoom);
      }
    }

    const resolved = resolveSlidePosition3D(
      player.posX,
      player.posZ,
      clampedX,
      clampedZ,
      lockedRooms,
      this.state.mapId
    );

    player.posX = resolved.x;
    player.posZ = resolved.z;
    player.yaw = yaw;
    player.moving = moving && !resolved.blocked;
    player.lastPosUpdateMs = nowMs;

    const events: EngineDomainEvent[] = [];
    const enteredRoom = getRoomAtPosition3D(player.posX, player.posZ, this.state.mapId);
    if (enteredRoom && enteredRoom !== player.currentRoom) {
      const fromRoom = player.currentRoom;
      player.currentRoom = enteredRoom;
      const doorId =
        getDoorBetween(fromRoom, enteredRoom, this.state.mapId) ??
        getNearestDoorId3D(player.posX, player.posZ, this.state.mapId) ??
        undefined;
      const ev = this.recordGroundTruth('TRANSIT', playerId, enteredRoom, doorId, {
        from: fromRoom,
        to: enteredRoom,
        source: '3D_WALK',
      });
      events.push(
        this.makeDomainEvent(
          'TRANSIT_COMPLETED',
          `${player.displayName} crossed ${doorId ?? 'door'} into ${enteredRoom}`,
          {
            playerId,
            from: fromRoom,
            to: enteredRoom,
            doorId,
            eventId: ev.eventId,
          }
        )
      );
    }

    return {
      accepted: true,
      x: player.posX,
      z: player.posZ,
      roomId: player.currentRoom,
      events,
    };
  }

  /**
   * Zero-Leak Vision Culling for 'arena:positions'.
   * Only returns players inside the viewer's vision radius (shrunk ~45% during
   * SENSOR_BLACKOUT). Never includes hidden roles, teams, or out-of-range players!
   */
  public getVisiblePositionsForPlayer(viewerId: string): ArenaPlayerPosition[] {
    const viewer = this.state.players.get(viewerId);
    if (!viewer) return [];

    const blackout = this.state.activeSabotages.some(
      (s) => s.kind === 'SENSOR_BLACKOUT' && s.endsAtMs > this.state.nowMs
    );
    const watchedCamRoom = this.state.activeCctvByPlayer.get(viewerId) ?? null;
    const baseRadius = blackout
      ? ARENA_PHYSICS.blackoutVisionRadius
      : ARENA_PHYSICS.normalVisionRadius;
    const radius =
      this.state.preset === 'GLASS_HOUSE'
        ? 999
        : baseRadius * this.state.customRules.visionScale;
    const radiusSq = radius * radius;

    const visible: ArenaPlayerPosition[] = [];
    for (const pid of this.state.playerOrder) {
      const p = this.state.players.get(pid)!;
      if (pid !== viewerId) {
        const dx = p.posX - viewer.posX;
        const dz = p.posZ - viewer.posZ;
        const inNormalVision = dx * dx + dz * dz <= radiusSq;
        const inWatchedCam =
          watchedCamRoom !== null &&
          !blackout &&
          p.currentRoom === watchedCamRoom;
        if (!inNormalVision && !inWatchedCam) {
          continue;
        }
      }
      visible.push({
        playerId: p.playerId,
        displayName: p.displayName,
        x: p.posX,
        z: p.posZ,
        yaw: p.yaw,
        moving: p.moving,
        roomId: p.currentRoom,
        avatarColor: p.avatarColor,
        avatar: p.avatarId,
        headgear: p.headgear,
        visorTint: p.visorTint,
        pet: p.pet,
        isContained: p.isContained,
      });
    }
    return visible;
  }

  public move(
    playerId: string,
    targetRoom: RoomId,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', `Cannot move during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot move');
    if (player.transitEndsAtMs !== null && this.state.nowMs < player.transitEndsAtMs) {
      return this.fail('IN_TRANSIT', 'Player is already in transit');
    }
    if (player.currentRoom === targetRoom) {
      return this.fail('SAME_ROOM', 'Already in target room');
    }
    if (!areRoomsAdjacent(player.currentRoom, targetRoom, this.state.mapId)) {
      return this.fail(
        'NOT_ADJACENT',
        `Room ${targetRoom} is not adjacent to ${player.currentRoom}`
      );
    }
    if (this.isRoomLocked(player.currentRoom) || this.isRoomLocked(targetRoom)) {
      return this.fail('BULKHEAD_LOCKED', 'Corridor sealed by Bulkhead Lock');
    }

    player.transitTargetRoom = targetRoom;
    player.transitEndsAtMs = this.state.nowMs + getMapTopology(this.state.mapId).transitDurationMs;
    this.bumpSeq();

    return {
      ok: true,
      events: [
        this.makeDomainEvent(
          'TRANSIT_STARTED',
          `${player.displayName} moving to ${targetRoom}`,
          {
            playerId,
            from: player.currentRoom,
            to: targetRoom,
            endsAtMs: player.transitEndsAtMs,
          }
        ),
      ],
    };
  }

  public submitTask(
    playerId: string,
    missionId: string,
    solutionHash: string,
    elapsedMs: number,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', `Cannot submit tasks during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot run missions');
    if (!solutionHash || solutionHash.trim().length === 0) {
      return this.fail('INVALID_SOLUTION', 'Missing mission solution hash');
    }
    // Engineer gets 20% faster repair threshold
    const minRequired =
      player.role === 'ENGINEER'
        ? Math.floor(this.config.minHumanTaskTimeMs * 0.8)
        : this.config.minHumanTaskTimeMs;
    if (elapsedMs < minRequired) {
      return this.fail(
        'TOO_FAST',
        `Elapsed time ${elapsedMs}ms below minimum human threshold ${minRequired}ms`
      );
    }
    if (player.completedMissionIds.includes(missionId)) {
      return this.fail('ALREADY_COMPLETED', 'Mission already completed');
    }

    const events: EngineDomainEvent[] = [];

    // Saboteurs and Neutrals can submit tasks that do NOT advance Crew facility progress
    if (player.team !== 'CREW') {
      player.completedMissionIds.push(missionId);
      this.recordGroundTruth('TASK_COMPLETE', playerId, player.currentRoom, undefined, {
        missionId,
        faked: player.team === 'SABOTEUR',
        elapsedMs,
      });
      events.push(
        this.makeDomainEvent('TASK_COMPLETED', 'Task submitted', {
          playerId,
          missionId,
          facilityProgress: Math.round(this.state.facilityProgress),
        })
      );
      return { ok: true, events };
    }

    // Special Engineer hook: Clock Calibration in CONTROL clears TIMESTAMP_DRIFT
    if (missionId === 'CONTROL_CLOCK_CALIBRATION' && player.currentRoom === 'CONTROL') {
      this.state.timestampDriftOffsetsMs = {};
      events.push(
        this.makeDomainEvent('CLOCK_CALIBRATED', 'Control calibrated facility clocks.', {
          playerId,
        })
      );
    }

    player.completedMissionIds.push(missionId);
    this.state.missionsCompletedTotal += 1;
    this.state.facilityProgress = Math.min(
      100,
      this.state.facilityProgress + (1 / this.state.missionsTargetTotal) * 100
    );

    this.recordGroundTruth('TASK_COMPLETE', playerId, player.currentRoom, undefined, {
      missionId,
      elapsedMs,
      weight: 1,
    });

    events.push(
      this.makeDomainEvent('TASK_COMPLETED', `${player.displayName} completed ${missionId}`, {
        playerId,
        missionId,
        facilityProgress: Math.round(this.state.facilityProgress),
      })
    );

    this.checkWinConditions(false, events);
    return { ok: true, events };
  }

  public triggerSabotage(
    playerId: string,
    kind: SabotageKind,
    targetRoom: RoomId | undefined,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', `Cannot sabotage during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.team !== 'SABOTEUR') {
      return this.fail('FORBIDDEN', 'Only Saboteurs can trigger sabotages');
    }
    if (player.isContained) {
      return this.fail('CONTAINED', 'Contained Saboteurs cannot trigger sabotages');
    }

    const cost = this.config.sabotageCosts[kind];
    if (this.state.disruptionEnergy < cost) {
      return this.fail('INSUFFICIENT_ENERGY', `Need ${cost} disruption energy`);
    }

    const resolvedRoom: RoomId = targetRoom ?? player.currentRoom;
    const durationMs = this.config.sabotageDurationsMs[kind];
    this.state.disruptionEnergy -= cost;

    const sabotage = {
      kind,
      targetRoom: resolvedRoom,
      triggeredBy: playerId,
      startedAtMs: this.state.nowMs,
      endsAtMs: this.state.nowMs + durationMs,
    };
    this.state.activeSabotages.push(sabotage);

    const events: EngineDomainEvent[] = [];
    if (kind === 'TIMESTAMP_DRIFT') {
      this.state.timestampDriftOffsetsMs[resolvedRoom] = 30_000;
      this.state.solvabilityStats.totalDrifts += 1;
      // Solvability Invariant immediately ensures Crew anchor exists
      this.evidenceEngine.ensureTimestampDriftAnchor(this.state, resolvedRoom);
    }

    this.recordGroundTruth('SABOTAGE', playerId, resolvedRoom, undefined, {
      kind,
      durationMs,
    });

    const shard = this.spawnShard(resolvedRoom, 'SABOTAGE', player.posX, player.posZ);
    events.push(
      this.makeDomainEvent('SHARD_SPAWNED', `Data shard materialized in ${resolvedRoom}`, {
        shardId: shard.shardId,
        roomId: resolvedRoom,
        kind: shard.kind,
      })
    );

    events.push(
      this.makeDomainEvent('SABOTAGE_TRIGGERED', `${kind} triggered`, {
        kind,
        targetRoom: resolvedRoom,
        endsAtMs: sabotage.endsAtMs,
      })
    );
    return { ok: true, events };
  }

  private spawnShard(
    roomId: RoomId,
    kind: 'SABOTAGE' | 'VENT',
    nearX?: number,
    nearZ?: number
  ): DataShard3D {
    const roomLayout = getMapLayout3D(this.state.mapId).rooms[roomId] ?? {
      center: { x: 0, z: 0 },
      bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 },
    };
    const center = roomLayout.center;
    const baseX = nearX ?? center.x;
    const baseZ = nearZ ?? center.z;
    const offsetAngle = this.rng.next() * Math.PI * 2;
    const shard: DataShard3D = {
      shardId: `sh_${this.state.round}_${++this.eventSeq}`,
      roomId,
      x: Math.max(
        roomLayout.bounds.minX + 1.2,
        Math.min(
          roomLayout.bounds.maxX - 1.2,
          baseX + Math.cos(offsetAngle) * 1.1
        )
      ),
      z: Math.max(
        roomLayout.bounds.minZ + 1.2,
        Math.min(
          roomLayout.bounds.maxZ - 1.2,
          baseZ + Math.sin(offsetAngle) * 1.1
        )
      ),
      round: this.state.round,
      kind,
    };
    this.state.activeShards.push(shard);
    // Cap active shards to keep 3D scene crisp and lightweight
    if (this.state.activeShards.length > 8) {
      this.state.activeShards.shift();
    }
    return shard;
  }

  public getShards(): DataShard3D[] {
    return this.state.activeShards.map((s) => ({ ...s }));
  }

  public setCctvWatching(
    playerId: string,
    active: boolean,
    camRoomId?: RoomId
  ): { ok: boolean; activeCams: RoomId[] } {
    const player = this.state.players.get(playerId);
    if (!player || player.isContained || this.state.phase !== 'MISSION') {
      this.state.activeCctvByPlayer.delete(playerId);
      return { ok: false, activeCams: this.getActiveCctvRooms() };
    }
    if (!active) {
      this.state.activeCctvByPlayer.delete(playerId);
      return { ok: true, activeCams: this.getActiveCctvRooms() };
    }
    const cctvRooms = getMapLayout3D(this.state.mapId).cctvRooms;
    const resolved: RoomId =
      camRoomId && cctvRooms.includes(camRoomId) ? camRoomId : 'HUB';
    this.state.activeCctvByPlayer.set(playerId, resolved);
    return { ok: true, activeCams: this.getActiveCctvRooms() };
  }

  public getActiveCctvRooms(): RoomId[] {
    return [...new Set(this.state.activeCctvByPlayer.values())];
  }

  public callEmergencyMeeting(
    playerId: string,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', `Cannot call Emergency Meeting during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) {
      return this.fail('CONTAINED', 'Contained players cannot call Emergency Meetings');
    }
    if (player.emergencyMeetingUsed) {
      return this.fail('MEETING_USED', 'Emergency Meeting button already used by you this match');
    }

    player.emergencyMeetingUsed = true;
    this.recordGroundTruth('EMERGENCY_MEETING', playerId, 'HUB', undefined, {
      round: this.state.round,
    });

    const events: EngineDomainEvent[] = [
      this.makeDomainEvent(
        'EMERGENCY_MEETING_CALLED',
        `EMERGENCY MEETING called by ${player.displayName}!`,
        { playerId, displayName: player.displayName }
      ),
      this.makeDomainEvent(
        'PUBLIC_ALERT',
        `🚨 EMERGENCY MEETING called by ${player.displayName}!`,
        { playerId }
      ),
    ];

    this.state.activeCctvByPlayer.clear();
    // Snap any active transits before Discussion
    for (const pid of this.state.playerOrder) {
      const p = this.state.players.get(pid)!;
      if (p.transitTargetRoom) {
        p.currentRoom = p.transitTargetRoom;
        p.transitTargetRoom = null;
        p.transitEndsAtMs = null;
      }
    }
    this.transitionTo('DISCUSSION', events);
    return { ok: true, events };
  }

  public useVent(
    playerId: string,
    targetRoom: RoomId,
    clientActionId: string
  ): EngineCommandResult & { nearbyPlayerIds: string[]; originRoom?: RoomId } {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [], nearbyPlayerIds: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return {
        ...this.fail('WRONG_PHASE', `Cannot use vents during ${this.state.phase}`),
        nearbyPlayerIds: [],
      };
    }
    const player = this.state.players.get(playerId);
    if (!player) {
      return { ...this.fail('UNKNOWN_PLAYER', 'Player not found'), nearbyPlayerIds: [] };
    }
    if (player.team !== 'SABOTEUR') {
      return {
        ...this.fail('FORBIDDEN', 'Only Saboteurs can use maintenance vents'),
        nearbyPlayerIds: [],
      };
    }
    if (player.isContained) {
      return {
        ...this.fail('CONTAINED', 'Contained players cannot use vents'),
        nearbyPlayerIds: [],
      };
    }
    if (this.state.nowMs < player.ventCooldownEndsAtMs) {
      return {
        ...this.fail('VENT_COOLDOWN', 'Maintenance vent is cooling down'),
        nearbyPlayerIds: [],
      };
    }
    const vents = getMapLayout3D(this.state.mapId).vents;
    const originVent = vents.find((v) => v.roomId === player.currentRoom);
    if (!originVent || !originVent.linkedRooms.includes(targetRoom)) {
      return {
        ...this.fail('INVALID_VENT', 'Not at a linked maintenance vent'),
        nearbyPlayerIds: [],
      };
    }
    const targetVent = vents.find((v) => v.roomId === targetRoom)!;

    const originRoom = player.currentRoom;
    const oldX = player.posX;
    const oldZ = player.posZ;
    player.currentRoom = targetRoom;
    player.posX = targetVent.x;
    player.posZ = targetVent.z;
    player.moving = false;
    player.ventCooldownEndsAtMs = this.state.nowMs + ARENA_PHYSICS.ventCooldownMs;

    this.recordGroundTruth('VENT_USED', playerId, originRoom, undefined, {
      from: originRoom,
      to: targetRoom,
      forensicType: 'THERMAL_SPIKE',
    });

    const shard = this.spawnShard(originRoom, 'VENT', originVent.x, originVent.z);
    const clankRadiusSq = ARENA_PHYSICS.ventClankRadius * ARENA_PHYSICS.ventClankRadius;
    const nearbyPlayerIds: string[] = [];
    for (const pid of this.state.playerOrder) {
      if (pid === playerId) continue;
      const other = this.state.players.get(pid)!;
      const dOriginSq = (other.posX - oldX) ** 2 + (other.posZ - oldZ) ** 2;
      const dDestSq = (other.posX - targetVent.x) ** 2 + (other.posZ - targetVent.z) ** 2;
      if (dOriginSq <= clankRadiusSq || dDestSq <= clankRadiusSq) {
        nearbyPlayerIds.push(pid);
      }
    }

    const events: EngineDomainEvent[] = [
      this.makeDomainEvent('VENT_USED', `Thermal spike in ${originRoom}`, {
        from: originRoom,
        to: targetRoom,
      }),
      this.makeDomainEvent('SHARD_SPAWNED', `Thermal shard detected in ${originRoom}`, {
        shardId: shard.shardId,
        roomId: originRoom,
        kind: shard.kind,
      }),
    ];
    this.bumpSeq();
    return { ok: true, events, nearbyPlayerIds, originRoom };
  }

  public scanShard(
    playerId: string,
    shardId: string,
    clientActionId: string
  ): EngineCommandResult & { clue?: ClueCard } {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', `Cannot scan shards during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot scan shards');

    const idx = this.state.activeShards.findIndex((s) => s.shardId === shardId);
    if (idx === -1) {
      return this.fail('SHARD_NOT_FOUND', 'Data shard already collected or expired');
    }
    const shard = this.state.activeShards[idx]!;
    this.state.activeShards.splice(idx, 1);

    this.recordGroundTruth('SHARD_SCANNED', playerId, shard.roomId, undefined, {
      shardId: shard.shardId,
      shardKind: shard.kind,
    });

    const sec = Math.max(0, Math.floor((this.state.nowMs - this.state.startedAtMs) / 1000));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const clueId = `clue_sh_${shard.shardId}`;

    // Zero-leak forensic clue: NEVER reveals Saboteur identity or literal "ALTERED"
    const rec: ServerClueRecord = {
      clueId,
      round: this.state.round,
      sourceEventId: shard.shardId,
      trueType: 'CONTEXTUAL',
      visibleType: 'CONTEXTUAL',
      headline:
        shard.kind === 'VENT'
          ? `Thermal Spike in ${shard.roomId} near maintenance grate at ~${mm}:${ss}.`
          : `Crime Scene Shard in ${shard.roomId}: sabotage residue detected around ${mm}:${ss}.`,
      fields: {
        room: shard.roomId,
        timeWindow: `${mm}:${ss}`,
      },
      provenance: {
        ownerId: playerId,
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };

    this.state.serverClues.set(clueId, rec);
    const list = this.state.privateClueIdsByPlayer.get(playerId) ?? [];
    list.push(clueId);
    this.state.privateClueIdsByPlayer.set(playerId, list);
    this.bumpSeq();

    return {
      ok: true,
      clue: sanitizeClueCard(rec),
      events: [
        this.makeDomainEvent('SHARD_SCANNED', `Data shard analyzed in ${shard.roomId}`, {
          playerId,
          shardId: shard.shardId,
          roomId: shard.roomId,
          clueId,
        }),
      ],
    };
  }

  /**
   * Sprint 10B: TECHNICIAN specialist inspects the last 3 real D1–D8 sensor door crossings.
   * Strictly forbidden for all other roles and never exposes hidden roles.
   */
  public getTechDoorLogs(
    playerId: string,
    clientActionId: string
  ): EngineCommandResult & { logs?: TechDoorLogEntry[] } {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.role !== 'TECHNICIAN') {
      return this.fail('FORBIDDEN', 'Only the Technician can access private door logs');
    }
    if (player.isContained) {
      return this.fail('CONTAINED', 'Contained players cannot access the Control desk');
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', 'Door logs are only accessible during MISSION');
    }

    const transits = this.state.groundTruthLog
      .filter((ev) => ev.type === 'TRANSIT' && ev.doorId && ev.roomId)
      .slice(-3)
      .reverse();

    const logs: TechDoorLogEntry[] = transits.map((ev) => {
      const sec = Math.max(0, Math.floor((ev.timestampMs - this.state.startedAtMs) / 1000));
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      const actor = this.state.players.get(ev.actorId);
      return {
        doorId: ev.doorId!,
        roomId: ev.roomId!,
        timeWindow: `${mm}:${ss}`,
        actorName: actor?.displayName ?? 'Unknown',
      };
    });

    this.bumpSeq();
    return { ok: true, logs, events: [] };
  }

  /**
   * Sprint 10B: Visual "Red String" Contradiction / Corroboration link between 2 pinned clues.
   */
  public linkClues(
    playerId: string,
    clueAId: string,
    clueBId: string,
    label: 'CONTRADICTS' | 'CORROBORATES',
    clientActionId: string
  ): EngineCommandResult & { links?: ClueLink[] } {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION') {
      return this.fail('WRONG_PHASE', 'Red string links are only allowed during DISCUSSION');
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) {
      return this.fail('CONTAINED', 'Contained players cannot link clues');
    }
    if (clueAId === clueBId) {
      return this.fail('INVALID_LINK', 'Select two different pinned clues');
    }
    if (
      !this.state.pinnedClueIds.includes(clueAId) ||
      !this.state.pinnedClueIds.includes(clueBId)
    ) {
      return this.fail('CLUE_NOT_PINNED', 'Both clues must be pinned on the board');
    }

    const exists = this.state.clueLinks.some(
      (l) =>
        (l.clueAId === clueAId && l.clueBId === clueBId) ||
        (l.clueAId === clueBId && l.clueBId === clueAId)
    );
    if (!exists) {
      const link: ClueLink = {
        linkId: `lnk_${this.state.clueLinks.length + 1}_${this.state.seq}`,
        clueAId,
        clueBId,
        label,
        createdBy: playerId,
        createdAtMs: this.state.nowMs,
      };
      this.state.clueLinks.push(link);
      if (this.state.clueLinks.length > 16) {
        this.state.clueLinks.shift();
      }
      // If Whistleblower links an actually altered clue as CONTRADICTS, count exposure!
      if (player.role === 'WHISTLEBLOWER' && label === 'CONTRADICTS') {
        const cA = this.state.serverClues.get(clueAId);
        const cB = this.state.serverClues.get(clueBId);
        if (cA?.trueType === 'ALTERED' || cB?.trueType === 'ALTERED') {
          player.exposedForgeriesCount += 1;
        }
      }
      this.bumpSeq();
      return {
        ok: true,
        links: this.state.clueLinks.map((l) => ({ ...l })),
        events: [
          this.makeDomainEvent('CLUE_LINKED', `${player.displayName} linked 2 clues (${label})`, {
            linkId: link.linkId,
            clueAId,
            clueBId,
            label,
          }),
        ],
      };
    }

    return { ok: true, links: this.state.clueLinks.map((l) => ({ ...l })), events: [] };
  }

  public getClueLinks(): ClueLink[] {
    return this.state.clueLinks.map((l) => ({ ...l }));
  }

  public diagnosticPing(
    playerId: string,
    targetRoom: RoomId,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'MISSION') {
      return this.fail('WRONG_PHASE', 'Diagnostic Ping only available in MISSION phase');
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (!player.isContained) {
      return this.fail('NOT_CONTAINED', 'Only Contained players use Diagnostic Ping');
    }
    if (!player.diagnosticPingAvailable) {
      return this.fail('PING_USED', 'Diagnostic Ping already used this round');
    }

    player.diagnosticPingAvailable = false;
    const ev = this.recordGroundTruth('DIAGNOSTIC_PING', playerId, targetRoom, undefined, {
      round: this.state.round,
    });
    const clue = this.evidenceEngine.createDiagnosticPingClue(
      this.state,
      playerId,
      targetRoom,
      ev.eventId
    );
    return {
      ok: true,
      events: [
        this.makeDomainEvent('DIAGNOSTIC_PING', `Anonymous ping in ${targetRoom}`, {
          clueId: clue.clueId,
          targetRoom,
        }),
      ],
    };
  }

  public setMedicShield(
    playerId: string,
    targetPlayerId: string,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'VOTING' && this.state.phase !== 'DISCUSSION') {
      return this.fail('WRONG_PHASE', 'Medic shield only usable during DISCUSSION or VOTING');
    }
    const medic = this.state.players.get(playerId);
    if (!medic) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (medic.role !== 'MEDIC') return this.fail('FORBIDDEN', 'Only Medic can shield');
    if (medic.isContained) return this.fail('CONTAINED', 'Contained Medic cannot shield');
    if (medic.medicShieldUsed) return this.fail('SHIELD_USED', 'Medic shield already consumed');
    const target = this.state.players.get(targetPlayerId);
    if (!target || target.isContained) {
      return this.fail('INVALID_TARGET', 'Target player cannot be shielded');
    }

    this.state.medicShieldTargetThisRound = targetPlayerId;
    this.bumpSeq();
    return {
      ok: true,
      events: [
        this.makeDomainEvent('MEDIC_SHIELD_SET', 'Medic shield armed.', {
          round: this.state.round,
        }),
      ],
    };
  }

  public analystAudit(
    playerId: string,
    clueId: string,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION' && this.state.phase !== 'VOTING') {
      return this.fail('WRONG_PHASE', 'Analyst audit only usable in DISCUSSION or VOTING');
    }
    const analyst = this.state.players.get(playerId);
    if (!analyst) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (analyst.role !== 'ANALYST') return this.fail('FORBIDDEN', 'Only Analyst can audit');
    if (analyst.isContained) return this.fail('CONTAINED', 'Contained Analyst cannot audit');
    if (analyst.analystAuditUsed) return this.fail('AUDIT_USED', 'Audit already used');
    if (!this.state.pinnedClueIds.includes(clueId)) {
      return this.fail('NOT_PINNED', 'Can only audit pinned clues');
    }

    const record = this.state.serverClues.get(clueId);
    if (!record) return this.fail('UNKNOWN_CLUE', 'Clue not found');

    analyst.analystAuditUsed = true;
    const status = this.evidenceEngine.auditClue(record);
    this.bumpSeq();
    return {
      ok: true,
      events: [
        this.makeDomainEvent('CLUE_AUDITED', `Clue audited: ${status}`, {
          clueId,
          status,
        }),
      ],
    };
  }

  public forgeClue(
    playerId: string,
    clueId: string,
    field: 'actor' | 'room',
    fakeValue: string,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION' && this.state.phase !== 'EVIDENCE') {
      return this.fail('WRONG_PHASE', `Cannot forge clue during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.team !== 'SABOTEUR') {
      return this.fail('FORBIDDEN', 'Only Saboteurs can forge clues');
    }
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot forge');
    if (player.forgeCharges <= 0) {
      return this.fail('NO_FORGE_CHARGES', 'No Forge Charges remaining');
    }
    const owned = this.state.privateClueIdsByPlayer.get(playerId) ?? [];
    if (!owned.includes(clueId)) {
      return this.fail('NOT_OWNER', 'You do not hold that clue');
    }

    player.forgeCharges -= 1;
    const { forged, anchorClue } = this.evidenceEngine.forgeClue(
      this.state,
      playerId,
      clueId,
      field,
      fakeValue
    );

    this.recordGroundTruth('CLUE_FORGED', playerId, player.currentRoom, undefined, {
      clueId: forged.clueId,
      field,
      fakeValue,
      originalValue: forged.originalFields?.[field],
      anchorIssuedClueId: anchorClue?.clueId,
    });

    const events: EngineDomainEvent[] = [
      this.makeDomainEvent('CLUE_FORGED', 'Clue forged', {
        clueId: forged.clueId,
        anchorIssued: Boolean(anchorClue),
      }),
    ];
    return { ok: true, events };
  }

  public shareClue(
    playerId: string,
    clueId: string,
    clientActionId: string,
    redactField?: 'actor' | 'room' | 'timeWindow'
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION' && this.state.phase !== 'EVIDENCE') {
      return this.fail('WRONG_PHASE', `Cannot share clue during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot pin clues');

    const owned = this.state.privateClueIdsByPlayer.get(playerId) ?? [];
    if (!owned.includes(clueId)) {
      return this.fail('NOT_OWNER', 'You do not own this clue');
    }
    const record = this.state.serverClues.get(clueId);
    if (!record) return this.fail('UNKNOWN_CLUE', 'Clue not found');

    if (redactField) {
      this.evidenceEngine.redactFieldOnClue(record, redactField);
    }

    record.provenance.sharedBy = playerId;
    if (!this.state.pinnedClueIds.includes(clueId)) {
      this.state.pinnedClueIds.push(clueId);
    }
    this.bumpSeq();

    return {
      ok: true,
      events: [
        this.makeDomainEvent('CLUE_SHARED', `${player.displayName} pinned a clue`, {
          clueId,
          sharedBy: playerId,
          isRedacted: Boolean(redactField),
        }),
      ],
    };
  }

  public reactToClue(
    playerId: string,
    clueId: string,
    reaction: ClueReaction,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION' && this.state.phase !== 'VOTING') {
      return this.fail('WRONG_PHASE', 'Can only react to clues during DISCUSSION or VOTING');
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot react');
    if (!this.state.pinnedClueIds.includes(clueId)) {
      return this.fail('NOT_PINNED', 'Clue is not pinned');
    }
    const record = this.state.serverClues.get(clueId);
    if (!record) return this.fail('UNKNOWN_CLUE', 'Clue not found');

    const bucket = record.reactions[reaction];
    if (!bucket.includes(playerId)) {
      bucket.push(playerId);
      // Track Whistleblower exposing Altered clues via CONTRADICTS reaction
      if (
        player.role === 'WHISTLEBLOWER' &&
        reaction === 'CONTRADICTS' &&
        record.trueType === 'ALTERED'
      ) {
        player.exposedForgeriesCount += 1;
      }
    }
    this.bumpSeq();

    return {
      ok: true,
      events: [
        this.makeDomainEvent('CLUE_REACTED', `${player.displayName} reacted ${reaction}`, {
          clueId,
          reaction,
          playerId,
        }),
      ],
    };
  }

  public sendChatMessage(
    playerId: string,
    text: string,
    clientActionId: string,
    mood?: DialogueMood,
    targetPlayerId?: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION' && this.state.phase !== 'VOTING') {
      return this.fail('WRONG_PHASE', 'Chat only open during DISCUSSION or VOTING');
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot chat');

    const safeMood: DialogueMood = mood ?? 'CALM';
    this.state.chatLog.push({
      round: this.state.round,
      senderId: playerId,
      text: text.trim().slice(0, 280),
      sentAtMs: this.state.nowMs,
    });
    this.bumpSeq();

    return {
      ok: true,
      events: [
        this.makeDomainEvent('CHAT_MESSAGE', text, {
          senderId: playerId,
          mood: safeMood,
          ...(targetPlayerId ? { targetPlayerId } : {}),
        }),
      ],
    };
  }

  public sendWhisper(
    playerId: string,
    targetPlayerId: string,
    text: string,
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'DISCUSSION') {
      return this.fail('WRONG_PHASE', 'Proximity Whispers only allowed during DISCUSSION');
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot whisper');
    if (player.whisperUsedThisRound) {
      return this.fail('WHISPER_USED', 'Already used your Proximity Whisper this round');
    }
    if (!player.whisperTargetsAvailable.includes(targetPlayerId)) {
      return this.fail(
        'NOT_PROXIMITY_MET',
        'Must share a room for >= 4s with target during Mission phase to whisper'
      );
    }

    player.whisperUsedThisRound = true;
    this.state.whisperLog.push({
      round: this.state.round,
      fromPlayerId: playerId,
      toPlayerId: targetPlayerId,
      text: text.trim().slice(0, 280),
      sentAtMs: this.state.nowMs,
    });
    this.recordGroundTruth('WHISPER', playerId, player.currentRoom, undefined, {
      toPlayerId: targetPlayerId,
    });

    return {
      ok: true,
      events: [
        this.makeDomainEvent('WHISPER_SENT', 'Proximity Whisper delivered', {
          fromPlayerId: playerId,
          toPlayerId: targetPlayerId,
        }),
      ],
    };
  }

  public castVote(
    playerId: string,
    targetPlayerId: string | 'SKIP',
    clientActionId: string
  ): EngineCommandResult {
    if (this.checkAndMarkActionId(clientActionId)) {
      return { ok: true, duplicate: true, events: [] };
    }
    if (this.state.phase !== 'VOTING') {
      return this.fail('WRONG_PHASE', `Cannot vote during ${this.state.phase}`);
    }
    const player = this.state.players.get(playerId);
    if (!player) return this.fail('UNKNOWN_PLAYER', 'Player not found');
    if (player.isContained) return this.fail('CONTAINED', 'Contained players cannot vote');

    if (targetPlayerId !== 'SKIP') {
      const target = this.state.players.get(targetPlayerId);
      if (!target || target.isContained) {
        return this.fail('INVALID_TARGET', 'Cannot vote for an invalid or contained player');
      }
    }

    let roundVotes = this.state.votesByRound.get(this.state.round);
    if (!roundVotes) {
      roundVotes = new Map();
      this.state.votesByRound.set(this.state.round, roundVotes);
    }
    if (roundVotes.has(playerId)) {
      return this.fail('ALREADY_VOTED', 'Player already cast a vote this round');
    }

    roundVotes.set(playerId, targetPlayerId);
    this.recordGroundTruth('VOTE_CAST', playerId, undefined, undefined, {
      round: this.state.round,
      targetPlayerId,
    });

    const events: EngineDomainEvent[] = [
      this.makeDomainEvent('VOTE_CAST', 'Vote locked', {
        round: this.state.round,
        totalVotesCast: roundVotes.size,
      }),
    ];

    // Resolve immediately when 100% of active players have submitted votes
    const activeCount = this.state.playerOrder.filter(
      (pid) => !this.state.players.get(pid)!.isContained
    ).length;
    if (roundVotes.size >= activeCount) {
      this.resolveVotes(events);
      this.transitionTo('RESOLUTION', events);
    }

    return { ok: true, events };
  }

  /**
   * Strict Zero-Leak projection for outbound client snapshots.
   */
  public getSnapshotForPlayer(playerId: string): ClientMatchSnapshot {
    return projectForPlayer(this.state, playerId);
  }

  /**
   * Post-match Ground Truth Reveal (throws if phase !== 'ENDED').
   */
  public getTruthTimeline(): TruthTimelinePayload {
    return buildTruthTimeline(this.state);
  }

  public getPhase(): Phase {
    return this.state.phase;
  }

  public getRound(): number {
    return this.state.round;
  }

  public getNowMs(): number {
    return this.state.nowMs;
  }

  public getSolvabilityReport() {
    return this.evidenceEngine.verifySolvabilityInvariant(this.state);
  }

  public getPinnedServerClues(): ReadonlyArray<ServerClueRecord> {
    return this.state.pinnedClueIds
      .map((id) => this.state.serverClues.get(id))
      .filter((c): c is ServerClueRecord => Boolean(c));
  }

  /**
   * KPI telemetry snapshot for packages/sim-bot and automated tests ONLY.
   * Never transmit this object over any socket.
   */
  public getSimulationMetrics() {
    const roles: Record<string, ServerPlayerState['role']> = {};
    for (const pid of this.state.playerOrder) {
      roles[pid] = this.state.players.get(pid)!.role;
    }
    const durationMs =
      (this.state.endedAtMs ?? this.state.nowMs) - this.state.startedAtMs;

    return {
      matchId: this.state.matchId,
      playerCount: this.state.playerOrder.length,
      phase: this.state.phase,
      winningTeam: this.state.winningTeam,
      winReason: this.state.winReason,
      roundsPlayed: this.state.round,
      durationMs,
      facilityProgress: Math.round(this.state.facilityProgress),
      missionsCompletedTotal: this.state.missionsCompletedTotal,
      missionsTargetTotal: this.state.missionsTargetTotal,
      voteResolutions: [...this.state.voteResolutions],
      roles,
      solvability: this.evidenceEngine.verifySolvabilityInvariant(this.state),
      solvabilityStats: { ...this.state.solvabilityStats },
    };
  }

  /**
   * White-box state accessor strictly for server-side unit tests.
   */
  public __unsafeGetStateForTesting(): ServerMatchState {
    return this.state;
  }
}
