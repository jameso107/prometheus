import Link from "next/link";
import { Calendar } from "@/components/Calendar";
import { MatchCard } from "@/components/MatchCard";
import {
  getCalendarDays,
  getDataStatus,
  getMatchesForDate,
} from "@/lib/queries";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

async function getNextMatches() {
  const { data } = await supabase
    .from("matches")
    .select(
      "*, home:teams!matches_home_team_id_fkey(*), away:teams!matches_away_team_id_fkey(*)"
    )
    .neq("status", "FINISHED")
    .order("utc_date", { ascending: true })
    .limit(4);
  if (!data?.length) return [];
  const ids = data.map((m) => m.id);
  const { data: preds } = await supabase
    .from("predictions")
    .select("*")
    .in("match_id", ids)
    .eq("is_latest", true);
  const byMatch = new Map((preds ?? []).map((p) => [p.match_id, p]));
  return data.map((m) => ({ ...m, prediction: byMatch.get(m.id) ?? null }));
}

export default async function Home() {
  const [days, status] = await Promise.all([getCalendarDays(), getDataStatus()]);

  if (!days.length) {
    return <EmptyState status={status} />;
  }

  const initialMonth = days[0].date.slice(0, 7);
  const next = (await getNextMatches()) as unknown as Awaited<
    ReturnType<typeof getMatchesForDate>
  >;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
      <section>
        <h1 className="mb-3 text-xl font-semibold">Match calendar</h1>
        <Calendar days={days} initialMonth={initialMonth} />
        <p className="mt-3 text-xs text-muted">
          Click any highlighted day to see its matches and full predictions.
        </p>
      </section>
      <section>
        <h2 className="mb-3 text-xl font-semibold">Up next</h2>
        <div className="space-y-3">
          {next.length ? (
            next.map((m) => <MatchCard key={m.id} match={m} />)
          ) : (
            <p className="text-sm text-muted">
              No upcoming matches — the tournament may be complete.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function EmptyState({
  status,
}: {
  status: Awaited<ReturnType<typeof getDataStatus>>;
}) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-border bg-surface p-8">
      <h1 className="text-2xl font-semibold">🔥 Prometheus is ready</h1>
      <p className="mt-2 text-muted">
        The database and model are set up, but no match data has been ingested
        yet. Two steps:
      </p>
      <ol className="mt-4 space-y-3 text-sm">
        <li>
          <span className="font-medium text-foreground">
            1. Add a free football-data.org token.
          </span>{" "}
          Register at{" "}
          <Link
            href="https://www.football-data.org/client/register"
            className="text-accent underline"
            target="_blank"
          >
            football-data.org/client/register
          </Link>{" "}
          and paste it into{" "}
          <code className="rounded bg-surface-2 px-1">.env.local</code> as{" "}
          <code className="rounded bg-surface-2 px-1">
            FOOTBALL_DATA_API_KEY
          </code>
          .
        </li>
        <li>
          <span className="font-medium text-foreground">
            2. Ingest the data.
          </span>{" "}
          Run <code className="rounded bg-surface-2 px-1">npm run sync</code> in
          the terminal, or hit the{" "}
          <span className="font-medium text-accent">Sync</span> button above.
        </li>
      </ol>
      <p className="mt-5 text-xs text-muted">
        Current DB: {status.teams} teams · {status.matches} matches ·{" "}
        {status.predictions} predictions
      </p>
    </div>
  );
}
