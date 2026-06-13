import { supabase } from "./supabase";
import type { Json, TablesInsert } from "./database.types";
import {
  fetchTeams,
  fetchMatches,
  hasFootballDataKey,
  type FdMatch,
} from "./footballData";
import { fetchTeamNews } from "./news";
import {
  predictMatch,
  simulateMatch,
  updateElo,
  brierScore,
  rps,
  logLoss,
} from "./model";
import { blend } from "./odds";
import { PARAMS, HOSTS, MODEL_WEIGHT } from "./params";
import { localDate } from "./time";

async function log(kind: string, detail: string, ok = true) {
  await supabase.from("sync_log").insert({ kind, detail, ok });
}

function hostHfaFor(name: string | undefined | null): number {
  return name && HOSTS.has(name) ? PARAMS.hostHFA : 0;
}

/* ----------------------------- fixtures + teams ---------------------------- */

export async function syncFixtures(): Promise<{ teams: number; matches: number }> {
  const [fdTeams, fdMatches] = await Promise.all([fetchTeams(), fetchMatches()]);

  const teamMap = new Map<
    number,
    { name: string; shortName?: string | null; tla?: string | null; crest?: string | null }
  >();
  for (const t of fdTeams) teamMap.set(t.id, t);
  for (const m of fdMatches)
    for (const t of [m.homeTeam, m.awayTeam])
      if (t?.id && !teamMap.has(t.id)) teamMap.set(t.id, t);

  // existing teams: only seed brand-new ones at a neutral 1500 (build-elo fills real values)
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
      if (!known.has(fd_id)) row.elo = 1500;
      return row;
    }
  );
  if (teamRows.length)
    await supabase.from("teams").upsert(teamRows, { onConflict: "fd_id" });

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
  if (matchRows.length)
    await supabase.from("matches").upsert(matchRows, { onConflict: "fd_id" });

  await log("fixtures", `${teamRows.length} teams, ${matchRows.length} matches`);
  return { teams: teamRows.length, matches: matchRows.length };
}

/* ----------------------- results -> Elo + accuracy ------------------------- */

