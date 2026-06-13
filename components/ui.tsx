import Image from "next/image";
import type { Team } from "@/lib/queries";

export function TeamBadge({
  team,
  size = 28,
  className = "",
}: {
  team: Team | null;
  size?: number;
  className?: string;
}) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      {team?.crest ? (
        // crests are small remote svg/png; unoptimized keeps next/image config simple
        <Image
          src={team.crest}
          alt={team.name}
          width={size}
          height={size}
          unoptimized
          className="rounded-sm object-contain"
          style={{ width: size, height: size }}
        />
      ) : (
        <span
          className="grid place-items-center rounded-sm bg-surface-2 text-[10px] text-muted"
          style={{ width: size, height: size }}
        >
          {team?.tla ?? "?"}
        </span>
      )}
      <span className="truncate">{team?.name ?? "TBD"}</span>
    </span>
  );
}

/** Three-way probability bar (home / draw / away). */
export function ProbBar({
  home,
  draw,
  away,
  homeLabel,
  awayLabel,
}: {
  home: number;
  draw: number;
  away: number;
  homeLabel?: string;
  awayLabel?: string;
}) {
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted">
        <span className="text-home">{homeLabel}</span>
        <span>Draw</span>
        <span className="text-away">{awayLabel}</span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div className="bg-home" style={{ width: pct(home) }} />
        <div className="bg-draw/60 bg-[var(--draw)]" style={{ width: pct(draw) }} />
        <div className="bg-away" style={{ width: pct(away) }} />
      </div>
      <div className="mt-1 flex justify-between text-xs font-medium">
        <span className="text-home">{pct(home)}</span>
        <span className="text-muted">{pct(draw)}</span>
        <span className="text-away">{pct(away)}</span>
      </div>
    </div>
  );
}

export function PossessionBar({
  home,
  away,
}: {
  home: number;
  away: number;
}) {
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full">
        <div
          className="bg-home text-[9px] leading-3 text-[#04130c]"
          style={{ width: `${home}%` }}
        />
        <div className="bg-away" style={{ width: `${away}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs">
        <span className="text-home font-medium">{home}%</span>
        <span className="text-muted">possession</span>
        <span className="text-away font-medium">{away}%</span>
      </div>
    </div>
  );
}

export function FormPills({
  form,
}: {
  form: { result: "W" | "D" | "L"; label: string }[];
}) {
  if (!form.length) return <span className="text-xs text-muted">No recent results</span>;
  const color = { W: "bg-accent text-[#04130c]", D: "bg-surface-2 text-muted", L: "bg-away/80 text-white" };
  return (
    <div className="flex gap-1">
      {form.map((f, i) => (
        <span
          key={i}
          title={f.label}
          className={`grid h-5 w-5 place-items-center rounded text-[10px] font-bold ${color[f.result]}`}
        >
          {f.result}
        </span>
      ))}
    </div>
  );
}

export function ConfidenceTag({ value }: { value: number | null }) {
  const v = value ?? 0;
  const label = v > 0.55 ? "High" : v > 0.3 ? "Medium" : "Low";
  const cls =
    v > 0.55 ? "text-accent" : v > 0.3 ? "text-warn" : "text-muted";
  return (
    <span className={`text-xs font-medium ${cls}`}>
      {label} confidence · {(v * 100).toFixed(0)}%
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const live = ["IN_PLAY", "PAUSED"].includes(status);
  const done = status === "FINISHED";
  const cls = live
    ? "bg-away/20 text-away animate-pulse"
    : done
      ? "bg-surface-2 text-muted"
      : "bg-accent/15 text-accent";
  const label = live ? "LIVE" : done ? "FT" : "Upcoming";
  return (
    <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
      {label}
    </span>
  );
}
