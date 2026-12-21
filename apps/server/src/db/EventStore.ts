import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getRankForXp,
  getUnlockedCosmetics,
  type ChaosPreset,
  type CosmeticHeadgearId,
  type GroundTruthEvent,
  type RoleId,
  type ServerClueRecord,
  type Team,
  type VisorTintId,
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
  scenarioId?: string;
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

export interface StoredModerationReport {
  id: string;
  reporterId: string;
  reportedUserId: string;
  matchId?: string;
  category: string;
  chatExcerpt?: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: Date;
}

export interface DailyCaseStats {
  completionCount: number;
  correctCount: number;
  solveRate: number;
}

export interface UserProfileSummary {
  userId: string;
  matchesPlayed: number;
  wins: number;
  losses: number;
  roleStats: Record<string, { played: number; wins: number }>;
  awardsEarned: Array<{ matchId: string; title: string }>;
  recentMatches: Array<{
    matchId: string;
    roleId: RoleId;
    team: Team;
    result: 'WIN' | 'LOSS';
    awardTitle?: string;
    endedAt?: Date;
  }>;
  dailyStreak: number;
  xp: number;
  level: number;
  rankTitle: string;
  nextXp: number | null;
  medals: string[];
  equippedHeadgear: CosmeticHeadgearId;
  equippedVisorTint: VisorTintId;
  unlockedHeadgear: CosmeticHeadgearId[];
  unlockedVisorTints: VisorTintId[];
}

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  rankTitle: string;
  level: number;
  xp: number;
  wins: number;
  matchesPlayed: number;
  winRate: number;
  unlockedBadgeCount: number;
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
  recordDailyAttempt(
    caseDate: string,
    userId: string,
    correct: boolean
  ): Promise<{ stats: DailyCaseStats; streak: number }>;
  getDailyStats(caseDate: string): Promise<DailyCaseStats>;
  createModerationReport(
    report: Omit<StoredModerationReport, 'id' | 'status' | 'createdAt'>
  ): Promise<StoredModerationReport>;
  getModerationReports(): Promise<StoredModerationReport[]>;
  getUserProfileSummary(userId: string): Promise<UserProfileSummary>;
  awardXp(userId: string, amount: number, medal?: string): Promise<{ xp: number; level: number; rankTitle: string }>;
  setUserCosmetics(
    userId: string,
    headgear: CosmeticHeadgearId,
    visorTint: VisorTintId
  ): Promise<{ headgear: CosmeticHeadgearId; visorTint: VisorTintId }>;
  getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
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
  public readonly dailyStats = new Map<string, { completionCount: number; correctCount: number }>();
  public readonly userStreaks = new Map<string, { streak: number; lastCorrectDate: string }>();
  public readonly userProgression = new Map<
    string,
    { xp: number; medals: Set<string>; headgear: CosmeticHeadgearId; visorTint: VisorTintId }
  >();
  public readonly moderationReports: StoredModerationReport[] = [];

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

  async recordDailyAttempt(
    caseDate: string,
    userId: string,
    correct: boolean
  ): Promise<{ stats: DailyCaseStats; streak: number }> {
    const entry = this.dailyStats.get(caseDate) ?? { completionCount: 0, correctCount: 0 };
    entry.completionCount += 1;
    if (correct) entry.correctCount += 1;
    this.dailyStats.set(caseDate, entry);

    const prev = this.userStreaks.get(userId) ?? { streak: 0, lastCorrectDate: '' };
    let nextStreak = prev.streak;
    if (correct) {
      if (prev.lastCorrectDate !== caseDate) {
        nextStreak = prev.streak + 1;
        this.userStreaks.set(userId, { streak: nextStreak, lastCorrectDate: caseDate });
        void this.awardXp(userId, 60, nextStreak >= 3 ? 'Daily Deduction Ace' : undefined);
      }
    } else if (prev.lastCorrectDate !== caseDate) {
      nextStreak = 0;
      this.userStreaks.set(userId, { streak: 0, lastCorrectDate: prev.lastCorrectDate });
    }

    const solveRate =
      entry.completionCount > 0
        ? Math.round((entry.correctCount / entry.completionCount) * 1000) / 10
        : 0;
    return {
      stats: {
        completionCount: entry.completionCount,
        correctCount: entry.correctCount,
        solveRate,
      },
      streak: nextStreak,
    };
  }

  async getDailyStats(caseDate: string): Promise<DailyCaseStats> {
    const entry = this.dailyStats.get(caseDate) ?? { completionCount: 0, correctCount: 0 };
    const solveRate =
      entry.completionCount > 0
        ? Math.round((entry.correctCount / entry.completionCount) * 1000) / 10
        : 0;
    return { ...entry, solveRate };
  }

  async createModerationReport(
    report: Omit<StoredModerationReport, 'id' | 'status' | 'createdAt'>
  ): Promise<StoredModerationReport> {
    const saved: StoredModerationReport = {
      id: randomUUID(),
      ...report,
      status: 'open',
      createdAt: new Date(),
    };
    this.moderationReports.push(saved);
    return saved;
  }

  async getModerationReports(): Promise<StoredModerationReport[]> {
    return [...this.moderationReports];
  }

  async getUserProfileSummary(userId: string): Promise<UserProfileSummary> {
    let matchesPlayed = 0;
    let wins = 0;
    let losses = 0;
    const roleStats: Record<string, { played: number; wins: number }> = {};
    const awardsEarned: Array<{ matchId: string; title: string }> = [];
    const recentMatches: UserProfileSummary['recentMatches'] = [];

    for (const [matchId, players] of this.matchPlayers.entries()) {
      const match = this.matches.get(matchId);
      if (!match?.endedAt) continue;
      const mine = players.find((p) => p.userId === userId);
      if (!mine || !mine.result) continue;

      matchesPlayed += 1;
      if (mine.result === 'WIN') wins += 1;
      else losses += 1;

      const rs = roleStats[mine.roleId] ?? { played: 0, wins: 0 };
      rs.played += 1;
      if (mine.result === 'WIN') rs.wins += 1;
      roleStats[mine.roleId] = rs;

      if (mine.awardTitle) {
        awardsEarned.push({ matchId, title: mine.awardTitle });
      }
      recentMatches.push({
        matchId,
        roleId: mine.roleId,
        team: mine.team,
        result: mine.result,
        awardTitle: mine.awardTitle,
        endedAt: match.endedAt,
      });
    }

    const prog = this.userProgression.get(userId) ?? {
      xp: 0,
      medals: new Set<string>(),
      headgear: 'NONE' as CosmeticHeadgearId,
      visorTint: 'CYAN' as VisorTintId,
    };
    const streak = this.userStreaks.get(userId)?.streak ?? 0;
    const rank = getRankForXp(prog.xp);
    const unlocked = getUnlockedCosmetics(prog.xp, streak);

    return {
      userId,
      matchesPlayed,
      wins,
      losses,
      roleStats,
      awardsEarned,
      recentMatches: recentMatches.reverse().slice(0, 15),
      dailyStreak: streak,
      xp: prog.xp,
      level: rank.level,
      rankTitle: rank.title,
      nextXp: rank.nextXp,
      medals: [...prog.medals],
      equippedHeadgear: prog.headgear,
      equippedVisorTint: prog.visorTint,
      unlockedHeadgear: unlocked.headgear,
      unlockedVisorTints: unlocked.visorTints,
    };
  }

  async awardXp(
    userId: string,
    amount: number,
    medal?: string
  ): Promise<{ xp: number; level: number; rankTitle: string }> {
    const prog = this.userProgression.get(userId) ?? {
      xp: 0,
      medals: new Set<string>(),
      headgear: 'NONE' as CosmeticHeadgearId,
      visorTint: 'CYAN' as VisorTintId,
    };
    prog.xp = Math.max(0, prog.xp + Math.round(amount));
    if (medal) prog.medals.add(medal);
    this.userProgression.set(userId, prog);
    const rank = getRankForXp(prog.xp);
    return { xp: prog.xp, level: rank.level, rankTitle: rank.title };
  }

  async setUserCosmetics(
    userId: string,
    headgear: CosmeticHeadgearId,
    visorTint: VisorTintId
  ): Promise<{ headgear: CosmeticHeadgearId; visorTint: VisorTintId }> {
    const prog = this.userProgression.get(userId) ?? {
      xp: 0,
      medals: new Set<string>(),
      headgear: 'NONE' as CosmeticHeadgearId,
      visorTint: 'CYAN' as VisorTintId,
    };
    const streak = this.userStreaks.get(userId)?.streak ?? 0;
    const unlocked = getUnlockedCosmetics(prog.xp, streak);
    prog.headgear = unlocked.headgear.includes(headgear) ? headgear : 'NONE';
    prog.visorTint = unlocked.visorTints.includes(visorTint) ? visorTint : 'CYAN';
    this.userProgression.set(userId, prog);
    return { headgear: prog.headgear, visorTint: prog.visorTint };
  }

  async getLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
    const ids = new Set<string>([
      ...this.users.keys(),
      ...this.userProgression.keys(),
    ]);
    const rows: LeaderboardEntry[] = [];
    for (const uid of ids) {
      const user = this.users.get(uid);
      if (!user) continue;
      const summary = await this.getUserProfileSummary(uid);
      const winRate =
        summary.matchesPlayed > 0
          ? Math.round((summary.wins / summary.matchesPlayed) * 100)
          : 0;
      rows.push({
        userId: uid,
        displayName: user.displayName,
        rankTitle: summary.rankTitle,
        level: summary.level,
        xp: summary.xp,
        wins: summary.wins,
        matchesPlayed: summary.matchesPlayed,
        winRate,
        unlockedBadgeCount: summary.medals.length + summary.awardsEarned.length,
      });
    }
    return rows
      .sort((a, b) => b.xp - a.xp || b.wins - a.wins)
      .slice(0, limit);
  }

  async close(): Promise<void> {
    // No resources to release
  }
}