export async function processResults(): Promise<{ eloUpdated: number; scored: number }> {
  const { data: finished } = await supabase
    .from("matches")
    .select(
      "id, home_team_id, away_team_id, home_score, away_score, winner, utc_date, status"
    )
    .eq("status", "FINISHED")
    .not("home_score", "is", null)
    .not("away_score", "is", null)
    .order("utc_date", { ascending: true });

  const { data: doneElo } = await supabase.from("elo_history").select("match_id");
  const eloDone = new Set((doneElo ?? []).map((r) => r.match_id));

  let eloUpdated = 0;
  for (const m of finished ?? []) {
    if (eloDone.has(m.id) || m.home_team_id == null || m.away_team_id == null)
      continue;
    const { data: teams } = await supabase
      .from("teams")
      .select("id, name, elo")
      .in("id", [m.home_team_id, m.away_team_id]);
    const homeT = teams?.find((t) => t.id === m.home_team_id);
    const awayT = teams?.find((t) => t.id === m.away_team_id);
    if (!homeT || !awayT) continue;

    const hfa = hostHfaFor(homeT.name); // WC neutral except hosts
    const next = updateElo(
      homeT.elo,
      awayT.elo,
      m.home_score!,
      m.away_score!,
      hfa,
      PARAMS.eloK
    );
    await supabase.from("teams").update({ elo: next.home }).eq("id", homeT.id);
    await supabase.from("teams").update({ elo: next.away }).eq("id", awayT.id);
    await supabase.from("elo_history").insert([
      { team_id: homeT.id, match_id: m.id, elo_before: homeT.elo, elo_after: next.home, reason: "match result" },
      { team_id: awayT.id, match_id: m.id, elo_before: awayT.elo, elo_after: next.away, reason: "match result" },
    ]);
    eloUpdated++;
  }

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
        "id, home_win_prob, draw_prob, away_win_prob, pred_home_score_mode, pred_away_score_mode"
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
    const w = m.winner as "HOME_TEAM" | "AWAY_TEAM" | "DRAW";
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
      outcome_correct: predOutcome === w,
      exact_score:
        p.pred_home_score_mode === m.home_score &&
        p.pred_away_score_mode === m.away_score,
      brier_score: brierScore(probs, w),
      rps: rps(probs, w),
      log_loss: logLoss(probs, w),
      score_abs_error: scoreErr,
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
      if (!rows.length) continue;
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

export async function generatePredictions(): Promise<number> {
  const { data: upcoming } = await supabase
    .from("matches")
    .select(
      "id, utc_date, stage, group_name, status, home_team_id, away_team_id, mkt_home_prob, mkt_draw_prob, mkt_away_prob, mkt_books"
    )
    .neq("status", "FINISHED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .order("utc_date", { ascending: true });

  const { data: teams } = await supabase.from("teams").select("id, name, elo");
  const teamById = new Map<number, { id: number; name: string; elo: number }>();
  for (const t of teams ?? []) teamById.set(t.id, t);

  const { data: enr } = await supabase
    .from("match_enrichment")
    .select("match_id, home_elo_adj, away_elo_adj");
  const enrById = new Map<number, { home: number; away: number }>();
  for (const e of enr ?? [])
    enrById.set(e.match_id, { home: e.home_elo_adj, away: e.away_elo_adj });

  let count = 0;
  for (const m of upcoming ?? []) {
    const home = teamById.get(m.home_team_id!);
    const away = teamById.get(m.away_team_id!);
    if (!home || !away) continue;

    const e = enrById.get(m.id);
    const effHome = home.elo + hostHfaFor(home.name) + (e?.home ?? 0);
    const effAway = away.elo + hostHfaFor(away.name) + (e?.away ?? 0);

    const model = predictMatch(effHome, effAway);
    const modelProbs = {
      h: model.homeWinProb,
      d: model.drawProb,
      a: model.awayWinProb,
    };
    const market =
      m.mkt_home_prob != null
        ? { h: m.mkt_home_prob, d: m.mkt_draw_prob ?? 0, a: m.mkt_away_prob ?? 0 }
        : null;
    const final = blend(modelProbs, market, MODEL_WEIGHT);

    const knockout = Boolean(m.stage && m.stage !== "GROUP_STAGE");
    const sim = simulateMatch(effHome, effAway, { knockout, sims: 10000 });

    const maxP = Math.max(final.h, final.d, final.a);
    const confidence = Math.max(0, Math.min(1, (maxP - 1 / 3) / (1 - 1 / 3)));
    const version =
      "elo-poisson-dc-v2" + (market ? "+market" : "") + (e ? "+facts" : "");

    await supabase
      .from("predictions")
      .update({ is_latest: false })
      .eq("match_id", m.id)
      .eq("is_latest", true);

    await supabase.from("predictions").insert({
      match_id: m.id,
      model_version: version,
      home_win_prob: final.h,
      draw_prob: final.d,
      away_win_prob: final.a,
      model_home_prob: modelProbs.h,
      model_draw_prob: modelProbs.d,
      model_away_prob: modelProbs.a,
      mkt_home_prob: market?.h ?? null,
      mkt_draw_prob: market?.d ?? null,
      mkt_away_prob: market?.a ?? null,
      ensemble_weight: market ? MODEL_WEIGHT : null,
      elo_home_eff: effHome,
      elo_away_eff: effAway,
      pred_home_score: model.predHomeScore,
      pred_away_score: model.predAwayScore,
      pred_home_score_mode: model.modeHome,
      pred_away_score_mode: model.modeAway,
      pred_home_possession: model.homePossession,
      pred_away_possession: model.awayPossession,
      expected_goals_home: model.lambdaHome,
      expected_goals_away: model.lambdaAway,
      confidence,
      scoreline_probs: model.topScorelines as unknown as Json,
      p_btts: sim.pBtts,
      p_over25: sim.pOver25,
      p_under25: sim.pUnder25,
      p_home_cs: sim.pHomeCs,
      p_away_cs: sim.pAwayCs,
      p_home_advance: sim.pHomeAdvance,
      p_away_advance: sim.pAwayAdvance,
      sim_count: sim.sims,
      used_llm: false,
      is_latest: true,
    });
    count++;
  }
  await log("predict", `${count} predictions generated`);
  return count;
}

/* ------------------------------- runners ----------------------------------- */

/** Hourly deterministic refresh: fixtures, results/Elo, predictions. No LLM. */
export async function runHourly() {
  if (!hasFootballDataKey())
    throw new Error("FOOTBALL_DATA_API_KEY missing — add it to .env.local.");
  const fixtures = await syncFixtures();
  const results = await processResults();
  const predictions = await generatePredictions();
  return { fixtures, results, predictions };
}

/** Full manual run including news (enrichment + odds have their own scripts). */
export async function runFullSync(opts: { news?: boolean } = {}) {
  const fixtures = await syncFixtures();
  const results = await processResults();
  let news = 0;
  if (opts.news !== false) news = await syncNews();
  const predictions = await generatePredictions();
  return { fixtures, results, news, predictions };
}
