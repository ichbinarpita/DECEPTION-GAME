import { randomUUID } from 'node:crypto';
import type {
  ChaosPreset,
  GroundTruthEvent,
  RoleId,
  ServerClueRecord,
  Team,
} from '@deception/shared';
import pg from 'pg';

export interface StoredUser {
  id: string;
  displayName: string;
  isGuest: boolean;
  status: string;
  createdAt: Date;
}

export interface StoredRoom {
  id: string;
  roomCode: string;
  hostUserId: string;
  preset: ChaosPreset;
  maxPlayers: number;
  status: 'LOBBY' | 'IN_MATCH' | 'ENDED';
}

export interface StoredMatch {
  id: string;
  roomId: string;
  preset: ChaosPreset;
  startedAt: Date;
  endedAt?: Date;
  winningTeam?: Team;
  winReason?: string;
}

export interface StoredMatchPlayer {
  matchId: string;
  userId: string;
  roleId: RoleId;
  team: Team;
  finalContained: boolean;
  awardTitle?: string;
  result?: 'WIN' | 'LOSS';
}

export interface EventStore {
  readonly mode: 'postgres' | 'memory';
  createGuestUser(displayName: string): Promise<StoredUser>;
  upsertRoom(room: StoredRoom): Promise<void>;
  createMatch(match: StoredMatch, players: StoredMatchPlayer[]): Promise<void>;
  endMatch(
    matchId: string,
    winningTeam: Team,
    winReason: string,
    players: StoredMatchPlayer[]
  ): Promise<void>;
  appendGroundTruthEvents(matchId: string, events: GroundTruthEvent[]): Promise<void>;
  upsertServerClue(matchId: string, clue: ServerClueRecord): Promise<void>;
  recordVote(matchId: string, round: number, voterId: string, targetId: string): Promise<void>;
  getGroundTruthLog(matchId: string): Promise<GroundTruthEvent[]>;
  close(): Promise<void>;
}

/**
 * Zero-dependency in-memory fallback EventStore used automatically when
 * DATABASE_URL is not configured (e.g., local testing & Vitest).
 */
export class InMemoryEventStore implements EventStore {
  public readonly mode = 'memory' as const;
  public readonly users = new Map<string, StoredUser>();
  public readonly rooms = new Map<string, StoredRoom>();
  public readonly matches = new Map<string, StoredMatch>();
  public readonly matchPlayers = new Map<string, StoredMatchPlayer[]>();
  public readonly groundTruthByMatch = new Map<string, GroundTruthEvent[]>();
  public readonly cluesByMatch = new Map<string, Map<string, ServerClueRecord>>();
  public readonly votesByMatch = new Map<string, Set<string>>();

  async createGuestUser(displayName: string): Promise<StoredUser> {
    const user: StoredUser = {
      id: randomUUID(),
      displayName,
      isGuest: true,
      status: 'active',
      createdAt: new Date(),
    };
    this.users.set(user.id, user);
    return user;
  }

  async upsertRoom(room: StoredRoom): Promise<void> {
    this.rooms.set(room.id, { ...room });
  }

  async createMatch(match: StoredMatch, players: StoredMatchPlayer[]): Promise<void> {
    this.matches.set(match.id, { ...match });
    this.matchPlayers.set(match.id, players.map((p) => ({ ...p })));
    this.groundTruthByMatch.set(match.id, []);
    this.cluesByMatch.set(match.id, new Map());
    this.votesByMatch.set(match.id, new Set());
  }

  async endMatch(
    matchId: string,
    winningTeam: Team,
    winReason: string,
    players: StoredMatchPlayer[]
  ): Promise<void> {
    const m = this.matches.get(matchId);
    if (m) {
      m.endedAt = new Date();
      m.winningTeam = winningTeam;
      m.winReason = winReason;
    }
    this.matchPlayers.set(matchId, players.map((p) => ({ ...p })));
  }

  async appendGroundTruthEvents(matchId: string, events: GroundTruthEvent[]): Promise<void> {
    const bucket = this.groundTruthByMatch.get(matchId) ?? [];
    for (const ev of events) {
      if (!bucket.some((x) => x.eventId === ev.eventId)) {
        bucket.push({ ...ev, meta: { ...ev.meta } });
      }
    }
    this.groundTruthByMatch.set(matchId, bucket);
  }

  async upsertServerClue(matchId: string, clue: ServerClueRecord): Promise<void> {
    const map = this.cluesByMatch.get(matchId) ?? new Map<string, ServerClueRecord>();
    map.set(clue.clueId, { ...clue });
    this.cluesByMatch.set(matchId, map);
  }

  async recordVote(
    matchId: string,
    round: number,
    voterId: string,
    _targetId: string
  ): Promise<void> {
    const set = this.votesByMatch.get(matchId) ?? new Set<string>();
    const key = `${round}:${voterId}`;
    if (set.has(key)) return;
    set.add(key);
    this.votesByMatch.set(matchId, set);
  }

  async getGroundTruthLog(matchId: string): Promise<GroundTruthEvent[]> {
    return [...(this.groundTruthByMatch.get(matchId) ?? [])];
  }

