import { supabase } from "./supabase";
import type { Tables } from "./database.types";

export type Team = Tables<"teams">;
export type Match = Tables<"matches">;
export type Prediction = Tables<"predictions">;
export type NewsItem = Tables<"news_items">;
export type Enrichment = Tables<"match_enrichment">;

export type MatchFull = Match & {
  home: Team | null;
  away: Team | null;
  prediction: Prediction | null;
};

const MATCH_SELECT =
  "*, home:teams!matches_home_team_id_fkey(*), away:teams!matches_away_team_id_fkey(*)";

async function attachPredictions(rows: (Match & { home: Team | null; away: Team | null })[]): Promise<MatchFull[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const { data: preds } = await supabase
    .from("predictions")
    .select("*")
    .in("match_id", ids)
    .eq("is_latest", true);
  const byMatch = new Map<number, Prediction>();
  for (const p of preds ?? []) byMatch.set(p.match_id, p);
  return rows.map((r) => ({ ...r, prediction: byMatch.get(r.id) ?? null }));
}

/** Day -> match count, for the calendar. */
export async function getCalendarDays(): Promise<
  { date: string; count: number; finished: number }[]
> {
  const { data } = await supabase
    .from("matches")
    .select("match_date, status")
    .order("match_date", { ascending: true });
  const map = new Map<string, { count: number; finished: number }>();
  for (const m of data ?? []) {
    if (!m.match_date) continue;
    const e = map.get(m.match_date) ?? { count: 0, finished: 0 };
    e.count++;
    if (m.status === "FINISHED") e.finished++;
    map.set(m.match_date, e);
  }
  return [...map.entries()]
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function getMatchesForDate(date: string): Promise<MatchFull[]> {
  const { data } = await supabase
    .from("matches")
    .select(MATCH_SELECT)
    .eq("match_date", date)
    .order("utc_date", { ascending: true });
  return attachPredictions((data ?? []) as never);
}

export async function getMatch(id: number): Promise<MatchFull | null> {
  const { data } = await supabase
    .from("matches")
    .select(MATCH_SELECT)
    .eq("id", id)
    .single();
  if (!data) return null;
  const [full] = await attachPredictions([data as never]);
  return full;
}

export async function getTeamNews(teamId: number, limit = 8): Promise<NewsItem[]> {
  const { data } = await supabase
    .from("news_items")
    .select("*")
    .eq("team_id", teamId)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  return data ?? [];
}

export async function getTeamForm(
  teamId: number,
  limit = 5
): Promise<{ result: "W" | "D" | "L"; label: string }[]> {
  const { data } = await supabase
    .from("matches")
    .select(MATCH_SELECT)
    .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
    .eq("status", "FINISHED")
    .not("winner", "is", null)
    .order("utc_date", { ascending: false })
    .limit(limit);
  return ((data ?? []) as unknown as MatchFull[]).map((m) => {
    const isHome = m.home_team_id === teamId;
    const opp = isHome ? m.away?.tla ?? m.away?.name : m.home?.tla ?? m.home?.name;
    let result: "W" | "D" | "L";
    if (m.winner === "DRAW") result = "D";
    else if (
      (isHome && m.winner === "HOME_TEAM") ||
      (!isHome && m.winner === "AWAY_TEAM")
    )
      result = "W";
    else result = "L";
    const gf = isHome ? m.home_score : m.away_score;
    const ga = isHome ? m.away_score : m.home_score;
    return { result, label: `${gf}-${ga} v ${opp}` };
  });
}

export type StandingRow = {
  team: Team;
  played: number;
  won: number;
  draw: number;
  lost: number;
  gf: number;
  ga: number;
  pts: number;
};

export async function getGroupStandings(group: string): Promise<StandingRow[]> {
  const { data } = await supabase
    .from("matches")
    .select(MATCH_SELECT)
    .eq("group_name", group)
    .eq("status", "FINISHED");
  const table = new Map<number, StandingRow>();
  const ensure = (t: Team | null) => {
    if (!t) return null;
    if (!table.has(t.id))
      table.set(t.id, {
        team: t,
        played: 0,
        won: 0,
        draw: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        pts: 0,
      });
    return table.get(t.id)!;
  };
  for (const m of (data ?? []) as unknown as MatchFull[]) {
    const h = ensure(m.home);
    const a = ensure(m.away);
    if (!h || !a || m.home_score == null || m.away_score == null) continue;
    h.played++;
    a.played++;
    h.gf += m.home_score;
    h.ga += m.away_score;
    a.gf += m.away_score;
    a.ga += m.home_score;
    if (m.home_score > m.away_score) {
      h.won++;
      a.lost++;
      h.pts += 3;
    } else if (m.home_score < m.away_score) {
      a.won++;
      h.lost++;
      a.pts += 3;
    } else {
      h.draw++;
      a.draw++;
      h.pts++;
      a.pts++;
    }
  }
  return [...table.values()].sort(
    (x, y) => y.pts - x.pts || y.gf - y.ga - (x.gf - x.ga) || y.gf - x.gf
  );
}

export async function getMatchEnrichment(
  matchId: number
): Promise<Enrichment | null> {
  const { data } = await supabase
    .from("match_enrichment")
    .select("*")
    .eq("match_id", matchId)
    .maybeSingle();
  return data ?? null;
}

export async function getAccuracyStats() {
  const { data } = await supabase
    .from("prediction_accuracy")
    .select("outcome_correct, exact_score, brier_score, score_abs_error, rps, log_loss");
  const rows = data ?? [];
  const n = rows.length;
  if (!n)
    return {
      n: 0,
      outcomeAcc: 0,
      exactRate: 0,
      avgBrier: 0,
      avgScoreErr: 0,
      avgRps: 0,
      avgLogLoss: 0,
    };
  const sum = (f: (r: (typeof rows)[number]) => number) =>
    rows.reduce((s, r) => s + f(r), 0);
  return {
    n,
    outcomeAcc: sum((r) => (r.outcome_correct ? 1 : 0)) / n,
    exactRate: sum((r) => (r.exact_score ? 1 : 0)) / n,
    avgBrier: sum((r) => r.brier_score ?? 0) / n,
    avgScoreErr: sum((r) => r.score_abs_error ?? 0) / n,
    avgRps: sum((r) => r.rps ?? 0) / n,
    avgLogLoss: sum((r) => r.log_loss ?? 0) / n,
  };
}

/** Reliability curve (pooled over the 3 outcome classes) + cumulative RPS. */
export async function getCalibration() {
  const { data } = await supabase
    .from("prediction_accuracy")
    .select(
      "rps, prediction:predictions(home_win_prob,draw_prob,away_win_prob), match:matches(winner, utc_date)"
    );
  type Row = {
    rps: number | null;
    prediction: {
      home_win_prob: number | null;
      draw_prob: number | null;
      away_win_prob: number | null;
    } | null;
    match: { winner: string | null; utc_date: string } | null;
  };
  const rows = ((data ?? []) as unknown as Row[]).filter(
    (r) => r.prediction && r.match?.winner
  );

  // reliability: pool (predicted prob, did it happen) across home/draw/away
  const bins = Array.from({ length: 10 }, () => ({ pred: 0, hit: 0, n: 0 }));
  for (const r of rows) {
    const p = r.prediction!;
    const w = r.match!.winner!;
    const pts: [number, number][] = [
      [p.home_win_prob ?? 0, w === "HOME_TEAM" ? 1 : 0],
      [p.draw_prob ?? 0, w === "DRAW" ? 1 : 0],
      [p.away_win_prob ?? 0, w === "AWAY_TEAM" ? 1 : 0],
    ];
    for (const [prob, hit] of pts) {
      const bi = Math.min(9, Math.max(0, Math.floor(prob * 10)));
      bins[bi].pred += prob;
      bins[bi].hit += hit;
      bins[bi].n++;
    }
  }
  const reliability = bins
    .map((b, i) => ({
      bin: i,
      predicted: b.n ? b.pred / b.n : 0,
      actual: b.n ? b.hit / b.n : 0,
      n: b.n,
    }))
    .filter((b) => b.n > 0);

  // cumulative RPS over time
  const series = rows
    .filter((r) => r.rps != null)
    .sort((a, b) =>
      (a.match!.utc_date ?? "").localeCompare(b.match!.utc_date ?? "")
    );
  let running = 0;
  const timeline = series.map((r, i) => {
    running += r.rps!;
    return { i: i + 1, date: r.match!.utc_date, cumRps: running / (i + 1) };
  });

  return { reliability, timeline, n: rows.length };
}

/** Upcoming matches where our model most diverges from the de-vigged market. */
export async function getDisagreements(limit = 8) {
  const { data } = await supabase
    .from("predictions")
    .select(
      "match_id, model_home_prob, model_draw_prob, model_away_prob, mkt_home_prob, mkt_draw_prob, mkt_away_prob, match:matches!inner(status, utc_date, home:teams!matches_home_team_id_fkey(tla,name), away:teams!matches_away_team_id_fkey(tla,name))"
    )
    .eq("is_latest", true)
    .not("mkt_home_prob", "is", null);
  type Row = {
    match_id: number;
    model_home_prob: number | null;
    model_draw_prob: number | null;
    model_away_prob: number | null;
    mkt_home_prob: number | null;
    mkt_draw_prob: number | null;
    mkt_away_prob: number | null;
    match: {
      status: string;
      utc_date: string;
      home: { tla: string | null; name: string } | null;
      away: { tla: string | null; name: string } | null;
    } | null;
  };
  const rows = ((data ?? []) as unknown as Row[]).filter(
    (r) => r.match && r.match.status !== "FINISHED"
  );
  const scored = rows.map((r) => {
    const tvd =
      (Math.abs((r.model_home_prob ?? 0) - (r.mkt_home_prob ?? 0)) +
        Math.abs((r.model_draw_prob ?? 0) - (r.mkt_draw_prob ?? 0)) +
        Math.abs((r.model_away_prob ?? 0) - (r.mkt_away_prob ?? 0))) /
      2;
    return { ...r, tvd };
  });
  return scored.sort((a, b) => b.tvd - a.tvd).slice(0, limit);
}

export async function getDataStatus() {
  const [{ count: teamCount }, { count: matchCount }, { count: predCount }] =
    await Promise.all([
      supabase.from("teams").select("*", { count: "exact", head: true }),
      supabase.from("matches").select("*", { count: "exact", head: true }),
      supabase.from("predictions").select("*", { count: "exact", head: true }),
    ]);
  const { data: lastSync } = await supabase
    .from("sync_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1);
  return {
    teams: teamCount ?? 0,
    matches: matchCount ?? 0,
    predictions: predCount ?? 0,
    lastSync: lastSync?.[0] ?? null,
  };
}
