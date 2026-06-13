import { supabase } from "./supabase";
import type { Json, TablesInsert } from "./database.types";
import {
  fetchTeams,
  fetchMatches,
  hasFootballDataKey,
  type FdMatch,
} from "./footballData";
import { fetchTeamNews } from "./news";
import { seedEloFor } from "./elo-seed";
import {
  predictMatch,
  updateElo,
  brierScore,
  type ModelResult,
} from "./model";
import { analyzeMatch, hasLlm, providerTag } from "./llm";
import { localDate } from "./time";

type TeamRow = { id: number; fd_id: number | null; name: string; elo: number };

async function log(kind: string, detail: string, ok = true) {
  await supabase.from("sync_log").insert({ kind, detail, ok });
}

/* ----------------------------- fixtures + teams ---------------------------- */

export async function syncFixtures(): Promise<{ teams: number; matches: number }> {
  const [fdTeams, fdMatches] = await Promise.all([fetchTeams(), fetchMatches()]);

  // Teams from the dedicated endpoint, plus any seen only inside matches.
  const teamMap = new Map<number, { name: string; shortName?: string | null; tla?: string | null; crest?: string | null }>();
  for (const t of fdTeams) teamMap.set(t.id, t);
  for (const m of fdMatches) {
    for (const t of [m.homeTeam, m.awayTeam]) {
      if (t?.id && !teamMap.has(t.id)) teamMap.set(t.id, t);
    }
  }

  // Existing teams so we only seed Elo for brand-new ones.
  const { data: existing } = await supabase.from("teams").select("fd_id");
  const known = new Set((existing ?? []).map((r) => r.fd_id));

  const teamRows: TablesInsert<"teams">[] = [...teamMap.entries()].map(
    ([fd_id, t]) => {
      const row: TablesInsert<"teams"> = {
        fd_id,
        name: t.name,
        short_name: t.shortName ?? null,
        tla: t.tla ?? null,
        crest: t.crest ?? null,
        updated_at: new Date().toISOString(),
      };
      if (!known.has(fd_id)) row.elo = seedEloFor(t.name, t.tla);
      return row;
    }
  );

  if (teamRows.length) {
    await supabase.from("teams").upsert(teamRows, { onConflict: "fd_id" });
  }

  // Re-read to map fd_id -> internal id.
  const { data: allTeams } = await supabase.from("teams").select("id, fd_id");
  const idByFd = new Map<number, number>();
  for (const t of allTeams ?? []) if (t.fd_id != null) idByFd.set(t.fd_id, t.id);

  const matchRows: TablesInsert<"matches">[] = fdMatches.map((m: FdMatch) => ({
    fd_id: m.id,
    utc_date: m.utcDate,
    match_date: localDate(m.utcDate),
    stage: m.stage,
    group_name: m.group,
    matchday: m.matchday,
    status: m.status,
    venue: m.venue ?? null,
    home_team_id: idByFd.get(m.homeTeam?.id) ?? null,
    away_team_id: idByFd.get(m.awayTeam?.id) ?? null,
    home_score: m.score?.fullTime?.home ?? null,
    away_score: m.score?.fullTime?.away ?? null,
    home_score_ht: m.score?.halfTime?.home ?? null,
    away_score_ht: m.score?.halfTime?.away ?? null,
    winner: m.score?.winner ?? null,
    raw: m as unknown as Json,
    updated_at: new Date().toISOString(),
  }));

  if (matchRows.length) {
    await supabase.from("matches").upsert(matchRows, { onConflict: "fd_id" });
  }

  await log("fixtures", `${teamRows.length} teams, ${matchRows.length} matches`);
  return { teams: teamRows.length, matches: matchRows.length };
}

/* ----------------------- results -> Elo + accuracy ------------------------- */