  async close(): Promise<void> {
    // No resources to release
  }
}

/**
 * PostgreSQL append-only EventStore implementation matching Section 10 schema.
 */
export class PostgresEventStore implements EventStore {
  public readonly mode = 'postgres' as const;
  private readonly pool: pg.Pool;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({ connectionString: databaseUrl });
  }

  async createGuestUser(displayName: string): Promise<StoredUser> {
    const id = randomUUID();
    const res = await this.pool.query(
      `INSERT INTO users (id, display_name, auth_provider, is_guest)
       VALUES ($1, $2, 'guest', TRUE)
       RETURNING id, display_name, is_guest, status, created_at`,
      [id, displayName]
    );
    const row = res.rows[0] as {
      id: string;
      display_name: string;
      is_guest: boolean;
      status: string;
      created_at: Date;
    };
    return {
      id: row.id,
      displayName: row.display_name,
      isGuest: row.is_guest,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async upsertRoom(room: StoredRoom): Promise<void> {
    await this.pool.query(
      `INSERT INTO rooms (id, room_code, host_user_id, preset, max_players, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         preset = EXCLUDED.preset,
         status = EXCLUDED.status`,
      [room.id, room.roomCode, room.hostUserId, room.preset, room.maxPlayers, room.status]
    );
  }

  async createMatch(match: StoredMatch, players: StoredMatchPlayer[]): Promise<void> {
    await this.pool.query(
      `INSERT INTO matches (id, room_id, scenario_id, preset, started_at)
       VALUES ($1, $2, 'last_facility', $3, $4)`,
      [match.id, match.roomId, match.preset, match.startedAt]
    );
    for (const p of players) {
      await this.pool.query(
        `INSERT INTO match_players (match_id, user_id, role_id, team, final_contained)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (match_id, user_id) DO NOTHING`,
        [match.id, p.userId, p.roleId, p.team, p.finalContained]
      );
    }
  }

  async endMatch(
    matchId: string,
    winningTeam: Team,
    winReason: string,
    players: StoredMatchPlayer[]
  ): Promise<void> {
    await this.pool.query(
      `UPDATE matches SET ended_at = NOW(), winning_team = $2, win_reason = $3 WHERE id = $1`,
      [matchId, winningTeam, winReason]
    );
    for (const p of players) {
      await this.pool.query(
        `UPDATE match_players
         SET final_contained = $3, award_title = $4, result = $5
         WHERE match_id = $1 AND user_id = $2`,
        [matchId, p.userId, p.finalContained, p.awardTitle ?? null, p.result ?? null]
      );
    }
  }

  async appendGroundTruthEvents(matchId: string, events: GroundTruthEvent[]): Promise<void> {
    for (const ev of events) {
      await this.pool.query(
        `INSERT INTO ground_truth_events
         (id, match_id, seq, round, event_type, actor_id, room_id, door_id, meta_json, ts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0))`,
        [
          randomUUID(),
          matchId,
          ev.seq,
          ev.round,
          ev.type,
          ev.actorId,
          ev.roomId ?? null,
          ev.doorId ?? null,
          JSON.stringify(ev.meta),
          ev.timestampMs,
        ]
      );
    }
  }

  async upsertServerClue(matchId: string, clue: ServerClueRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO server_clues
       (clue_id, match_id, source_event_id, true_type, forged_by, original_json, projected_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (clue_id) DO UPDATE SET
         true_type = EXCLUDED.true_type,
         forged_by = EXCLUDED.forged_by,
         projected_json = EXCLUDED.projected_json`,
      [
        clue.clueId,
        matchId,
        clue.sourceEventId,
        clue.trueType,
        clue.forgedBy ?? null,
        JSON.stringify(clue.originalFields ?? clue.fields),
        JSON.stringify(clue.fields),
      ]
    );
  }

  async recordVote(
    matchId: string,
    round: number,
    voterId: string,
    targetId: string
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO votes (id, match_id, round, voter_id, target_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (match_id, round, voter_id) DO NOTHING`,
      [randomUUID(), matchId, round, voterId, targetId]
    );
  }

  async getGroundTruthLog(matchId: string): Promise<GroundTruthEvent[]> {
    const res = await this.pool.query(
      `SELECT seq, id, round, event_type, actor_id, room_id, door_id, meta_json, ts
       FROM ground_truth_events WHERE match_id = $1 ORDER BY seq ASC`,
      [matchId]
    );
    return res.rows.map((row) => ({
      seq: row.seq as number,
      eventId: row.id as string,
      round: row.round as number,
      timestampMs: new Date(row.ts as Date).getTime(),
      type: row.event_type as GroundTruthEvent['type'],
      actorId: row.actor_id as string,
      roomId: (row.room_id ?? undefined) as GroundTruthEvent['roomId'],
      doorId: (row.door_id ?? undefined) as string | undefined,
      meta: (row.meta_json ?? {}) as Record<string, unknown>,
    }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function createEventStore(databaseUrl?: string): Promise<EventStore> {
  if (!databaseUrl || databaseUrl.trim().length === 0) {
    return new InMemoryEventStore();
  }
  const pgStore = new PostgresEventStore(databaseUrl);
  return pgStore;
}
