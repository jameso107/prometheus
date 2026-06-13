import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getMatch,
  getTeamNews,
  getTeamForm,
  getGroupStandings,
  getMatchEnrichment,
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
type PlayerOut = { name: string; importance: number; reason: string };
type Facts = {
  key_players_out?: PlayerOut[];
  rest_days?: number | null;
  long_travel?: boolean;
  acclimatized_to_venue?: boolean;
};

const pct = (x: number | null | undefined) => `${((x ?? 0) * 100).toFixed(0)}%`;

function MiniMarkdown({ text }: { text: string }) {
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
      className={`rounded-2xl border bg-surface p-5 ${accent ? "border-accent/40" : "border-border"}`}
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

/** model / market / blend comparison */
function SourceRow({
  label,
  h,
  d,
  a,
  strong,
}: {
  label: string;
  h: number | null;
  d: number | null;
  a: number | null;
  strong?: boolean;
}) {
  if (h == null) return null;
  return (
    <div
      className={`grid grid-cols-[64px_1fr_1fr_1fr] items-center gap-2 text-sm ${strong ? "font-semibold" : "text-muted"}`}
    >
      <span className="text-xs uppercase tracking-wide">{label}</span>
      <span className="text-home">{pct(h)}</span>
      <span>{pct(d)}</span>
      <span className="text-away">{pct(a)}</span>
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
  const knockout = Boolean(match.stage && match.stage !== "GROUP_STAGE");

  const [homeForm, awayForm, homeNews, awayNews, enrichment, accRows] =
    await Promise.all([
      match.home_team_id ? getTeamForm(match.home_team_id) : Promise.resolve([]),
      match.away_team_id ? getTeamForm(match.away_team_id) : Promise.resolve([]),
      match.home_team_id ? getTeamNews(match.home_team_id) : Promise.resolve([]),
      match.away_team_id ? getTeamNews(match.away_team_id) : Promise.resolve([]),
      getMatchEnrichment(matchId),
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
  const hFacts = (enrichment?.home_facts as Facts | null) ?? null;
  const aFacts = (enrichment?.away_facts as Facts | null) ?? null;

  return (
    <div>
      <Link href="/" className="text-xs text-muted hover:text-foreground">
        ← Calendar
      </Link>

      {/* Header */}
      <div className="mt-2 rounded-2xl border border-border bg-surface p-6">
        <div className="mb-4 flex flex-wrap items-center justify-center gap-3 text-xs text-muted">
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
            <span className="text-xs text-muted">Elo {Math.round(match.home?.elo ?? 0)}</span>
          </div>
          <div className="text-center">
            {finished ? (
              <div className="font-mono text-4xl font-bold">
                {match.home_score}<span className="text-muted">–</span>{match.away_score}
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
            <span className="text-xs text-muted">Elo {Math.round(match.away?.elo ?? 0)}</span>
          </div>
        </div>
      </div>

      {!p ? (
        <p className="mt-6 rounded-xl border border-border bg-surface p-6 text-center text-muted">
          No prediction yet for this match. Run a sync to generate one.
        </p>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card title="Prediction" accent>
              <ProbBar
                home={p.home_win_prob ?? 0}
                draw={p.draw_prob ?? 0}
                away={p.away_win_prob ?? 0}
                homeLabel={match.home?.name}
                awayLabel={match.away?.name}
              />
              {p.mkt_home_prob != null && (
                <div className="mt-4 space-y-1 rounded-lg bg-surface-2 p-3">
                  <div className="grid grid-cols-[64px_1fr_1fr_1fr] gap-2 text-[10px] uppercase tracking-wide text-muted">
                    <span></span><span>Home</span><span>Draw</span><span>Away</span>
                  </div>
                  <SourceRow label="Model" h={p.model_home_prob} d={p.model_draw_prob} a={p.model_away_prob} />
                  <SourceRow label="Market" h={p.mkt_home_prob} d={p.mkt_draw_prob} a={p.mkt_away_prob} />
                  <SourceRow label="Blend" h={p.home_win_prob} d={p.draw_prob} a={p.away_win_prob} strong />
                  <p className="pt-1 text-[10px] text-muted">
                    Blend = {Math.round((p.ensemble_weight ?? 0) * 100)}% model /{" "}
                    {Math.round((1 - (p.ensemble_weight ?? 0)) * 100)}% market (de-vigged).
                  </p>
                </div>
              )}
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Expected goals" value={`${(p.expected_goals_home ?? 0).toFixed(2)} – ${(p.expected_goals_away ?? 0).toFixed(2)}`} />
                <Stat label="Likely score" value={`${p.pred_home_score_mode}–${p.pred_away_score_mode}`} />
                <Stat label="Model" value="Elo + Dixon-Coles" />
                <div>
                  <div className="text-xs text-muted">Confidence</div>
                  <ConfidenceTag value={p.confidence} />
                </div>
              </div>
              <div className="mt-4">
                <div className="mb-1 text-xs text-muted">Predicted possession</div>
                <PossessionBar home={p.pred_home_possession ?? 50} away={p.pred_away_possession ?? 50} />
              </div>
            </Card>

            <Card title={`Simulation · ${(p.sim_count ?? 0).toLocaleString()} runs`}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Stat label="Both teams score" value={pct(p.p_btts)} />
                <Stat label="Over 2.5 goals" value={pct(p.p_over25)} />
                <Stat label="Under 2.5 goals" value={pct(p.p_under25)} />
                <Stat label={`${match.home?.tla ?? "Home"} clean sheet`} value={pct(p.p_home_cs)} />
                <Stat label={`${match.away?.tla ?? "Away"} clean sheet`} value={pct(p.p_away_cs)} />
                {knockout && p.p_home_advance != null && (
                  <Stat
                    label="Advance (incl. ET/pens)"
                    value={`${match.home?.tla} ${pct(p.p_home_advance)} · ${match.away?.tla} ${pct(p.p_away_advance)}`}
                  />
                )}
              </div>
            </Card>

            {enrichment?.analysis_md && (
              <Card title="AI match analysis" accent>
                {enrichment.news_summary && (
                  <p className="mb-3 rounded-lg bg-surface-2 p-3 text-xs text-muted">
                    <span className="font-semibold text-foreground">News digest: </span>
                    {enrichment.news_summary}
                  </p>
                )}
                <MiniMarkdown text={enrichment.analysis_md} />
                <p className="mt-3 text-[10px] text-muted">
                  Facts extracted by {enrichment.reasoning_model}; converted to bounded Elo
                  adjustments (below). Probabilities come from the model, not the LLM.
                </p>
              </Card>
            )}

            {scorelines.length > 0 && (
              <Card title="Most likely scorelines">
                <div className="flex flex-wrap gap-2">
                  {scorelines.map((s, i) => (
                    <span key={i} className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm">
                      <span className="font-mono">{s.home}–{s.away}</span>{" "}
                      <span className="text-muted">{(s.prob * 100).toFixed(0)}%</span>
                    </span>
                  ))}
                </div>
              </Card>
            )}

            {finished && accuracy && (
              <Card title="Prediction vs actual">
                <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
                  <Stat label="Outcome" value={accuracy.outcome_correct ? "✓ Correct" : "✗ Missed"} />
                  <Stat label="Exact score" value={accuracy.exact_score ? "✓ Yes" : "No"} />
                  <Stat label="RPS" value={(accuracy.rps ?? 0).toFixed(3)} />
                  <Stat label="Brier" value={(accuracy.brier_score ?? 0).toFixed(3)} />
                </div>
              </Card>
            )}
          </div>

          {/* Side column */}
          <div className="space-y-5">
            <Card title="Recent form">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 text-sm font-medium">{match.home?.name}</div>
                  <FormPills form={homeForm} />
                </div>
                <div>
                  <div className="mb-1 text-sm font-medium">{match.away?.name}</div>
                  <FormPills form={awayForm} />
                </div>
              </div>
            </Card>

            {enrichment && (hFacts || aFacts) && (
              <Card title="Adjustments applied">
                <TeamFacts name={match.home?.name ?? "Home"} facts={hFacts} adj={enrichment.home_elo_adj} />
                <div className="my-3 border-t border-border" />
                <TeamFacts name={match.away?.name ?? "Away"} facts={aFacts} adj={enrichment.away_elo_adj} />
              </Card>
            )}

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
                      const here = r.team.id === match.home_team_id || r.team.id === match.away_team_id;
                      return (
                        <tr key={r.team.id} className={here ? "text-accent" : ""}>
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

function TeamFacts({
  name,
  facts,
  adj,
}: {
  name: string;
  facts: Facts | null;
  adj: number;
}) {
  const out = facts?.key_players_out ?? [];
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium">{name}</span>
        <span className={`text-xs font-semibold ${adj < 0 ? "text-away" : adj > 0 ? "text-accent" : "text-muted"}`}>
          {adj > 0 ? "+" : ""}{adj} Elo
        </span>
      </div>
      <ul className="space-y-0.5 text-xs text-muted">
        {out.length > 0 ? (
          out.map((pl, i) => (
            <li key={i}>
              🩹 <span className="text-foreground">{pl.name}</span> out ({pl.reason})
            </li>
          ))
        ) : (
          <li>No key absences flagged</li>
        )}
        {facts?.rest_days != null && <li>Rest: {facts.rest_days} days</li>}
        {facts?.long_travel && <li>Long travel</li>}
        {facts?.acclimatized_to_venue === false && <li>Not acclimatized to venue</li>}
      </ul>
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
              <a href={n.url} target="_blank" rel="noreferrer" className="block text-sm leading-snug hover:text-accent">
                {n.title}
                {n.source && <span className="block text-[10px] text-muted">{n.source}</span>}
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
