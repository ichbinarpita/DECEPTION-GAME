import { MatchEngine, SeededRng } from '@deception/server';
import {
  runBotDiscussionStep,
  runBotMissionStep,
  runBotVotingStep,
  type BotContext,
  type BotPersona,
} from './personas.js';

const TOTAL_MATCHES = 1000;
const SIM_STEP_MS = 2_000;

interface ModeStats {
  matches: number;
  crewWins: number;
  sabWins: number;
  neutralWins: number;
  solvableMatches: number;
  totalDurationMs: number;
  r1Containments: number;
  r1CorrectContainments: number;
  r3Containments: number;
  r3CorrectContainments: number;
  alteredTotal: number;
  alteredCovered: number;
  winReasons: Record<string, number>;
}

function emptyStats(): ModeStats {
  return {
    matches: 0,
    crewWins: 0,
    sabWins: 0,
    neutralWins: 0,
    solvableMatches: 0,
    totalDurationMs: 0,
    r1Containments: 0,
    r1CorrectContainments: 0,
    r3Containments: 0,
    r3CorrectContainments: 0,
    alteredTotal: 0,
    alteredCovered: 0,
    winReasons: {},
  };
}

function pct(num: number, den: number): string {
  if (den === 0) return 'N/A';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function assignPersonas(
  engine: MatchEngine,
  playerIds: string[],
  rng: SeededRng
): Map<string, BotContext> {
  const contexts = new Map<string, BotContext>();
  let crewIdx = 0;
  let sabIdx = 0;
  for (const pid of playerIds) {
    const snap = engine.getSnapshotForPlayer(pid);
    let persona: BotPersona;
    if (snap.myState.team === 'SABOTEUR') {
      persona = sabIdx % 2 === 0 ? 'StealthSab' : 'AggroSab';
      sabIdx += 1;
    } else if (snap.myState.role === 'WHISTLEBLOWER') {
      persona = 'WhistleblowerBot';
    } else {
      persona = crewIdx % 2 === 0 ? 'LogicalCrew' : 'NoisyCrew';
      crewIdx += 1;
    }
    contexts.set(pid, {
      playerId: pid,
      persona,
      rng: new SeededRng(rng.int(1, 2_000_000_000)),
      actionCounter: 0,
      framedTargetId: null,
      sabotagedBlackoutR1: false,
      sabotagedLockR1: false,
      nextActionAtMs: 0,
      lastTaskRound: 0,
    });
  }
  return contexts;
}

function simulateSingleMatch(matchIndex: number, playerCount: number): ReturnType<MatchEngine['getSimulationMetrics']> {
  const rng = new SeededRng(9000 + matchIndex * 37);
  const players = Array.from({ length: playerCount }, (_, i) => ({
    playerId: `p${i + 1}`,
    displayName: `Bot${i + 1}`,
  }));

  const engine = new MatchEngine({
    matchId: `sim_${matchIndex}`,
    players,
    seed: 100_000 + matchIndex,
    preset: 'STANDARD',
  });
  engine.startMatch();

  const contexts = assignPersonas(
    engine,
    players.map((p) => p.playerId),
    rng
  );

  let lastDiscussionRound = -1;
  let lastVotingRound = -1;
  let guard = 0;

  while (engine.getPhase() !== 'ENDED' && guard < 1200) {
    guard += 1;
    const phase = engine.getPhase();
    const round = engine.getRound();
    const nowMs = engine.getNowMs();

    if (phase === 'MISSION') {
      for (const p of players) {
        const snap = engine.getSnapshotForPlayer(p.playerId);
        const ctx = contexts.get(p.playerId)!;
        runBotMissionStep(engine, ctx, snap, nowMs);
      }
      engine.advanceTime(SIM_STEP_MS);
    } else if (phase === 'DISCUSSION') {
      if (lastDiscussionRound !== round) {
        lastDiscussionRound = round;
        // Three passes modeling real Discussion flow:
        // (1) players pin clues, (2) cross-reference & react CONTRADICTS/VOUCH, (3) Analyst audits
        for (let pass = 0; pass < 3; pass++) {
          for (const p of players) {
            const snap = engine.getSnapshotForPlayer(p.playerId);
            const ctx = contexts.get(p.playerId)!;
            runBotDiscussionStep(engine, ctx, snap);
          }
        }
      }
      engine.advanceTime(15_000);
    } else if (phase === 'VOTING') {
      if (lastVotingRound !== round) {
        lastVotingRound = round;
        for (const p of players) {
          if (engine.getPhase() !== 'VOTING') break;
          const snap = engine.getSnapshotForPlayer(p.playerId);
          const ctx = contexts.get(p.playerId)!;
          runBotVotingStep(engine, ctx, snap);
        }
      }
      if (engine.getPhase() === 'VOTING') {
        engine.advanceTime(5_000);
      }
    } else {
      engine.advanceTime(5_000);
    }
  }

  return engine.getSimulationMetrics();
}

function recordStats(target: ModeStats, m: ReturnType<MatchEngine['getSimulationMetrics']>): void {
  target.matches += 1;
  if (m.winningTeam === 'CREW') target.crewWins += 1;
  else if (m.winningTeam === 'SABOTEUR') target.sabWins += 1;
  else if (m.winningTeam === 'NEUTRAL') target.neutralWins += 1;

  if (m.solvability.solvable) target.solvableMatches += 1;
  target.alteredTotal += m.solvability.alteredCount;
  target.alteredCovered += m.solvability.coveredCount;
  target.totalDurationMs += m.durationMs;

  const reason = m.winReason ?? 'UNKNOWN';
  target.winReasons[reason] = (target.winReasons[reason] ?? 0) + 1;

  for (const vr of m.voteResolutions) {
    if (!vr.containedPlayerId) continue;
    const isSab = m.roles[vr.containedPlayerId] === 'SABOTEUR';
    if (vr.round === 1) {
      target.r1Containments += 1;
      if (isSab) target.r1CorrectContainments += 1;
    } else if (vr.round === 3) {
      target.r3Containments += 1;
      if (isSab) target.r3CorrectContainments += 1;
    }
  }
}

function main(): void {
  const startWall = Date.now();
  const overall = emptyStats();
  const bySize = new Map<number, ModeStats>([
    [4, emptyStats()],
    [6, emptyStats()],
    [8, emptyStats()],
  ]);

  const sizes = [4, 6, 8];
  for (let i = 0; i < TOTAL_MATCHES; i++) {
    const playerCount = sizes[i % sizes.length]!;
    const metrics = simulateSingleMatch(i, playerCount);
    recordStats(overall, metrics);
    recordStats(bySize.get(playerCount)!, metrics);
  }

  const elapsedSec = ((Date.now() - startWall) / 1000).toFixed(2);
  const avgMin = overall.totalDurationMs / overall.matches / 60_000;

  console.log('\n================================================================');
  console.log('  DECEPTION v2.0 — 1,000-Match Headless Sim-Bot KPI Report');
  console.log('================================================================');
  console.log(`Matches Executed : ${overall.matches} (${elapsedSec}s wall time)`);
  console.log(`Win Split        : Crew ${pct(overall.crewWins, overall.matches)} | Saboteur ${pct(overall.sabWins, overall.matches)} | Neutral ${pct(overall.neutralWins, overall.matches)}`);
  console.log(`Saboteur by Mode : 4p ${pct(bySize.get(4)!.sabWins, bySize.get(4)!.matches)} | 6p ${pct(bySize.get(6)!.sabWins, bySize.get(6)!.matches)} | 8p ${pct(bySize.get(8)!.sabWins, bySize.get(8)!.matches)}`);
  console.log('----------------------------------------------------------------');
  console.log(`Saboteur Win Rate       : ${pct(overall.sabWins, overall.matches).padEnd(8)} [Target: 42% - 48%]`);
  console.log(`Solvability Chain Rate  : ${pct(overall.solvableMatches, overall.matches).padEnd(8)} [Target: >= 85%]`);
  console.log(`Forged Clues Covered    : ${overall.alteredCovered}/${overall.alteredTotal} (${pct(overall.alteredCovered, overall.alteredTotal)})`);
  console.log(`Average Match Duration  : ${avgMin.toFixed(2)} min [Target: 10.0 - 13.0 min]`);
  console.log(`R1 Containment Accuracy : ${pct(overall.r1CorrectContainments, overall.r1Containments).padEnd(8)} [Target: 30% - 40%] (n=${overall.r1Containments})`);
  console.log(`R3 Containment Accuracy : ${pct(overall.r3CorrectContainments, overall.r3Containments).padEnd(8)} [Target: >= 65%] (n=${overall.r3Containments})`);
  console.log('----------------------------------------------------------------');
  console.log('Win Reasons Breakdown:');
  for (const [reason, count] of Object.entries(overall.winReasons).sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${reason.padEnd(32)} ${count} (${pct(count, overall.matches)})`);
  }
  console.log('Per-Mode Win Breakdown:');
  for (const size of sizes) {
    const s = bySize.get(size)!;
    const summary = Object.entries(s.winReasons)
      .sort((a, b) => b[1] - a[1])
      .map(([r, c]) => `${r}=${c}`)
      .join(', ');
    console.log(`  [${size}p] Sab=${pct(s.sabWins, s.matches)} Crew=${pct(s.crewWins, s.matches)} Neu=${pct(s.neutralWins, s.matches)} | ${summary}`);
  }
  console.log('================================================================\n');
}

main();
