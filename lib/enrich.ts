/**
 * Daily reasoning-model enrichment.
 *
 * A reasoning model EXTRACTS structured facts (injuries, rest, travel, venue
 * altitude/heat, acclimatization) from recent news + its own knowledge. A
 * deterministic function then converts those facts into bounded Elo
 * adjustments — so the LLM does signal extraction, not prediction. The model
 * also writes a display-only narrative.
 *
 * Kept OUT of the hourly refresh (reasoning is slower/pricier); run on its own
 * daily schedule via `npm run enrich`.
 */
import OpenAI from "openai";
import { supabase } from "./supabase";
import type { Json } from "./database.types";

export interface PlayerOut {
  name: string;
  importance: number; // 1-5
  reason: string;
}
export interface TeamFacts {
  key_players_out: PlayerOut[];
  rest_days: number | null;
  long_travel: boolean;
  acclimatized_to_venue: boolean;
}
export interface MatchFacts {
  home: TeamFacts;
  away: TeamFacts;
  venue_altitude_m: number;
  venue_temp_c: number;
  analysis_md: string;
  news_summary: string;
}

export function hasEnrichKey(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

const EXTRACT_TOOL = {
  type: "function" as const,
  function: {
    name: "match_facts",
    description:
      "Extract decision-relevant facts. Only include confirmed/likely facts; do not invent injuries. Use your knowledge of the venue for altitude/climate.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        home: teamSchema(),
        away: teamSchema(),
        venue_altitude_m: {
          type: "number",
          description: "Approx venue altitude in metres (e.g. Mexico City ~2240, sea-level ~10).",
        },
        venue_temp_c: {
          type: "number",
          description: "Approx expected match-time temperature in Celsius.",
        },
        analysis_md: {
          type: "string",
          description:
            "~150-220 word markdown match analysis (display only): tactical matchup, key absences, what decides it. Optional **bold**.",
        },
        news_summary: {
          type: "string",
          description: "2-3 sentence digest of the most decision-relevant news.",
        },
      },
      required: [
        "home",
        "away",
        "venue_altitude_m",
        "venue_temp_c",
        "analysis_md",
        "news_summary",
      ],
    },
  },
};

function teamSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      key_players_out: {
        type: "array",
        description: "Confirmed injured/suspended key players. Empty if none known.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            importance: { type: "number", description: "1 (squad) to 5 (talisman)" },
            reason: { type: "string" },
          },
          required: ["name", "importance", "reason"],
        },
      },
      rest_days: {
        type: ["number", "null"],
        description: "Days of rest since this team's previous match, if known.",
      },
      long_travel: {
        type: "boolean",
        description: "True if a long/cross-continent trip likely affects this team.",
      },
      acclimatized_to_venue: {
        type: "boolean",
        description: "True if the team is used to the venue's altitude/heat.",
      },
    },
    required: ["key_players_out", "rest_days", "long_travel", "acclimatized_to_venue"],
  };
}

/** Deterministic, transparent facts -> bounded Elo adjustment. */
function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x));
}
export function teamEloAdjust(
  f: TeamFacts,
  venueAltitude: number,
  venueTemp: number
): number {
  let d = 0;
  for (const p of f.key_players_out ?? [])
    d -= clamp(Number(p.importance) || 1, 1, 5) * 4; // up to -20/player
  d = Math.max(d, -70);
  if (venueAltitude > 1500 && !f.acclimatized_to_venue) d -= 12;
  if (venueTemp > 32 && !f.acclimatized_to_venue) d -= 5;
  if (f.long_travel) d -= 4;
  return d;
}

/** Combine into home/away adjustments (rest gap folded into the home side). */
export function eloAdjustments(facts: MatchFacts): {
  home: number;
  away: number;
} {
  const home = teamEloAdjust(facts.home, facts.venue_altitude_m, facts.venue_temp_c);
  const away = teamEloAdjust(facts.away, facts.venue_altitude_m, facts.venue_temp_c);
  let restEffect = 0;
  if (facts.home.rest_days != null && facts.away.rest_days != null)
    restEffect = clamp((facts.home.rest_days - facts.away.rest_days) * 2, -12, 12);
  return { home: home + restEffect, away };
}

