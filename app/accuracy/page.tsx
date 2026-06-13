import { getAccuracyStats, getDataStatus } from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import { format } from "date-fns";

export const dynamic = "force-dynamic";

function Metric({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-3xl font-bold">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export default async function AccuracyPage() {
  const [stats, status] = await Promise.all([
    getAccuracyStats(),
    getDataStatus(),
  ]);

  const { data: log } = await supabase
    .from("sync_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Model performance</h1>
        <p className="text-sm text-muted">
          Scored on {stats.n} finished match{stats.n === 1 ? "" : "es"} that had a
          prediction beforehand. The model also re-rates every team via Elo as
          results come in.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Outcome accuracy"
          value={`${(stats.outcomeAcc * 100).toFixed(0)}%`}
          sub="correct W/D/L pick"
        />
        <Metric
          label="Exact scoreline"
          value={`${(stats.exactRate * 100).toFixed(0)}%`}
          sub="modal score matched"
        />
        <Metric
          label="Avg Brier"
          value={stats.avgBrier.toFixed(3)}
          sub="lower is better (0–2)"
        />
        <Metric
          label="Avg goal error"
          value={stats.avgScoreErr.toFixed(2)}
          sub="|pred − actual| total goals"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
            Data status
          </h3>
          <ul className="space-y-1 text-sm">
            <li className="flex justify-between">
              <span className="text-muted">Teams</span>
              <span>{status.teams}</span>
            </li>
            <li className="flex justify-between">
              <span className="text-muted">Matches</span>
              <span>{status.matches}</span>
            </li>
            <li className="flex justify-between">
              <span className="text-muted">Predictions</span>
              <span>{status.predictions}</span>
            </li>
            {status.lastSync && (
              <li className="flex justify-between">
                <span className="text-muted">Last sync</span>
                <span>
                  {format(new Date(status.lastSync.created_at), "d MMM HH:mm")}
                </span>
              </li>
            )}
          </ul>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
            Recent sync activity
          </h3>
          {log?.length ? (
            <ul className="space-y-1.5 text-sm">
              {log.map((l) => (
                <li key={l.id} className="flex justify-between gap-3">
                  <span>
                    <span
                      className={l.ok ? "text-accent" : "text-away"}
                    >
                      {l.ok ? "✓" : "✗"}
                    </span>{" "}
                    <span className="text-muted">{l.kind}</span> {l.detail}
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    {format(new Date(l.created_at), "HH:mm")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No syncs yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
