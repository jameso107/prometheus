import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { ModelResult } from "./model";

export interface LlmContext {
  homeTeam: string;
  awayTeam: string;
  stage: string | null;
  group: string | null;
  kickoff: string;
  eloHome: number;
  eloAway: number;
  model: ModelResult;
  homeForm: string;
  awayForm: string;
  homeNews: string[];
  awayNews: string[];
}

export interface LlmResult {
  newsSummary: string;
  analysisMd: string;
  homeWinDelta: number;
  drawDelta: number;
  awayWinDelta: number;
  homePossessionDelta: number;
}

export type Provider = "openai" | "anthropic" | null;

/** Which provider to use: explicit override, else whichever key is present. */
export function provider(): Provider {
  const forced = process.env.LLM_PROVIDER?.toLowerCase();
  if (forced === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (forced === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
}

export function hasLlm(): boolean {
  return provider() !== null;
}

/** Short tag for the model_version column / UI badge. */
export function providerTag(): string {
  return provider() ?? "model";
}

/** JSON schema shared by both providers' tool/function calling. */
const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    news_summary: {
      type: "string",
      description:
        "2-4 sentence digest of the most decision-relevant news (injuries, suspensions, form, lineup/tactical notes). If no meaningful news, say so briefly.",
    },
    analysis_md: {
      type: "string",
      description:
        "A concise markdown match analysis (~150-250 words): tactical matchup, key players, what decides the game, and how confident the pick is. No headers, just prose with optional **bold**.",
    },
    home_win_delta: {
      type: "number",
      description:
        "Adjustment to home win probability, between -0.12 and 0.12, reflecting news the stats model can't see (injuries etc). 0 if nothing notable.",
    },
    draw_delta: { type: "number", description: "Between -0.12 and 0.12." },
    away_win_delta: { type: "number", description: "Between -0.12 and 0.12." },
    home_possession_delta: {
      type: "number",
      description:
        "Adjustment to predicted home possession in percentage points, between -10 and 10. 0 if no reason to change.",
    },
  },
  required: [
    "news_summary",
    "analysis_md",
    "home_win_delta",
    "draw_delta",
    "away_win_delta",
    "home_possession_delta",
  ],
} as const;

function buildPrompt(ctx: LlmContext): string {
  const m = ctx.model;
  return `You are a world-class football analyst assisting a quantitative World Cup prediction model.

MATCH: ${ctx.homeTeam} (home) vs ${ctx.awayTeam} (away)
Stage: ${ctx.stage ?? "?"}${ctx.group ? ` / Group ${ctx.group}` : ""}
Kickoff (UTC): ${ctx.kickoff}

STATISTICAL BASELINE (Elo + Poisson):
- Elo: ${ctx.homeTeam} ${Math.round(ctx.eloHome)} vs ${ctx.awayTeam} ${Math.round(ctx.eloAway)}
- Win probabilities: ${ctx.homeTeam} ${(m.homeWinProb * 100).toFixed(0)}% / Draw ${(m.drawProb * 100).toFixed(0)}% / ${ctx.awayTeam} ${(m.awayWinProb * 100).toFixed(0)}%
- Expected goals: ${m.predHomeScore.toFixed(2)} - ${m.predAwayScore.toFixed(2)}
- Most likely scoreline: ${m.modeHome}-${m.modeAway}
- Predicted possession: ${m.homePossession}% - ${m.awayPossession}%

RECENT FORM (most recent first):
- ${ctx.homeTeam}: ${ctx.homeForm || "n/a"}
- ${ctx.awayTeam}: ${ctx.awayForm || "n/a"}

RECENT NEWS HEADLINES:
${ctx.homeTeam}:
${ctx.homeNews.map((h) => `- ${h}`).join("\n") || "- (none found)"}
${ctx.awayTeam}:
${ctx.awayNews.map((h) => `- ${h}`).join("\n") || "- (none found)"}

Synthesize the news and form into a sharp match analysis, and propose SMALL, well-justified adjustments to the statistical baseline only where news/form reveals something the numbers miss (e.g. a key injury). Keep adjustments modest and leave them at 0 when nothing material stands out. Respond by calling the report function.`;
}

function normalize(i: Record<string, unknown>): LlmResult {
  const clamp = (x: unknown, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, Number(x) || 0));
  return {
    newsSummary: String(i.news_summary ?? ""),
    analysisMd: String(i.analysis_md ?? ""),
    homeWinDelta: clamp(i.home_win_delta, -0.12, 0.12),
    drawDelta: clamp(i.draw_delta, -0.12, 0.12),
    awayWinDelta: clamp(i.away_win_delta, -0.12, 0.12),
    homePossessionDelta: clamp(i.home_possession_delta, -10, 10),
  };
}

/** Lowest reasoning effort each model generation accepts (keeps it fast). */
function reasoningEffort(model: string): string | null {
  if (process.env.OPENAI_REASONING_EFFORT)
    return process.env.OPENAI_REASONING_EFFORT;
  if (/^gpt-5\.\d/.test(model)) return "none"; // gpt-5.1+ dropped "minimal"
  if (/^gpt-5(-|$)/.test(model)) return "minimal"; // gpt-5 / -mini / -nano
  if (/^o\d/.test(model)) return "low"; // o-series
  return null; // gpt-4o etc. aren't reasoning models
}

async function analyzeWithOpenAI(ctx: LlmContext): Promise<LlmResult | null> {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const model = process.env.OPENAI_MODEL || "gpt-5-nano";
  const params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
    model,
    messages: [{ role: "user", content: buildPrompt(ctx) }],
    tools: [
      {
        type: "function",
        function: {
          name: "report",
          description: "Return the match analysis and bounded adjustments.",
          parameters: REPORT_SCHEMA as unknown as Record<string, unknown>,
        },
      },
    ],
    tool_choice: { type: "function", function: { name: "report" } },
  };
  // GPT-5 / o-series are reasoning models; minimize reasoning to stay fast.
  // The accepted "lowest" value differs by generation, so map accordingly.
  const effort = reasoningEffort(model);
  if (effort)
    (params as unknown as Record<string, unknown>).reasoning_effort = effort;
  const resp = await client.chat.completions.create(params);
  const call = resp.choices[0]?.message?.tool_calls?.[0];
  if (!call || call.type !== "function") return null;
  return normalize(JSON.parse(call.function.arguments));
}

async function analyzeWithAnthropic(ctx: LlmContext): Promise<LlmResult | null> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = process.env.ANTHROPIC_MODEL || "claude-opus-4-8";
  const resp = await client.messages.create({
    model,
    max_tokens: 1400,
    tools: [
      {
        name: "report",
        description: "Return the match analysis and bounded adjustments.",
        input_schema: REPORT_SCHEMA as unknown as Anthropic.Tool.InputSchema,
      },
    ],
    tool_choice: { type: "tool", name: "report" },
    messages: [{ role: "user", content: buildPrompt(ctx) }],
  });
  const block = resp.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") return null;
  return normalize(block.input as Record<string, unknown>);
}

export async function analyzeMatch(ctx: LlmContext): Promise<LlmResult | null> {
  const p = provider();
  if (!p) return null;
  try {
    return p === "openai"
      ? await analyzeWithOpenAI(ctx)
      : await analyzeWithAnthropic(ctx);
  } catch (e) {
    console.error(`LLM analysis (${p}) failed:`, (e as Error).message);
    return null;
  }
}
