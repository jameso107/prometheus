/**
 * Elo + Poisson match model.
 *
 * 1. Elo difference (plus a small home-side nudge) -> expected goal supremacy.
 * 2. Supremacy splits a base scoring rate into two Poisson means (lambda).
 * 3. The Poisson grid gives win/draw/loss probabilities, the modal scoreline,
 *    expected goals, and a possession estimate.
 */

const HOME_NUDGE_ELO = 20; // designated "home" side at a (mostly neutral) WC
const BASE_GOALS = 1.35; // avg goals per team in a WC group game
const ELO_TO_GOALS = 0.0045; // ~0.45 goal edge per 100 Elo
const GRID = 9; // score grid 0..9

export interface ModelResult {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  lambdaHome: number;
  lambdaAway: number;
  predHomeScore: number; // expected (mean) goals
  predAwayScore: number;
  modeHome: number; // most likely scoreline
  modeAway: number;
  homePossession: number;
  awayPossession: number;
  confidence: number;
  topScorelines: { home: number; away: number; prob: number }[];
}

function poissonPmf(k: number, lambda: number): number {
  let f = 1;
  for (let i = 2; i <= k; i++) f *= i;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / f;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

export function predictMatch(eloHome: number, eloAway: number): ModelResult {
  const diff = eloHome + HOME_NUDGE_ELO - eloAway;
  const supremacy = diff * ELO_TO_GOALS;

  const lambdaHome = clamp(BASE_GOALS + supremacy / 2, 0.18, 4.5);
  const lambdaAway = clamp(BASE_GOALS - supremacy / 2, 0.18, 4.5);

  const homePmf = Array.from({ length: GRID + 1 }, (_, i) =>
    poissonPmf(i, lambdaHome)
  );
  const awayPmf = Array.from({ length: GRID + 1 }, (_, j) =>
    poissonPmf(j, lambdaAway)
  );

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let best = { home: 0, away: 0, prob: -1 };
  const cells: { home: number; away: number; prob: number }[] = [];

  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      const p = homePmf[i] * awayPmf[j];
      cells.push({ home: i, away: j, prob: p });
      if (i > j) homeWin += p;
      else if (i === j) draw += p;
      else awayWin += p;
      if (p > best.prob) best = { home: i, away: j, prob: p };
    }
  }

  // normalize (grid truncation loses a little mass)
  const total = homeWin + draw + awayWin || 1;
  homeWin /= total;
  draw /= total;
  awayWin /= total;

  const topScorelines = cells
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 6)
    .map((c) => ({ home: c.home, away: c.away, prob: c.prob / total }));

  // possession skew from Elo difference
  const homePossession = Math.round(clamp(50 + diff * 0.045, 28, 72));
  const awayPossession = 100 - homePossession;

  // confidence = how far the strongest outcome sits above random (1/3)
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
    awayPossession,
    confidence,
    topScorelines,
  };
}

/** Standard Elo update after a finished match. Returns new ratings. */
export function updateElo(
  eloHome: number,
  eloAway: number,
  homeGoals: number,
  awayGoals: number
): { home: number; away: number } {
  const expHome =
    1 / (1 + Math.pow(10, -(eloHome + HOME_NUDGE_ELO - eloAway) / 400));
  const scoreHome = homeGoals > awayGoals ? 1 : homeGoals === awayGoals ? 0.5 : 0;

  // World-football-Elo style K with goal-difference weighting
  const gd = Math.abs(homeGoals - awayGoals);
  const gdMult = gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
  const K = 40 * gdMult; // 40 = World Cup weight

  const delta = K * (scoreHome - expHome);
  return { home: eloHome + delta, away: eloAway - delta };
}

/** Multiclass Brier score for a finished match (lower is better, 0..2). */
export function brierScore(
  probs: { home: number; draw: number; away: number },
  winner: "HOME_TEAM" | "AWAY_TEAM" | "DRAW"
): number {
  const o = {
    home: winner === "HOME_TEAM" ? 1 : 0,
    draw: winner === "DRAW" ? 1 : 0,
    away: winner === "AWAY_TEAM" ? 1 : 0,
  };
  return (
    (probs.home - o.home) ** 2 +
    (probs.draw - o.draw) ** 2 +
    (probs.away - o.away) ** 2
  );
}
