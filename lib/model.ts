/**
 * Goal model: Elo gap -> two Poisson scoring rates (log-linear), with a
 * Dixon-Coles low-score correction. Produces analytic W/D/L probabilities,
 * expected goals, the modal scoreline, and (via Monte Carlo) richer markets
 * and knockout advancement.
 */
import { PARAMS, type ModelParams } from "./params";

export interface Outcome3 {
  home: number;
  draw: number;
  away: number;
}

export interface ModelResult {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  lambdaHome: number;
  lambdaAway: number;
  predHomeScore: number;
  predAwayScore: number;
  modeHome: number;
  modeAway: number;
  homePossession: number;
  awayPossession: number;
  confidence: number;
  topScorelines: { home: number; away: number; prob: number }[];
}

export interface SimResult {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  pBtts: number;
  pOver25: number;
  pUnder25: number;
  pHomeCs: number; // home clean sheet
  pAwayCs: number;
  pHomeAdvance: number | null; // knockout only
  pAwayAdvance: number | null;
  sims: number;
}

function factorial(k: number): number {
  let f = 1;
  for (let i = 2; i <= k; i++) f *= i;
  return f;
}
function poissonPmf(k: number, lambda: number): number {
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / factorial(k);
}
function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

/** Dixon-Coles tau adjustment for the four low-score cells. */
function dcTau(
  i: number,
  j: number,
  lh: number,
  la: number,
  rho: number
): number {
  if (i === 0 && j === 0) return 1 - lh * la * rho;
  if (i === 0 && j === 1) return 1 + lh * rho;
  if (i === 1 && j === 0) return 1 + la * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}

/** Scoring rates from an effective Elo gap (host/enrichment already folded in). */
export function lambdas(
  effEloHome: number,
  effEloAway: number,
  p: ModelParams = PARAMS
): { lambdaHome: number; lambdaAway: number } {
  const supremacy = (p.beta * (effEloHome - effEloAway)) / 400;
  return {
    lambdaHome: clamp(Math.exp(p.mu + supremacy / 2), 0.05, 6),
    lambdaAway: clamp(Math.exp(p.mu - supremacy / 2), 0.05, 6),
  };
}

/** Normalized Dixon-Coles joint score distribution over a 0..maxGoals grid. */
export function scoreMatrix(
  lh: number,
  la: number,
  p: ModelParams = PARAMS
): number[][] {
  const n = p.maxGoals;
  const hp = Array.from({ length: n + 1 }, (_, i) => poissonPmf(i, lh));
  const ap = Array.from({ length: n + 1 }, (_, j) => poissonPmf(j, la));
  const grid: number[][] = [];
  let total = 0;
  for (let i = 0; i <= n; i++) {
    grid[i] = [];
    for (let j = 0; j <= n; j++) {
      const v = hp[i] * ap[j] * dcTau(i, j, lh, la, p.rho);
      grid[i][j] = v;
      total += v;
    }
  }
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) grid[i][j] /= total;
  return grid;
}

/** Analytic W/D/L + scoreline summary from the joint distribution. */
export function predictMatch(
  effEloHome: number,
  effEloAway: number,
  p: ModelParams = PARAMS
): ModelResult {
  const { lambdaHome, lambdaAway } = lambdas(effEloHome, effEloAway, p);
  const grid = scoreMatrix(lambdaHome, lambdaAway, p);
  const n = p.maxGoals;

  let homeWin = 0,
    draw = 0,
    awayWin = 0;
  let best = { home: 0, away: 0, prob: -1 };
  const cells: { home: number; away: number; prob: number }[] = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const pr = grid[i][j];
      cells.push({ home: i, away: j, prob: pr });
      if (i > j) homeWin += pr;
      else if (i === j) draw += pr;
      else awayWin += pr;
      if (pr > best.prob) best = { home: i, away: j, prob: pr };
    }
  }

  const topScorelines = cells
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 6)
    .map((c) => ({ home: c.home, away: c.away, prob: c.prob }));

  const diff = effEloHome - effEloAway;
  const homePossession = Math.round(clamp(50 + diff * 0.045, 28, 72));
  const maxProb = Math.max(homeWin, draw, awayWin);
  const confidence = clamp((maxProb - 1 / 3) / (1 - 1 / 3), 0, 1);

  return {
    homeWinProb: homeWin,
    drawProb: draw,
    awayWinProb: awayWin,
    lambdaHome,
    lambdaAway,
    predHomeScore: lambdaHome,
    predAwayScore: lambdaAway,
    modeHome: best.home,
    modeAway: best.away,
    homePossession,
    awayPossession: 100 - homePossession,
    confidence,
    topScorelines,
  };
}

/**
 * Monte Carlo simulation of a single match. Samples scorelines from the
 * Dixon-Coles joint, derives auxiliary markets, and (for knockout stages)
 * resolves draws via extra time + penalties to give advancement probabilities.
 */