function shouldUseSsl(databaseUrl: string): boolean {
  const lower = databaseUrl.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('::1')
  ) {
    return false;
  }
  return true;
}

function resolveSchemaSqlPath(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(moduleDir, 'schema.sql'),
    path.resolve(moduleDir, '../../src/db/schema.sql'),
    path.resolve(process.cwd(), 'src/db/schema.sql'),
    path.resolve(process.cwd(), 'apps/server/src/db/schema.sql'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error('Could not locate schema.sql for automatic database migration.');
}

/**
 * PostgreSQL append-only EventStore implementation matching Section 10 schema.
 */
export class PostgresEventStore implements EventStore {
  public readonly mode = 'postgres' as const;
  private readonly pool: pg.Pool;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      ...(shouldUseSsl(databaseUrl)
        ? { ssl: { rejectUnauthorized: false } }
        : {}),
    });
  }

  public async migrate(): Promise<void> {
    const schemaPath = resolveSchemaSqlPath();
    const sql = readFileSync(schemaPath, 'utf8');
    await this.pool.query(sql);
    // Idempotent safety migration for already-provisioned DBs that still have UUID/FK columns
    await this.pool.query(`
      ALTER TABLE match_players DROP CONSTRAINT IF EXISTS match_players_user_id_fkey;
      ALTER TABLE match_players ALTER COLUMN user_id TYPE VARCHAR(64) USING user_id::text;
      ALTER TABLE ground_truth_events ALTER COLUMN actor_id TYPE VARCHAR(64) USING actor_id::text;
      ALTER TABLE server_clues ALTER COLUMN forged_by TYPE VARCHAR(64) USING forged_by::text;
      ALTER TABLE votes ALTER COLUMN voter_id TYPE VARCHAR(64) USING voter_id::text;
      ALTER TABLE moderation_reports DROP CONSTRAINT IF EXISTS moderation_reports_reported_user_id_fkey;
      ALTER TABLE moderation_reports ALTER COLUMN reported_user_id TYPE VARCHAR(64) USING reported_user_id::text;
    `).catch(() => {
      // Ignore if already VARCHAR(64) or restricted role
    });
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
       VALUES ($1, $2, $3, $4, $5)`,
      [
        match.id,
        match.roomId,
        match.scenarioId ?? 'LAST_FACILITY',
        match.preset,
        match.startedAt,
      ]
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

  async recordDailyAttempt(
    caseDate: string,
    _userId: string,
    correct: boolean
  ): Promise<{ stats: DailyCaseStats; streak: number }> {
    const res = await this.pool.query(
      `INSERT INTO daily_cases (case_date, seed_json, solution_actor, completion_count, solve_rate)
       VALUES ($1, '{}'::jsonb, 'server', 1, $2)
       ON CONFLICT (case_date) DO UPDATE SET
         completion_count = daily_cases.completion_count + 1,
         solve_rate = ROUND(
           ((daily_cases.solve_rate * daily_cases.completion_count / 100.0) + ($2::numeric / 100.0))
           / (daily_cases.completion_count + 1) * 100.0,
           1
         )
       RETURNING completion_count, solve_rate`,
      [caseDate, correct ? 100 : 0]
    );
    const row = res.rows[0] as { completion_count: number; solve_rate: string };
    const solveRate = Number(row.solve_rate ?? 0);
    return {
      stats: {
        completionCount: row.completion_count,
        correctCount: Math.round((row.completion_count * solveRate) / 100),
        solveRate,
      },
      streak: correct ? 1 : 0,
    };
  }

  async getDailyStats(caseDate: string): Promise<DailyCaseStats> {
    const res = await this.pool.query(
      `SELECT completion_count, solve_rate FROM daily_cases WHERE case_date = $1`,
      [caseDate]
    );
    if (res.rows.length === 0) {
      return { completionCount: 0, correctCount: 0, solveRate: 0 };
    }
    const row = res.rows[0] as { completion_count: number; solve_rate: string };
    const solveRate = Number(row.solve_rate ?? 0);
    return {
      completionCount: row.completion_count,
      correctCount: Math.round((row.completion_count * solveRate) / 100),
      solveRate,
    };
  }

  async createModerationReport(
    report: Omit<StoredModerationReport, 'id' | 'status' | 'createdAt'>
  ): Promise<StoredModerationReport> {
    const id = randomUUID();
    const res = await this.pool.query(
      `INSERT INTO moderation_reports (id, reporter_id, reported_user_id, match_id, category, chat_excerpt)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, reporter_id, reported_user_id, match_id, category, chat_excerpt, status, created_at`,
      [
        id,
        report.reporterId,
        report.reportedUserId,
        report.matchId ?? null,
        report.category,
        report.chatExcerpt ?? null,
      ]
    );
    const row = res.rows[0] as {
      id: string;
      reporter_id: string;
      reported_user_id: string;
      match_id: string | null;
      category: string;
      chat_excerpt: string | null;
      status: 'open' | 'reviewed' | 'resolved';
      created_at: Date;
    };
    return {
      id: row.id,
      reporterId: row.reporter_id,
      reportedUserId: row.reported_user_id,
      matchId: row.match_id ?? undefined,
      category: row.category,
      chatExcerpt: row.chat_excerpt ?? undefined,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async getModerationReports(): Promise<StoredModerationReport[]> {
    const res = await this.pool.query(
      `SELECT id, reporter_id, reported_user_id, match_id, category, chat_excerpt, status, created_at
       FROM moderation_reports ORDER BY created_at DESC LIMIT 100`
    );
    return res.rows.map((row) => ({
      id: row.id as string,
      reporterId: row.reporter_id as string,
      reportedUserId: row.reported_user_id as string,
      matchId: (row.match_id ?? undefined) as string | undefined,
      category: row.category as string,
      chatExcerpt: (row.chat_excerpt ?? undefined) as string | undefined,
      status: row.status as 'open' | 'reviewed' | 'resolved',
      createdAt: row.created_at as Date,
    }));
  }

  async getUserProfileSummary(userId: string): Promise<UserProfileSummary> {
    const res = await this.pool.query(
      `SELECT mp.match_id, mp.role_id, mp.team, mp.result, mp.award_title, m.ended_at
       FROM match_players mp
       JOIN matches m ON m.id = mp.match_id
       WHERE mp.user_id = $1 AND m.ended_at IS NOT NULL
       ORDER BY m.ended_at DESC LIMIT 50`,
      [userId]
    );
    let wins = 0;
    let losses = 0;
    const roleStats: Record<string, { played: number; wins: number }> = {};
    const awardsEarned: Array<{ matchId: string; title: string }> = [];
    const recentMatches: UserProfileSummary['recentMatches'] = [];

    for (const row of res.rows) {
      const result = (row.result as 'WIN' | 'LOSS') ?? 'LOSS';
      if (result === 'WIN') wins += 1;
      else losses += 1;
      const roleId = row.role_id as RoleId;
      const rs = roleStats[roleId] ?? { played: 0, wins: 0 };
      rs.played += 1;
      if (result === 'WIN') rs.wins += 1;
      roleStats[roleId] = rs;
      const awardTitle = (row.award_title ?? undefined) as string | undefined;
      if (awardTitle) {
        awardsEarned.push({ matchId: row.match_id as string, title: awardTitle });
      }
      recentMatches.push({
        matchId: row.match_id as string,
        roleId,
        team: row.team as Team,
        result,
        awardTitle,
        endedAt: row.ended_at as Date,
      });
    }

    const profRes = await this.pool.query(
      `SELECT xp, level, rank_title, medals_json, cosmetics_json
       FROM profiles WHERE user_id = $1`,
      [userId]
    );
    const profRow = profRes.rows[0] as
      | {
          xp: number;
          level: number;
          rank_title: string;
          medals_json: string[] | null;
          cosmetics_json: { headgear?: CosmeticHeadgearId; visorTint?: VisorTintId } | null;
        }
      | undefined;
    const xp = Number(profRow?.xp ?? 0);
    const rank = getRankForXp(xp);
    const medals = Array.isArray(profRow?.medals_json) ? profRow.medals_json : [];
    const unlocked = getUnlockedCosmetics(xp, 0);
    const eqHg = profRow?.cosmetics_json?.headgear ?? 'NONE';
    const eqVt = profRow?.cosmetics_json?.visorTint ?? 'CYAN';

    return {
      userId,
      matchesPlayed: res.rows.length,
      wins,
      losses,
      roleStats,
      awardsEarned,
      recentMatches,
      dailyStreak: 0,
      xp,
      level: rank.level,
      rankTitle: rank.title,
      nextXp: rank.nextXp,
      medals,
      equippedHeadgear: unlocked.headgear.includes(eqHg) ? eqHg : 'NONE',
      equippedVisorTint: unlocked.visorTints.includes(eqVt) ? eqVt : 'CYAN',
      unlockedHeadgear: unlocked.headgear,
      unlockedVisorTints: unlocked.visorTints,
    };
  }

  async awardXp(
    userId: string,
    amount: number,
    medal?: string
  ): Promise<{ xp: number; level: number; rankTitle: string }> {
    const res = await this.pool.query(
      `INSERT INTO profiles (user_id, xp)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET xp = profiles.xp + $2
       RETURNING xp`,
      [userId, Math.round(amount)]
    );
    const xp = Number(res.rows[0]?.xp ?? 0);
    const rank = getRankForXp(xp);
    await this.pool.query(
      `UPDATE profiles SET level = $2, rank_title = $3 WHERE user_id = $1`,
      [userId, rank.level, rank.title]
    );
    if (medal) {
      await this.pool.query(
        `UPDATE profiles
         SET medals_json = CASE
           WHEN medals_json @> to_jsonb($2::text) THEN medals_json
           ELSE medals_json || to_jsonb($2::text)
         END
         WHERE user_id = $1`,
        [userId, medal]
      );
    }
    return { xp, level: rank.level, rankTitle: rank.title };
  }

  async setUserCosmetics(
    userId: string,
    headgear: CosmeticHeadgearId,
    visorTint: VisorTintId
  ): Promise<{ headgear: CosmeticHeadgearId; visorTint: VisorTintId }> {
    await this.pool.query(
      `INSERT INTO profiles (user_id, cosmetics_json)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET cosmetics_json = $2::jsonb`,
      [userId, JSON.stringify({ headgear, visorTint })]
    );
    return { headgear, visorTint };
  }

  async getLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
    const res = await this.pool.query(
      `SELECT u.id, u.display_name, COALESCE(p.xp, 0) AS xp, COALESCE(p.level, 1) AS level,
              COALESCE(p.rank_title, 'Rookie') AS rank_title,
              COALESCE(jsonb_array_length(p.medals_json), 0) AS badge_count,
              COALESCE(stats.matches_played, 0) AS matches_played,
              COALESCE(stats.wins, 0) AS wins
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
       LEFT JOIN (
         SELECT mp.user_id,
                COUNT(*)::int AS matches_played,
                SUM(CASE WHEN mp.result = 'WIN' THEN 1 ELSE 0 END)::int AS wins
         FROM match_players mp
         JOIN matches m ON m.id = mp.match_id
         WHERE m.ended_at IS NOT NULL
         GROUP BY mp.user_id
       ) stats ON stats.user_id = u.id::text
       ORDER BY xp DESC, wins DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((r) => {
      const matchesPlayed = Number(r.matches_played ?? 0);
      const wins = Number(r.wins ?? 0);
      const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;
      return {
        userId: r.id as string,
        displayName: r.display_name as string,
        rankTitle: r.rank_title as string,
        level: Number(r.level),
        xp: Number(r.xp),
        wins,
        matchesPlayed,
        winRate,
        unlockedBadgeCount: Number(r.badge_count),
      };
    });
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
  await pgStore.migrate();
  return pgStore;
}
