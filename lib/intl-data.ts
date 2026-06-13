/**
 * Loads the public martj42 "international football results" dataset and runs
 * Elo through history. Used to (a) seed data-driven current ratings and
 * (b) backtest/calibrate the model.
 *
 * Dataset: https://github.com/martj42/international_results (CC0-ish, public).
 */
import { updateElo } from "./model";

const RESULTS_URL =
  "https://raw.githubusercontent.com/martj42/international_results/master/results.csv";

export interface IntlMatch {
  date: string; // yyyy-mm-dd
  home: string; // canonical key
  away: string;
  hg: number;
  ag: number;
  tournament: string;
  neutral: boolean;
}

/** Unify naming differences between football-data.org and the dataset. */
const ALIASES: Record<string, string> = {
  "cape verde islands": "cape verde",
  "congo dr": "dr congo",
  "czechia": "czech republic",
  "bosnia-herzegovina": "bosnia and herzegovina",
  "korea republic": "south korea",
  "korea dpr": "north korea",
  "ir iran": "iran",
  "chinese taipei": "taiwan",
  "usa": "united states",
};

export function canon(name: string): string {
  // strip combining diacritical marks (U+0300..U+036F) by code point
  const decomposed = name.normalize("NFD");
  let stripped = "";
  for (const ch of decomposed) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x0300 && cp <= 0x036f) continue;
    stripped += ch;
  }
  let s = stripped.toLowerCase().trim().replace(/\s+/g, " ");
  if (ALIASES[s]) s = ALIASES[s];
  return s;
}

export async function loadMatches(): Promise<IntlMatch[]> {
  const res = await fetch(RESULTS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`internationals dataset ${res.status}`);
  const text = await res.text();
  const lines = text.split("\n");
  const out: IntlMatch[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const c = line.split(",");
    if (c.length < 9) continue;
    const hg = Number(c[3]);
    const ag = Number(c[4]);
    if (!Number.isFinite(hg) || !Number.isFinite(ag)) continue; // skip NA / future
    out.push({
      date: c[0],
      home: canon(c[1]),
      away: canon(c[2]),
      hg,
      ag,
      tournament: c[5],
      neutral: c[8]?.trim().toUpperCase() === "TRUE",
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export interface EloMatchView {
  m: IntlMatch;
  eloHome: number;
  eloAway: number;
  hfa: number; // applied home advantage (0 if neutral)
}

/**
 * Run Elo chronologically. `onMatch` fires with the PRE-match ratings (no
 * leakage) so callers can collect evaluation tuples. Returns final ratings.
 */
export function runElo(
  matches: IntlMatch[],
  opts: {
    k: number;
    hfaElo: number;
    onMatch?: (v: EloMatchView) => void;
    start?: number; // initial rating
  }
): Map<string, number> {
  const ratings = new Map<string, number>();
  const get = (t: string) => ratings.get(t) ?? (opts.start ?? 1500);
  for (const m of matches) {
    const eloHome = get(m.home);
    const eloAway = get(m.away);
    const hfa = m.neutral ? 0 : opts.hfaElo;
    opts.onMatch?.({ m, eloHome, eloAway, hfa });
    const upd = updateElo(eloHome, eloAway, m.hg, m.ag, hfa, opts.k);
    ratings.set(m.home, upd.home);
    ratings.set(m.away, upd.away);
  }
  return ratings;
}
