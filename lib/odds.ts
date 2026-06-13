/**
 * The Odds API (the-odds-api.com) market baseline.
 * Fetches H2H odds, de-vigs each bookmaker proportionally, averages across
 * books, matches events to our fixtures, and stores implied probabilities.
 */
import { supabase } from "./supabase";
import { canon } from "./intl-data";
import type { Json } from "./database.types";

interface OddsOutcome {
  name: string;
  price: number;
}
interface OddsEvent {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: {
    key: string;
    markets: { key: string; outcomes: OddsOutcome[] }[];
  }[];
}

export interface DevigOdds {
  home: number;
  draw: number;
  away: number;
  books: number;
}

export function hasOddsKey(): boolean {
  return Boolean(process.env.ODDS_API_KEY);
}

export async function fetchWorldCupOdds(): Promise<OddsEvent[]> {
  const key = process.env.ODDS_API_KEY;
  if (!key) throw new Error("ODDS_API_KEY not set");
  const sport = process.env.ODDS_SPORT_KEY || "soccer_fifa_world_cup";
  const regions = process.env.ODDS_REGIONS || "us,uk,eu";
  const url = `https://api.the-odds-api.com/v4/sports/${sport}/odds?regions=${regions}&markets=h2h&oddsFormat=decimal&apiKey=${key}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`odds api ${res.status}: ${body.slice(0, 160)}`);
  }
  const remaining = res.headers.get("x-requests-remaining");
  if (remaining) console.log(`Odds API requests remaining: ${remaining}`);
  return (await res.json()) as OddsEvent[];
}

/** De-vig one event by averaging proportionally-normalized book probabilities. */
function devigEvent(ev: OddsEvent): DevigOdds | null {
  const homeC = canon(ev.home_team);
  const awayC = canon(ev.away_team);
  let h = 0,
    d = 0,
    a = 0,
    books = 0;
  for (const bk of ev.bookmakers) {
    const m = bk.markets.find((x) => x.key === "h2h");
    if (!m) continue;
    let ph = 0,
      pd = 0,
      pa = 0;
    for (const o of m.outcomes) {
      if (!o.price || o.price <= 1) continue;
      const imp = 1 / o.price;
      const oc = canon(o.name);
      if (oc === homeC) ph = imp;
      else if (oc === awayC) pa = imp;
      else pd = imp; // "Draw"
    }
    const sum = ph + pd + pa;
    if (sum <= 0 || ph === 0 || pa === 0) continue; // need a complete 1X2
    h += ph / sum;
    d += pd / sum;
    a += pa / sum;
    books++;
  }
  if (books === 0) return null;
  return { home: h / books, draw: d / books, away: a / books, books };
}

/** Blend model and (optional) de-vigged market probabilities. */
export function blend(
  model: { h: number; d: number; a: number },
  market: { h: number; d: number; a: number } | null,
  modelWeight: number
): { h: number; d: number; a: number } {
  if (!market) return model;
  const w = modelWeight;
  const h = w * model.h + (1 - w) * market.h;
  const d = w * model.d + (1 - w) * market.d;
  const a = w * model.a + (1 - w) * market.a;
  const s = h + d + a || 1;
  return { h: h / s, d: d / s, a: a / s };
}

/** Fetch, de-vig, match to fixtures, and store latest + snapshot. */
export async function storeOdds(): Promise<{
  events: number;
  matched: number;
}> {
  const events = await fetchWorldCupOdds();
  const { data: matches } = await supabase
    .from("matches")
    .select(
      "id, utc_date, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name)"
    )
    .neq("status", "FINISHED");

  type Row = {
    id: number;
    utc_date: string;
    home: { name: string } | null;
    away: { name: string } | null;
  };
  const rows = (matches ?? []) as unknown as Row[];

  let matched = 0;
  for (const ev of events) {
    const dv = devigEvent(ev);
    if (!dv) continue;
    const evHome = canon(ev.home_team);
    const evAway = canon(ev.away_team);
    const evTime = new Date(ev.commence_time).getTime();

    // match by team pair (order-insensitive) + nearest kickoff within 3 days
    let best: { row: Row; dt: number } | null = null;
    for (const r of rows) {
      const rh = canon(r.home?.name ?? "");
      const ra = canon(r.away?.name ?? "");
      const samePair =
        (rh === evHome && ra === evAway) || (rh === evAway && ra === evHome);
      if (!samePair) continue;
      const dt = Math.abs(new Date(r.utc_date).getTime() - evTime);
      if (dt > 3 * 864e5) continue;
      if (!best || dt < best.dt) best = { row: r, dt };
    }
    if (!best) continue;

    // align home/away orientation to OUR fixture
    const rh = canon(best.row.home?.name ?? "");
    const flip = rh === evAway && rh !== evHome;
    const home = flip ? dv.away : dv.home;
    const away = flip ? dv.home : dv.away;

    await supabase
      .from("matches")
      .update({
        mkt_home_prob: home,
        mkt_draw_prob: dv.draw,
        mkt_away_prob: away,
        mkt_books: dv.books,
        mkt_updated_at: new Date().toISOString(),
      })
      .eq("id", best.row.id);
    await supabase.from("odds_snapshots").insert({
      match_id: best.row.id,
      home_prob: home,
      draw_prob: dv.draw,
      away_prob: away,
      books: dv.books,
      raw: ev as unknown as Json,
    });
    matched++;
  }
  await supabase
    .from("sync_log")
    .insert({ kind: "odds", detail: `${events.length} events, ${matched} matched` });
  return { events: events.length, matched };
}