export async function processResults(): Promise<{ eloUpdated: number; scored: number }> {
  // Finished matches in chronological order.
  const { data: finished } = await supabase
    .from("matches")
    .select(
      "id, home_team_id, away_team_id, home_score, away_score, winner, utc_date, status"
    )
    .eq("status", "FINISHED")
    .not("home_score", "is", null)
    .not("away_score", "is", null)
    .order("utc_date", { ascending: true });

  // Which matches already moved Elo.
  const { data: doneElo } = await supabase
    .from("elo_history")
    .select("match_id");
  const eloDone = new Set((doneElo ?? []).map((r) => r.match_id));

  let eloUpdated = 0;
  for (const m of finished ?? []) {
    if (eloDone.has(m.id) || m.home_team_id == null || m.away_team_id == null)
      continue;

    const { data: teams } = await supabase
      .from("teams")
      .select("id, elo")
      .in("id", [m.home_team_id, m.away_team_id]);
    const homeT = teams?.find((t) => t.id === m.home_team_id);
    const awayT = teams?.find((t) => t.id === m.away_team_id);
    if (!homeT || !awayT) continue;

    const next = updateElo(
      homeT.elo,
      awayT.elo,
      m.home_score!,
      m.away_score!
    );
    await supabase.from("teams").update({ elo: next.home }).eq("id", homeT.id);
    await supabase.from("teams").update({ elo: next.away }).eq("id", awayT.id);
    await supabase.from("elo_history").insert([
      {
        team_id: homeT.id,
        match_id: m.id,
        elo_before: homeT.elo,
        elo_after: next.home,
        reason: "match result",
      },
      {
        team_id: awayT.id,
        match_id: m.id,
        elo_before: awayT.elo,
        elo_after: next.away,
        reason: "match result",
      },
    ]);
    eloUpdated++;
  }

  // Score predictions for finished matches that have a latest prediction
  // and no accuracy row yet.
  const { data: scoredAlready } = await supabase
    .from("prediction_accuracy")
    .select("match_id");
  const scoredSet = new Set((scoredAlready ?? []).map((r) => r.match_id));

  let scored = 0;
  for (const m of finished ?? []) {
    if (scoredSet.has(m.id) || !m.winner) continue;
    const { data: preds } = await supabase
      .from("predictions")
      .select(
        "id, home_win_prob, draw_prob, away_win_prob, pred_home_score_mode, pred_away_score_mode, pred_home_possession"
      )
      .eq("match_id", m.id)
      .eq("is_latest", true)
      .limit(1);
    const p = preds?.[0];
    if (!p) continue;

    const probs = {
      home: p.home_win_prob ?? 1 / 3,
      draw: p.draw_prob ?? 1 / 3,
      away: p.away_win_prob ?? 1 / 3,
    };
    const predOutcome =
      probs.home >= probs.draw && probs.home >= probs.away
        ? "HOME_TEAM"
        : probs.away >= probs.draw
          ? "AWAY_TEAM"
          : "DRAW";
    const scoreErr =
      Math.abs((p.pred_home_score_mode ?? 0) - (m.home_score ?? 0)) +
      Math.abs((p.pred_away_score_mode ?? 0) - (m.away_score ?? 0));

    await supabase.from("prediction_accuracy").insert({
      prediction_id: p.id,
      match_id: m.id,
      outcome_correct: predOutcome === m.winner,
      exact_score:
        p.pred_home_score_mode === m.home_score &&
        p.pred_away_score_mode === m.away_score,
      brier_score: brierScore(probs, m.winner as "HOME_TEAM" | "AWAY_TEAM" | "DRAW"),
      score_abs_error: scoreErr,
      possession_abs_error: null,
    });
    scored++;
  }

  await log("results", `${eloUpdated} elo updates, ${scored} predictions scored`);
  return { eloUpdated, scored };
}

/* --------------------------------- news ------------------------------------ */

export async function syncNews(): Promise<number> {
  const { data: teams } = await supabase.from("teams").select("id, name");
  let inserted = 0;
  for (const t of teams ?? []) {
    try {
      const items = await fetchTeamNews(t.name);
      if (!items.length) continue;
      const rows = items
        .filter((i) => i.url && i.title)
        .map((i) => ({
          team_id: t.id,
          title: i.title,
          url: i.url,
          source: i.source,
          snippet: i.snippet,
          published_at: i.publishedAt,
        }));
      const { error } = await supabase
        .from("news_items")
        .upsert(rows, { onConflict: "team_id,url", ignoreDuplicates: true });
      if (!error) inserted += rows.length;
    } catch {
      /* skip individual team failures */
    }
  }
  await log("news", `${inserted} news rows upserted`);
  return inserted;
}

/* ------------------------------ predictions -------------------------------- */

async function teamForm(teamId: number): Promise<string> {
  const { data } = await supabase
    .from("matches")
    .select("home_team_id, away_team_id, home_score, away_score, winner")
    .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
    .eq("status", "FINISHED")
    .not("winner", "is", null)
    .order("utc_date", { ascending: false })
    .limit(5);
  return (data ?? [])
    .map((m) => {
      const isHome = m.home_team_id === teamId;
      if (m.winner === "DRAW") return "D";
      const won =
        (isHome && m.winner === "HOME_TEAM") ||
        (!isHome && m.winner === "AWAY_TEAM");
      return won ? "W" : "L";
    })
    .join(" ");
}

