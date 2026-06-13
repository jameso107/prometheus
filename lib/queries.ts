import { supabase } from "./supabase";
import type { Tables } from "./database.types";

export type Team = Tables<"teams">;
export type Match = Tables<"matches">;
export type Prediction = Tables<"predictions">;
export type NewsItem = Tables<"news_items">;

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

export async function getAccuracyStats() {
  const { data } = await supabase
    .from("prediction_accuracy")
    .select("outcome_correct, exact_score, brier_score, score_abs_error");
  const rows = data ?? [];
  const n = rows.length;
  if (!n)
    return { n: 0, outcomeAcc: 0, exactRate: 0, avgBrier: 0, avgScoreErr: 0 };
  const sum = (f: (r: (typeof rows)[number]) => number) =>
    rows.reduce((s, r) => s + f(r), 0);
  return {
    n,
    outcomeAcc: sum((r) => (r.outcome_correct ? 1 : 0)) / n,
    exactRate: sum((r) => (r.exact_score ? 1 : 0)) / n,
    avgBrier: sum((r) => r.brier_score ?? 0) / n,
    avgScoreErr: sum((r) => r.score_abs_error ?? 0) / n,
  };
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