async function extractFacts(
  client: OpenAI,
  model: string,
  prompt: string
): Promise<MatchFacts | null> {
  const params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
    model,
    messages: [{ role: "user", content: prompt }],
    tools: [EXTRACT_TOOL],
    tool_choice: { type: "function", function: { name: "match_facts" } },
  };
  if (/^gpt-5(-|$)/.test(model))
    (params as unknown as Record<string, unknown>).reasoning_effort =
      process.env.ENRICH_REASONING_EFFORT || "low";
  const resp = await client.chat.completions.create(params);
  const call = resp.choices[0]?.message?.tool_calls?.[0];
  if (!call || call.type !== "function") return null;
  return JSON.parse(call.function.arguments) as MatchFacts;
}

export async function enrichMatches(limit?: number): Promise<number> {
  if (!hasEnrichKey()) throw new Error("OPENAI_API_KEY not set");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const model = process.env.ENRICH_MODEL || "gpt-5-mini";

  const { data: upcoming } = await supabase
    .from("matches")
    .select(
      "id, utc_date, stage, group_name, venue, home:teams!matches_home_team_id_fkey(id,name), away:teams!matches_away_team_id_fkey(id,name)"
    )
    .neq("status", "FINISHED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .order("utc_date", { ascending: true })
    .limit(limit ?? 1000);

  type M = {
    id: number;
    utc_date: string;
    stage: string | null;
    group_name: string | null;
    venue: string | null;
    home: { id: number; name: string } | null;
    away: { id: number; name: string } | null;
  };
  const rows = (upcoming ?? []) as unknown as M[];
  let count = 0;

  for (const m of rows) {
    if (!m.home || !m.away) continue;
    const [hNews, aNews] = await Promise.all([
      headlines(m.home.id),
      headlines(m.away.id),
    ]);
    const prompt = `Extract decision-relevant facts for this World Cup match.

${m.home.name} (home) vs ${m.away.name} (away)
Kickoff: ${m.utc_date}  |  ${m.stage ?? ""} ${m.group_name ? "Group " + m.group_name : ""}  |  Venue: ${m.venue ?? "unknown"}

Recent ${m.home.name} headlines:
${hNews.map((h) => "- " + h).join("\n") || "- (none)"}

Recent ${m.away.name} headlines:
${aNews.map((h) => "- " + h).join("\n") || "- (none)"}

Extract confirmed injuries/suspensions of important players, rest days, travel burden, and venue altitude/heat with each team's acclimatization. Do not invent absences. Then write a short analysis. Call match_facts.`;

    let facts: MatchFacts | null = null;
    try {
      facts = await extractFacts(client, model, prompt);
    } catch (e) {
      console.error(`enrich match ${m.id} failed:`, (e as Error).message);
    }
    if (!facts) continue;

    const adj = eloAdjustments(facts);
    await supabase.from("match_enrichment").upsert(
      {
        match_id: m.id,
        home_elo_adj: adj.home,
        away_elo_adj: adj.away,
        home_facts: facts.home as unknown as Json,
        away_facts: facts.away as unknown as Json,
        analysis_md: facts.analysis_md,
        news_summary: facts.news_summary,
        reasoning_model: model,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "match_id" }
    );
    count++;
  }
  await supabase
    .from("sync_log")
    .insert({ kind: "enrich", detail: `${count} matches enriched (${model})` });
  return count;
}

async function headlines(teamId: number): Promise<string[]> {
  const { data } = await supabase
    .from("news_items")
    .select("title")
    .eq("team_id", teamId)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(6);
  return (data ?? []).map((n) => n.title);
}
