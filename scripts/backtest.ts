/**
 * Backtest + calibrate the model on historical internationals.
 *
 * - Elo is evolved chronologically over the full dataset (warm-up), so every
 *   evaluated match uses only PRE-match information (no leakage).
 * - Goal params (mu, beta, rho) are fit on TRAIN by coordinate descent.
 * - Elo K and home advantage (HFA) are selected on VALIDATION.
 * - Final metrics are reported on a held-out TEST window (2022 WC + recent),
 *   untouched by any fitting/selection.
 *
 * Prints the fitted params to bake into lib/params.ts.
 */
import { loadMatches, runElo, type IntlMatch } from "../lib/intl-data";

const TRAIN_START = "2008-01-01";
const VAL_START = "2019-01-01";
const TEST_START = "2022-06-01";

type Tuple = { date: string; diff: number; hg: number; ag: number };
type Bucket = { train: Tuple[]; val: Tuple[]; test: Tuple[] };

interface GoalParams {
  mu: number;
  beta: number;
  rho: number;
  n: number;
}

/* ---- fast allocation-light evaluator (mirrors lib/model.ts exactly) ------ */

const MAXN = 10;
const hp = new Float64Array(MAXN + 1);
const ap = new Float64Array(MAXN + 1);

function fillPmf(arr: Float64Array, lambda: number, n: number) {
  let f = 1;
  for (let k = 0; k <= n; k++) {
    if (k >= 2) f *= k;
    arr[k] = (Math.exp(-lambda) * Math.pow(lambda, k)) / f;
  }
}
function tau(i: number, j: number, lh: number, la: number, rho: number) {
  if (i === 0 && j === 0) return 1 - lh * la * rho;
  if (i === 0 && j === 1) return 1 + lh * rho;
  if (i === 1 && j === 0) return 1 + la * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}
function lambdasOf(diff: number, p: GoalParams) {
  const s = (p.beta * diff) / 400;
  const lh = Math.min(6, Math.max(0.05, Math.exp(p.mu + s / 2)));
  const la = Math.min(6, Math.max(0.05, Math.exp(p.mu - s / 2)));
  return { lh, la };
}

/** Returns {h,d,a, total, lh, la}. */
function eval3(diff: number, p: GoalParams) {
  const { lh, la } = lambdasOf(diff, p);
  const n = p.n;
  fillPmf(hp, lh, n);
  fillPmf(ap, la, n);
  let sumH = 0,
    sumA = 0;
  for (let k = 0; k <= n; k++) {
    sumH += hp[k];
    sumA += ap[k];
  }
  // independent W/D/L
  let home = 0,
    draw = 0;
  for (let i = 0; i <= n; i++) {
    draw += hp[i] * ap[i];
    let cj = 0;
    for (let j = 0; j < i; j++) cj += ap[j];
    home += hp[i] * cj;
  }
  let baseTotal = sumH * sumA;
  let away = baseTotal - home - draw;
  // Dixon-Coles correction on the four low cells
  const cells: [number, number][] = [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ];
  let total = baseTotal;
  for (const [i, j] of cells) {
    const delta = hp[i] * ap[j] * (tau(i, j, lh, la, p.rho) - 1);
    total += delta;
    if (i > j) home += delta;
    else if (i === j) draw += delta;
    else away += delta;
  }
  return { h: home / total, d: draw / total, a: away / total, lh, la, total };
}

function rpsOf(h: number, d: number, a: number, hg: number, ag: number) {
  const o = hg > ag ? [1, 0, 0] : hg === ag ? [0, 1, 0] : [0, 0, 1];
  const cp0 = h,
    cp1 = h + d;
  const co0 = o[0],
    co1 = o[0] + o[1];
  return ((cp0 - co0) ** 2 + (cp1 - co1) ** 2) / 2;
}

function meanRps(t: Tuple[], p: GoalParams) {
  let s = 0;
  for (const x of t) {
    const r = eval3(x.diff, p);
    s += rpsOf(r.h, r.d, r.a, x.hg, x.ag);
  }
  return s / t.length;
}

/** scoreline negative log-likelihood (the natural objective for rho). */
function scoreNll(t: Tuple[], p: GoalParams) {
  let s = 0;
  const n = p.n;
  for (const x of t) {
    const { lh, la } = lambdasOf(x.diff, p);
    fillPmf(hp, lh, n);
    fillPmf(ap, la, n);
    let sumH = 0,
      sumA = 0;
    for (let k = 0; k <= n; k++) {
      sumH += hp[k];
      sumA += ap[k];
    }
    let total = sumH * sumA;
    const cells: [number, number][] = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    for (const [i, j] of cells)
      total += hp[i] * ap[j] * (tau(i, j, lh, la, p.rho) - 1);
    const ii = Math.min(x.hg, n),
      jj = Math.min(x.ag, n);
    const prob = (hp[ii] * ap[jj] * tau(ii, jj, lh, la, p.rho)) / total;
    s += -Math.log(Math.max(prob, 1e-12));
  }
  return s / t.length;
}

