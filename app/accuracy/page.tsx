import Link from "next/link";
import {
  getAccuracyStats,
  getDataStatus,
  getCalibration,
  getDisagreements,
} from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import { format } from "date-fns";

export const dynamic = "force-dynamic";

// Held-out backtest reference (see lib/params.ts / scripts/backtest.ts)
const BACKTEST = {
  matches: 4258,
  rps: 0.171,
  rpsUniform: 0.24,
  logLoss: 0.873,
  acc: 0.605,
};

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-3xl font-bold">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

function ReliabilityChart({
  data,
}: {
  data: { predicted: number; actual: number; n: number }[];
}) {
  const W = 280,
    H = 280,
    pad = 28;
  const sx = (v: number) => pad + v * (W - 2 * pad);
  const sy = (v: number) => H - pad - v * (H - 2 * pad);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[320px]">
      <rect x={pad} y={pad} width={W - 2 * pad} height={H - 2 * pad} fill="var(--surface-2)" rx="6" />
      {/* perfect-calibration diagonal */}
      <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke="var(--muted)" strokeDasharray="4 4" strokeWidth="1" />
      {/* points */}
      {data.map((d, i) => (
        <circle key={i} cx={sx(d.predicted)} cy={sy(d.actual)} r={Math.max(3, Math.min(9, Math.sqrt(d.n)))} fill="var(--accent)" fillOpacity="0.75" />
      ))}
      {data.length > 1 && (
        <polyline
          points={data.map((d) => `${sx(d.predicted)},${sy(d.actual)}`).join(" ")}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
      )}
      <text x={W / 2} y={H - 6} textAnchor="middle" fontSize="9" fill="var(--muted)">predicted probability</text>
      <text x={10} y={H / 2} textAnchor="middle" fontSize="9" fill="var(--muted)" transform={`rotate(-90 10 ${H / 2})`}>observed frequency</text>
    </svg>
  );
}

export default async function AccuracyPage() {
  const [stats, status, calib, disagreements] = await Promise.all([
    getAccuracyStats(),
    getDataStatus(),
    getCalibration(),
    getDisagreements(8),
  ]);

  const { data: log } = await supabase
    .from("sync_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(8);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Model performance</h1>
        <p className="text-sm text-muted">
          Validated on a held-out backtest, then tracked live as World Cup matches finish.
        </p>
      </div>

      {/* Backtest */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
          Held-out backtest · {BACKTEST.matches.toLocaleString()} internationals (2022→now)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="RPS" value={BACKTEST.rps.toFixed(3)} sub={`vs ${BACKTEST.rpsUniform} uniform · lower better`} />
          <Metric label="Log-loss" value={BACKTEST.logLoss.toFixed(3)} sub="vs 1.099 uniform" />
          <Metric label="Outcome accuracy" value={`${(BACKTEST.acc * 100).toFixed(0)}%`} sub="correct W/D/L" />
          <Metric label="Calibration" value="Tight" sub="see curve below" />
        </div>
        <p className="mt-2 text-xs text-muted">
          Params fit on 2008–2018, selected on 2019–2022, reported on 2022→now (no leakage).
        </p>
      </section>

      {/* Live */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
          Live · {stats.n} scored World Cup match{stats.n === 1 ? "" : "es"}
        </h2>
        {stats.n === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-5 text-sm text-muted">
            No World Cup predictions have been scored yet. Each upcoming match has a
            stored prediction; once it finishes and a sync runs, its RPS/Brier and the
            reliability curve below populate here.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <div className="grid grid-cols-2 gap-4">
              <Metric label="RPS" value={stats.avgRps.toFixed(3)} />
              <Metric label="Log-loss" value={stats.avgLogLoss.toFixed(3)} />
              <Metric label="Outcome acc" value={`${(stats.outcomeAcc * 100).toFixed(0)}%`} />
              <Metric label="Exact score" value={`${(stats.exactRate * 100).toFixed(0)}%`} />
            </div>
            <div className="rounded-2xl border border-border bg-surface p-5">
              <h3 className="mb-2 text-sm font-semibold text-muted">Reliability</h3>
              <ReliabilityChart data={calib.reliability} />
            </div>
          </div>
        )}
      </section>

      {/* Model vs market */}
      {disagreements.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
            Where we most disagree with the market
          </h2>
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 text-left font-normal">Match</th>
                  <th className="px-2 py-2 font-normal">Model (H/D/A)</th>
                  <th className="px-2 py-2 font-normal">Market (H/D/A)</th>
                  <th className="px-3 py-2 font-normal">Gap</th>
                </tr>
              </thead>
              <tbody>
                {disagreements.map((d) => {
                  const f = (x: number | null) => `${((x ?? 0) * 100).toFixed(0)}`;
                  return (
                    <tr key={d.match_id} className="border-t border-border">
                      <td className="px-4 py-2">
                        <Link href={`/match/${d.match_id}`} className="hover:text-accent">
                          {d.match?.home?.tla ?? d.match?.home?.name} v{" "}
                          {d.match?.away?.tla ?? d.match?.away?.name}
                        </Link>
                      </td>
                      <td className="px-2 py-2 text-center font-mono text-xs">
                        {f(d.model_home_prob)}/{f(d.model_draw_prob)}/{f(d.model_away_prob)}
                      </td>
                      <td className="px-2 py-2 text-center font-mono text-xs text-muted">
                        {f(d.mkt_home_prob)}/{f(d.mkt_draw_prob)}/{f(d.mkt_away_prob)}
                      </td>
                      <td className="px-3 py-2 text-center font-semibold text-warn">
                        {(d.tvd * 100).toFixed(0)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            Gap = total variation distance between our model and the de-vigged market. Large
            gaps are either genuine edges or signal a data issue worth a look.
          </p>
        </section>
      )}

      {/* Status + log */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Data status</h3>
          <ul className="space-y-1 text-sm">
            <li className="flex justify-between"><span className="text-muted">Teams</span><span>{status.teams}</span></li>
            <li className="flex justify-between"><span className="text-muted">Matches</span><span>{status.matches}</span></li>
            <li className="flex justify-between"><span className="text-muted">Predictions</span><span>{status.predictions}</span></li>
            {status.lastSync && (
              <li className="flex justify-between">
                <span className="text-muted">Last sync</span>
                <span>{format(new Date(status.lastSync.created_at), "d MMM HH:mm")}</span>
              </li>
            )}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Recent activity</h3>
          {log?.length ? (
            <ul className="space-y-1.5 text-sm">
              {log.map((l) => (
                <li key={l.id} className="flex justify-between gap-3">
                  <span>
                    <span className={l.ok ? "text-accent" : "text-away"}>{l.ok ? "✓" : "✗"}</span>{" "}
                    <span className="text-muted">{l.kind}</span> {l.detail}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{format(new Date(l.created_at), "HH:mm")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No syncs yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
