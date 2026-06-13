import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getMatch,
  getTeamNews,
  getTeamForm,
  getGroupStandings,
} from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import {
  TeamBadge,
  ProbBar,
  PossessionBar,
  FormPills,
  ConfidenceTag,
  StatusPill,
} from "@/components/ui";
import { localDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

type Scoreline = { home: number; away: number; prob: number };

function MiniMarkdown({ text }: { text: string }) {
  // minimal: split paragraphs, render **bold**
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground/90">
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i}>
          {para.split(/(\*\*[^*]+\*\*)/g).map((seg, j) =>
            seg.startsWith("**") && seg.endsWith("**") ? (
              <strong key={j} className="font-semibold text-foreground">
                {seg.slice(2, -2)}
              </strong>
            ) : (
              <span key={j}>{seg}</span>
            )
          )}
        </p>
      ))}
    </div>
  );
}

function Card({
  title,
  children,
  accent,
}: {
  title?: string;
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border bg-surface p-5 ${
        accent ? "border-accent/40" : "border-border"
      }`}
    >
      {title && (
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

export default async function MatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const matchId = Number(id);
  if (!Number.isFinite(matchId)) notFound();

  const match = await getMatch(matchId);
  if (!match) notFound();

  const p = match.prediction;
  const finished = match.status === "FINISHED";

  const [homeForm, awayForm, homeNews, awayNews, accRows] = await Promise.all([
    match.home_team_id ? getTeamForm(match.home_team_id) : Promise.resolve([]),
    match.away_team_id ? getTeamForm(match.away_team_id) : Promise.resolve([]),
    match.home_team_id ? getTeamNews(match.home_team_id) : Promise.resolve([]),
    match.away_team_id ? getTeamNews(match.away_team_id) : Promise.resolve([]),
    supabase
      .from("prediction_accuracy")
      .select("*")
      .eq("match_id", matchId)
      .limit(1)
      .then((r) => r.data ?? []),
  ]);
  const standings =
    match.group_name && match.stage === "GROUP_STAGE"
      ? await getGroupStandings(match.group_name)
      : [];
  const accuracy = accRows[0];
  const scorelines = (p?.scoreline_probs as Scoreline[] | null) ?? [];

  return (
    <div>
      <Link href="/" className="text-xs text-muted hover:text-foreground">
        ← Calendar
      </Link>

      {/* Header */}
      <div className="mt-2 rounded-2xl border border-border bg-surface p-6">
        <div className="mb-4 flex items-center justify-center gap-3 text-xs text-muted">
          <span>{localDateTime(match.utc_date)}</span>
          {match.group_name && <span>· Group {match.group_name}</span>}
          {match.stage && (
            <span>· {match.stage.replaceAll("_", " ").toLowerCase()}</span>
          )}
          {match.venue && <span>· {match.venue}</span>}
          <StatusPill status={match.status} />
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <TeamBadge team={match.home} size={56} className="flex-col text-lg font-semibold" />
            <span className="text-xs text-muted">
              Elo {Math.round(match.home?.elo ?? 0)}
            </span>
          </div>
          <div className="text-center">
            {finished ? (
              <div className="font-mono text-4xl font-bold">
                {match.home_score}
                <span className="text-muted">–</span>
                {match.away_score}
              </div>
            ) : p ? (
              <div>
                <div className="font-mono text-3xl font-bold text-muted">
                  {p.pred_home_score_mode}–{p.pred_away_score_mode}
                </div>
                <div className="text-[10px] uppercase text-muted">predicted</div>
              </div>
            ) : (
              <div className="text-2xl text-muted">vs</div>
            )}
          </div>
          <div className="flex flex-col items-center gap-2 text-center">
            <TeamBadge team={match.away} size={56} className="flex-col text-lg font-semibold" />
            <span className="text-xs text-muted">
              Elo {Math.round(match.away?.elo ?? 0)}
            </span>
          </div>
        </div>
      </div>

      {!p ? (
        <p className="mt-6 rounded-xl border border-border bg-surface p-6 text-center text-muted">
          No prediction yet for this match. Run a sync to generate one.
        </p>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          {/* Prediction */}
          <div className="space-y-5 lg:col-span-2">
            <Card title="Prediction" accent>
              <ProbBar
                home={p.home_win_prob ?? 0}
                draw={p.draw_prob ?? 0}
                away={p.away_win_prob ?? 0}
                homeLabel={match.home?.name}
                awayLabel={match.away?.name}
              />
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat
                  label="Expected goals"
                  value={`${(p.expected_goals_home ?? 0).toFixed(2)} – ${(
                    p.expected_goals_away ?? 0
                  ).toFixed(2)}`}
                />
                <Stat
                  label="Likely score"
                  value={`${p.pred_home_score_mode}–${p.pred_away_score_mode}`}
                />
                <Stat
                  label="Model"
                  value={p.used_llm ? "Elo + Poisson + AI" : "Elo + Poisson"}
                />
                <div>
                  <div className="text-xs text-muted">Confidence</div>
                  <ConfidenceTag value={p.confidence} />
                </div>
              </div>
              <div className="mt-4">
                <div className="mb-1 text-xs text-muted">Predicted possession</div>
                <PossessionBar
                  home={p.pred_home_possession ?? 50}
                  away={p.pred_away_possession ?? 50}
                />
              </div>
            </Card>

            {(p.analysis_md || p.news_summary) && (
              <Card title="AI match analysis" accent>
                {p.news_summary && (
                  <p className="mb-3 rounded-lg bg-surface-2 p-3 text-xs text-muted">
                    <span className="font-semibold text-foreground">
                      News digest:{" "}
                    </span>
                    {p.news_summary}
                  </p>
                )}
                {p.analysis_md && <MiniMarkdown text={p.analysis_md} />}
              </Card>
            )}

            {scorelines.length > 0 && (
              <Card title="Most likely scorelines">
                <div className="flex flex-wrap gap-2">
                  {scorelines.map((s, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm"
                    >
                      <span className="font-mono">
                        {s.home}–{s.away}
                      </span>{" "}
                      <span className="text-muted">
                        {(s.prob * 100).toFixed(0)}%
                      </span>
                    </span>
                  ))}
                </div>
              </Card>
            )}

            {finished && accuracy && (
              <Card title="Prediction vs actual">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <Stat
                    label="Outcome"
                    value={accuracy.outcome_correct ? "✓ Correct" : "✗ Missed"}
                  />
                  <Stat
                    label="Exact score"
                    value={accuracy.exact_score ? "✓ Yes" : "No"}
                  />
                  <Stat
                    label="Brier"
                    value={(accuracy.brier_score ?? 0).toFixed(3)}
                  />
                </div>
              </Card>
            )}
          </div>

          {/* Side column */}
          <div className="space-y-5">
            <Card title="Recent form">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 text-sm font-medium">
                    {match.home?.name}
                  </div>
                  <FormPills form={homeForm} />
                </div>
                <div>
                  <div className="mb-1 text-sm font-medium">
                    {match.away?.name}
                  </div>
                  <FormPills form={awayForm} />
                </div>
              </div>
            </Card>

            {standings.length > 0 && (
              <Card title={`Group ${match.group_name}`}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th className="text-left font-normal">Team</th>
                      <th className="font-normal">P</th>
                      <th className="font-normal">GD</th>
                      <th className="font-normal">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((r) => {
                      const here =
                        r.team.id === match.home_team_id ||
                        r.team.id === match.away_team_id;
                      return (
                        <tr
                          key={r.team.id}
                          className={here ? "text-accent" : ""}
                        >
                          <td className="py-0.5 text-left">{r.team.tla ?? r.team.name}</td>
                          <td className="text-center">{r.played}</td>
                          <td className="text-center">{r.gf - r.ga}</td>
                          <td className="text-center font-semibold">{r.pts}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            )}

            <NewsCard title={match.home?.name ?? "Home"} items={homeNews} />
            <NewsCard title={match.away?.name ?? "Away"} items={awayNews} />
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

function NewsCard({
  title,
  items,
}: {
  title: string;
  items: { id: number; title: string; url: string; source: string | null }[];
}) {
  return (
    <Card title={`${title} news`}>
      {items.length ? (
        <ul className="space-y-2">
          {items.slice(0, 6).map((n) => (
            <li key={n.id}>
              <a
                href={n.url}
                target="_blank"
                rel="noreferrer"
                className="block text-sm leading-snug hover:text-accent"
              >
                {n.title}
                {n.source && (
                  <span className="block text-[10px] text-muted">
                    {n.source}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">No news collected yet.</p>
      )}
    </Card>
  );
}
