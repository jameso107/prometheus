/**
 * Minimal football-data.org v4 client.
 * Free tier covers the FIFA World Cup (competition code "WC"),
 * rate-limited to ~10 requests/minute, so we self-throttle.
 */
const BASE = "https://api.football-data.org/v4";

function token(): string {
  const t = process.env.FOOTBALL_DATA_API_KEY;
  if (!t) {
    throw new Error(
      "FOOTBALL_DATA_API_KEY is not set. Register a free token at " +
        "https://www.football-data.org/client/register and add it to .env.local"
    );
  }
  return t;
}

export function hasFootballDataKey(): boolean {
  return Boolean(process.env.FOOTBALL_DATA_API_KEY);
}

export function competitionCode(): string {
  return process.env.FOOTBALL_DATA_COMPETITION || "WC";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fdFetch<T>(path: string): Promise<T> {
  // self-throttle to stay under the free-tier 10 req/min limit
  await sleep(6500);
  const res = await fetch(`${BASE}${path}`, {
    headers: { "X-Auth-Token": token() },
    cache: "no-store",
  });
  if (res.status === 429) {
    // rate limited — back off and retry once
    await sleep(60_000);
    return fdFetch<T>(path);
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`football-data ${path} -> ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export interface FdTeam {
  id: number;
  name: string;
  shortName?: string | null;
  tla?: string | null;
  crest?: string | null;
}

export interface FdScore {
  winner: "HOME_TEAM" | "AWAY_TEAM" | "DRAW" | null;
  fullTime: { home: number | null; away: number | null };
  halfTime: { home: number | null; away: number | null };
}

export interface FdMatch {
  id: number;
  utcDate: string;
  status: string;
  matchday: number | null;
  stage: string | null;
  group: string | null;
  homeTeam: FdTeam;
  awayTeam: FdTeam;
  score: FdScore;
  venue?: string | null;
}

export async function fetchTeams(): Promise<FdTeam[]> {
  const data = await fdFetch<{ teams: FdTeam[] }>(
    `/competitions/${competitionCode()}/teams`
  );
  return data.teams ?? [];
}

export async function fetchMatches(): Promise<FdMatch[]> {
  const data = await fdFetch<{ matches: FdMatch[] }>(
    `/competitions/${competitionCode()}/matches`
  );
  return data.matches ?? [];
}

export interface FdStandingRow {
  position: number;
  team: FdTeam;
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
}

export interface FdStandingGroup {
  group: string | null;
  table: FdStandingRow[];
}

export async function fetchStandings(): Promise<FdStandingGroup[]> {
  const data = await fdFetch<{ standings: FdStandingGroup[] }>(
    `/competitions/${competitionCode()}/standings`
  );
  return data.standings ?? [];
}
