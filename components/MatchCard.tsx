import Link from "next/link";
import type { MatchFull } from "@/lib/queries";
import { TeamBadge, ProbBar, ConfidenceTag, StatusPill } from "./ui";
import { localTime } from "@/lib/time";

const time = (utc: string) => localTime(utc);

export function MatchCard({ match }: { match: MatchFull }) {
  const p = match.prediction;
  const finished = match.status === "FINISHED";

  return (
    <Link
      href={`/match/${match.id}`}
      className="block rounded-xl border border-border bg-surface p-4 transition hover:border-accent/50 hover:bg-surface-2"
    >
      <div className="mb-3 flex items-center justify-between text-xs text-muted">
        <span>
          {time(match.utc_date)}
          {match.group_name ? ` · Group ${match.group_name}` : ""}
          {match.stage && match.stage !== "GROUP_STAGE"
            ? ` · ${match.stage.replaceAll("_", " ")}`
            : ""}
        </span>
        <StatusPill status={match.status} />
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <TeamBadge team={match.home} className="font-medium" />
        <div className="text-center font-mono text-lg">
          {finished ? (
            <span>
              {match.home_score}
              <span className="text-muted">–</span>
              {match.away_score}
            </span>
          ) : p ? (
            <span className="text-muted">
              {p.pred_home_score_mode}
              <span className="text-xs"> – </span>
              {p.pred_away_score_mode}
            </span>
          ) : (
            <span className="text-muted">v</span>
          )}
        </div>
        <TeamBadge
          team={match.away}
          className="flex-row-reverse text-right font-medium"
        />
      </div>

      {p && (
        <div className="mt-3">
          <ProbBar
            home={p.home_win_prob ?? 0}
            draw={p.draw_prob ?? 0}
            away={p.away_win_prob ?? 0}
            homeLabel={match.home?.tla ?? undefined}
            awayLabel={match.away?.tla ?? undefined}
          />
          <div className="mt-2 flex items-center justify-between">
            <ConfidenceTag value={p.confidence} />
            <span className="flex gap-1.5 text-[10px] text-muted">
              {p.model_version?.includes("market") && (
                <span className="text-home">✦ market</span>
              )}
              {p.model_version?.includes("facts") && (
                <span className="text-accent">✦ facts</span>
              )}
            </span>
          </div>
        </div>
      )}
    </Link>
  );
}
