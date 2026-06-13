import Link from "next/link";
import { notFound } from "next/navigation";
import { getMatchesForDate } from "@/lib/queries";
import { MatchCard } from "@/components/MatchCard";
import { format, parseISO, addDays } from "date-fns";

export const dynamic = "force-dynamic";

export default async function DayPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  const matches = await getMatchesForDate(date);
  const d = parseISO(date);
  const prev = format(addDays(d, -1), "yyyy-MM-dd");
  const next = format(addDays(d, 1), "yyyy-MM-dd");

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <div>
          <Link href="/" className="text-xs text-muted hover:text-foreground">
            ← Calendar
          </Link>
          <h1 className="text-2xl font-semibold">
            {format(d, "EEEE, d MMMM yyyy")}
          </h1>
          <p className="text-sm text-muted">
            {matches.length} match{matches.length === 1 ? "" : "es"}
          </p>
        </div>
        <div className="flex gap-1">
          <Link
            href={`/day/${prev}`}
            className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:bg-surface"
          >
            ‹ Prev
          </Link>
          <Link
            href={`/day/${next}`}
            className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:bg-surface"
          >
            Next ›
          </Link>
        </div>
      </div>

      {matches.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {matches.map((m) => (
            <MatchCard key={m.id} match={m} />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-surface p-8 text-center text-muted">
          No matches scheduled on this day.
        </p>
      )}
    </div>
  );
}
