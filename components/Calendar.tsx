"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";

type Day = { date: string; count: number; finished: number };

export function Calendar({
  days,
  initialMonth,
}: {
  days: Day[];
  initialMonth: string;
}) {
  const router = useRouter();
  const byDate = useMemo(() => {
    const m = new Map<string, Day>();
    for (const d of days) m.set(d.date, d);
    return m;
  }, [days]);

  const [cursor, setCursor] = useState(() => parseISO(`${initialMonth}-01`));

  const grid = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [cursor]);

  const todayKey = format(new Date(), "yyyy-MM-dd");

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{format(cursor, "MMMM yyyy")}</h2>
        <div className="flex gap-1">
          <button
            onClick={() => setCursor((c) => addMonths(c, -1))}
            className="rounded-md border border-border px-3 py-1 text-sm text-muted hover:bg-surface-2"
          >
            ‹
          </button>
          <button
            onClick={() => setCursor(new Date())}
            className="rounded-md border border-border px-3 py-1 text-sm text-muted hover:bg-surface-2"
          >
            Today
          </button>
          <button
            onClick={() => setCursor((c) => addMonths(c, 1))}
            className="rounded-md border border-border px-3 py-1 text-sm text-muted hover:bg-surface-2"
          >
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {grid.map((d) => {
          const key = format(d, "yyyy-MM-dd");
          const info = byDate.get(key);
          const inMonth = isSameMonth(d, cursor);
          const isToday = key === todayKey;
          const clickable = Boolean(info);
          return (
            <button
              key={key}
              disabled={!clickable}
              onClick={() => router.push(`/day/${key}`)}
              className={[
                "relative aspect-square rounded-lg border p-1.5 text-left text-sm transition",
                inMonth ? "" : "opacity-35",
                clickable
                  ? "border-border bg-surface-2 hover:border-accent hover:bg-surface-2/70 cursor-pointer"
                  : "border-transparent cursor-default",
                isToday ? "ring-1 ring-accent" : "",
              ].join(" ")}
            >
              <span className={isToday ? "font-bold text-accent" : ""}>
                {format(d, "d")}
              </span>
              {info && (
                <span className="absolute bottom-1 left-1 right-1 flex items-center gap-1">
                  <span className="rounded bg-accent/20 px-1 text-[10px] font-semibold text-accent">
                    {info.count}
                  </span>
                  {info.finished > 0 && (
                    <span className="text-[10px] text-muted">
                      {info.finished} FT
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