function range(lo: number, hi: number, step: number) {
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

/** Coordinate descent: mu,beta on RPS; rho on score-NLL. */
function fitGoal(train: Tuple[]): GoalParams {
  let p: GoalParams = { mu: 0.3, beta: 1.0, rho: -0.1, n: 8 };
  for (let round = 0; round < 3; round++) {
    let best = meanRps(train, p);
    for (const mu of range(0.1, 0.5, 0.05)) {
      const r = meanRps(train, { ...p, mu });
      if (r < best) {
        best = r;
        p = { ...p, mu };
      }
    }
    best = meanRps(train, p);
    for (const beta of range(0.5, 1.8, 0.1)) {
      const r = meanRps(train, { ...p, beta });
      if (r < best) {
        best = r;
        p = { ...p, beta };
      }
    }
    let bestNll = scoreNll(train, p);
    for (const rho of range(-0.2, 0.05, 0.02)) {
      const r = scoreNll(train, { ...p, rho });
      if (r < bestNll) {
        bestNll = r;
        p = { ...p, rho };
      }
    }
  }
  return p;
}

function collect(matches: IntlMatch[], k: number, hfa: number): Bucket {
  const b: Bucket = { train: [], val: [], test: [] };
  runElo(matches, {
    k,
    hfaElo: hfa,
    onMatch: ({ m, eloHome, eloAway, hfa }) => {
      if (m.date < TRAIN_START) return;
      const t: Tuple = {
        date: m.date,
        diff: eloHome + hfa - eloAway,
        hg: m.hg,
        ag: m.ag,
      };
      if (m.date < VAL_START) b.train.push(t);
      else if (m.date < TEST_START) b.val.push(t);
      else b.test.push(t);
    },
  });
  return b;
}

async function main() {
  console.log("Loading internationals…");
  const matches = await loadMatches();
  console.log(`${matches.length} played matches.`);

  const Ks = [25, 35, 45, 60];
  const HFAs = [40, 60, 80, 100];

  let bestSel: {
    k: number;
    hfa: number;
    gp: GoalParams;
    valRps: number;
  } | null = null;

  for (const k of Ks) {
    for (const hfa of HFAs) {
      const b = collect(matches, k, hfa);
      const gp = fitGoal(b.train);
      const valRps = meanRps(b.val, gp);
      console.log(
        `K=${k} HFA=${hfa} -> mu=${gp.mu} beta=${gp.beta} rho=${gp.rho} | val RPS ${valRps.toFixed(4)}`
      );
      if (!bestSel || valRps < bestSel.valRps)
        bestSel = { k, hfa, gp, valRps };
    }
  }

  const { k, hfa, gp } = bestSel!;
  // final held-out evaluation
  const b = collect(matches, k, hfa);
  const test = b.test;
  let rps = 0,
    ll = 0,
    brier = 0,
    correct = 0,
    predDraw = 0,
    actDraw = 0;
  const bins = Array.from({ length: 10 }, () => ({ sum: 0, hit: 0, n: 0 }));
  for (const x of test) {
    const r = eval3(x.diff, gp);
    rps += rpsOf(r.h, r.d, r.a, x.hg, x.ag);
    const res = x.hg > x.ag ? "h" : x.hg === x.ag ? "d" : "a";
    ll += -Math.log(Math.max(res === "h" ? r.h : res === "d" ? r.d : r.a, 1e-12));
    const oh = res === "h" ? 1 : 0,
      od = res === "d" ? 1 : 0,
      oa = res === "a" ? 1 : 0;
    brier += (r.h - oh) ** 2 + (r.d - od) ** 2 + (r.a - oa) ** 2;
    const pick = r.h >= r.d && r.h >= r.a ? "h" : r.a >= r.d ? "a" : "d";
    if (pick === res) correct++;
    predDraw += r.d;
    if (res === "d") actDraw++;
    // calibration on P(home win)
    const bi = Math.min(9, Math.floor(r.h * 10));
    bins[bi].sum += r.h;
    bins[bi].hit += oh;
    bins[bi].n++;
  }
  const N = test.length;
  // uniform baseline
  let rpsUnif = 0;
  for (const x of test) rpsUnif += rpsOf(1 / 3, 1 / 3, 1 / 3, x.hg, x.ag);

  console.log("\n===== HELD-OUT TEST (", TEST_START, "→ now,", N, "matches) =====");
  console.log(`Selected: K=${k} HFA=${hfa} mu=${gp.mu} beta=${gp.beta} rho=${gp.rho}`);
  console.log(`RPS         ${(rps / N).toFixed(4)}   (uniform ${(rpsUnif / N).toFixed(4)})`);
  console.log(`Log-loss    ${(ll / N).toFixed(4)}   (uniform ${Math.log(3).toFixed(4)})`);
  console.log(`Brier       ${(brier / N).toFixed(4)}`);
  console.log(`Outcome acc ${((correct / N) * 100).toFixed(1)}%`);
  console.log(`Draw rate   pred ${(predDraw / N * 100).toFixed(1)}%  actual ${(actDraw / N * 100).toFixed(1)}%`);
  console.log("\nCalibration of P(home win):");
  console.log(" bin   pred   actual    n");
  bins.forEach((bn, i) => {
    if (bn.n === 0) return;
    console.log(
      `  .${i}   ${(bn.sum / bn.n).toFixed(3)}  ${(bn.hit / bn.n).toFixed(3)}  ${bn.n}`
    );
  });

  console.log("\n>>> Bake into lib/params.ts:");
  console.log(
    `   mu: ${gp.mu}, beta: ${gp.beta}, rho: ${gp.rho}, eloK: ${k}, eloHFA: ${hfa}, hostHFA: ${hfa}`
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