export function simulateMatch(
  effEloHome: number,
  effEloAway: number,
  opts: { knockout?: boolean; sims?: number; params?: ModelParams } = {}
): SimResult {
  const p = opts.params ?? PARAMS;
  const sims = opts.sims ?? 10000;
  const { lambdaHome, lambdaAway } = lambdas(effEloHome, effEloAway, p);
  const grid = scoreMatrix(lambdaHome, lambdaAway, p);
  const n = p.maxGoals;

  // flatten to a cumulative distribution for sampling
  const flat: { i: number; j: number; cum: number }[] = [];
  let cum = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      cum += grid[i][j];
      flat.push({ i, j, cum });
    }
  }
  const sample = () => {
    const u = Math.random() * cum;
    // linear scan is fine for ~121 cells
    for (const c of flat) if (u <= c.cum) return c;
    return flat[flat.length - 1];
  };

  // penalty-shootout edge from the Elo gap (capped ~ +/-10%)
  const penHome =
    0.5 + clamp((effEloHome - effEloAway) / 4000, -0.1, 0.1);
  const etRate = 30 / 90; // extra time ~ a third of a match

  let hw = 0,
    dr = 0,
    aw = 0,
    btts = 0,
    over = 0,
    hcs = 0,
    acs = 0,
    hAdv = 0,
    aAdv = 0;

  for (let s = 0; s < sims; s++) {
    const { i, j } = sample();
    if (i > j) hw++;
    else if (i === j) dr++;
    else aw++;
    if (i > 0 && j > 0) btts++;
    if (i + j > 2.5) over++;
    if (j === 0) hcs++;
    if (i === 0) acs++;

    if (opts.knockout) {
      let hi = i,
        hj = j;
      if (hi === hj) {
        // extra time
        hi += poissonSample(lambdaHome * etRate);
        hj += poissonSample(lambdaAway * etRate);
      }
      if (hi > hj) hAdv++;
      else if (hi < hj) aAdv++;
      else Math.random() < penHome ? hAdv++ : aAdv++;
    }
  }

  return {
    homeWinProb: hw / sims,
    drawProb: dr / sims,
    awayWinProb: aw / sims,
    pBtts: btts / sims,
    pOver25: over / sims,
    pUnder25: 1 - over / sims,
    pHomeCs: hcs / sims,
    pAwayCs: acs / sims,
    pHomeAdvance: opts.knockout ? hAdv / sims : null,
    pAwayAdvance: opts.knockout ? aAdv / sims : null,
    sims,
  };
}

function poissonSample(lambda: number): number {
  // Knuth's algorithm (lambda is small here)
  const L = Math.exp(-lambda);
  let k = 0,
    pr = 1;
  do {
    k++;
    pr *= Math.random();
  } while (pr > L);
  return k - 1;
}

/* --------------------------------- Elo ------------------------------------- */

/** Expected home score given Elo gap + applied home advantage (Elo pts). */
export function eloExpected(eloHome: number, eloAway: number, hfa: number) {
  return 1 / (1 + Math.pow(10, -(eloHome + hfa - eloAway) / 400));
}

/** World-football-Elo update with goal-difference weighting. */
export function updateElo(
  eloHome: number,
  eloAway: number,
  homeGoals: number,
  awayGoals: number,
  hfa: number,
  k: number
): { home: number; away: number } {
  const exp = eloExpected(eloHome, eloAway, hfa);
  const scoreHome =
    homeGoals > awayGoals ? 1 : homeGoals === awayGoals ? 0.5 : 0;
  const gd = Math.abs(homeGoals - awayGoals);
  const gdMult = gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
  const delta = k * gdMult * (scoreHome - exp);
  return { home: eloHome + delta, away: eloAway - delta };
}

/* --------------------------- scoring rules --------------------------------- */

type Result = "HOME_TEAM" | "AWAY_TEAM" | "DRAW";

export function brierScore(p: Outcome3, winner: Result): number {
  const o = {
    home: winner === "HOME_TEAM" ? 1 : 0,
    draw: winner === "DRAW" ? 1 : 0,
    away: winner === "AWAY_TEAM" ? 1 : 0,
  };
  return (p.home - o.home) ** 2 + (p.draw - o.draw) ** 2 + (p.away - o.away) ** 2;
}

/** Ranked Probability Score for ordered [home, draw, away]. 0 = perfect. */
export function rps(p: Outcome3, winner: Result): number {
  const o =
    winner === "HOME_TEAM"
      ? [1, 0, 0]
      : winner === "DRAW"
        ? [0, 1, 0]
        : [0, 0, 1];
  const cp = [p.home, p.home + p.draw];
  const co = [o[0], o[0] + o[1]];
  return ((cp[0] - co[0]) ** 2 + (cp[1] - co[1]) ** 2) / 2;
}

export function logLoss(p: Outcome3, winner: Result): number {
  const eps = 1e-12;
  const pa =
    winner === "HOME_TEAM" ? p.home : winner === "DRAW" ? p.draw : p.away;
  return -Math.log(clamp(pa, eps, 1));
}