async function teamNewsHeadlines(teamId: number): Promise<string[]> {
  const { data } = await supabase
    .from("news_items")
    .select("title")
    .eq("team_id", teamId)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(6);
  return (data ?? []).map((n) => n.title);
}

function applyDeltas(model: ModelResult, dHome: number, dDraw: number, dAway: number) {
  let h = Math.max(0.01, model.homeWinProb + dHome);
  let d = Math.max(0.01, model.drawProb + dDraw);
  let a = Math.max(0.01, model.awayWinProb + dAway);
  const s = h + d + a;
  h /= s;
  d /= s;
  a /= s;
  return { h, d, a };
}

export async function generatePredictions(useLlm = true): Promise<number> {
  const { data: upcoming } = await supabase
    .from("matches")
    .select(
      "id, utc_date, stage, group_name, home_team_id, away_team_id, status"
    )
    .neq("status", "FINISHED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .order("utc_date", { ascending: true });

  const { data: teams } = await supabase
    .from("teams")
    .select("id, name, elo");
  const teamById = new Map<number, TeamRow>();
  for (const t of teams ?? []) teamById.set(t.id, t as TeamRow);

  const llm = useLlm && hasLlm();
  let count = 0;

  for (const m of upcoming ?? []) {
    const home = teamById.get(m.home_team_id!);
    const away = teamById.get(m.away_team_id!);
    if (!home || !away) continue;

    const model = predictMatch(home.elo, away.elo);
    let probs = {
      h: model.homeWinProb,
      d: model.drawProb,
      a: model.awayWinProb,
    };
    let homePoss = model.homePossession;
    let analysisMd: string | null = null;
    let newsSummary: string | null = null;
    let usedLlm = false;

    if (llm) {
      const [hForm, aForm, hNews, aNews] = await Promise.all([
        teamForm(home.id),
        teamForm(away.id),
        teamNewsHeadlines(home.id),
        teamNewsHeadlines(away.id),
      ]);
      const c = await analyzeMatch({
        homeTeam: home.name,
        awayTeam: away.name,
        stage: m.stage,
        group: m.group_name,
        kickoff: m.utc_date,
        eloHome: home.elo,
        eloAway: away.elo,
        model,
        homeForm: hForm,
        awayForm: aForm,
        homeNews: hNews,
        awayNews: aNews,
      });
      if (c) {
        probs = applyDeltas(
          model,
          c.homeWinDelta,
          c.drawDelta,
          c.awayWinDelta
        );
        homePoss = Math.max(
          28,
          Math.min(72, model.homePossession + Math.round(c.homePossessionDelta))
        );
        analysisMd = c.analysisMd;
        newsSummary = c.newsSummary;
        usedLlm = true;
      }
    }

    const maxP = Math.max(probs.h, probs.d, probs.a);
    const confidence = Math.max(0, Math.min(1, (maxP - 1 / 3) / (1 - 1 / 3)));

    // retire previous latest prediction
    await supabase
      .from("predictions")
      .update({ is_latest: false })
      .eq("match_id", m.id)
      .eq("is_latest", true);

    await supabase.from("predictions").insert({
      match_id: m.id,
      model_version: usedLlm
        ? `elo-poisson-v1+${providerTag()}`
        : "elo-poisson-v1",
      home_win_prob: probs.h,
      draw_prob: probs.d,
      away_win_prob: probs.a,
      pred_home_score: model.predHomeScore,
      pred_away_score: model.predAwayScore,
      pred_home_score_mode: model.modeHome,
      pred_away_score_mode: model.modeAway,
      pred_home_possession: homePoss,
      pred_away_possession: 100 - homePoss,
      expected_goals_home: model.lambdaHome,
      expected_goals_away: model.lambdaAway,
      confidence,
      scoreline_probs: model.topScorelines,
      analysis_md: analysisMd,
      news_summary: newsSummary,
      used_llm: usedLlm,
      is_latest: true,
    });
    count++;
  }

  await log("predict", `${count} predictions generated (llm=${llm})`);
  return count;
}

/* ------------------------------- full run ---------------------------------- */

export async function runFullSync(opts: { news?: boolean; llm?: boolean } = {}) {
  if (!hasFootballDataKey()) {
    throw new Error(
      "FOOTBALL_DATA_API_KEY missing — add it to .env.local then re-run."
    );
  }
  const fixtures = await syncFixtures();
  const results = await processResults();
  let news = 0;
  if (opts.news !== false) news = await syncNews();
  const predictions = await generatePredictions(opts.llm !== false);
  return { fixtures, results, news, predictions };
}
