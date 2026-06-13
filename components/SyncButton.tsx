"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function SyncButton() {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const router = useRouter();

  async function sync() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const json = await res.json();
      if (json.ok) {
        const r = json.result;
        setMsg(
          `✓ ${r.fixtures.matches} matches · ${r.predictions} predictions`
        );
        startTransition(() => router.refresh());
      } else {
        setMsg(`✗ ${json.error?.slice(0, 60) ?? "sync failed"}`);
      }
    } catch (e) {
      setMsg(`✗ ${(e as Error).message.slice(0, 60)}`);
    } finally {
      setLoading(false);
      setTimeout(() => setMsg(null), 6000);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {msg && <span className="hidden text-xs text-muted md:inline">{msg}</span>}
      <button
        onClick={sync}
        disabled={loading}
        className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-[#04130c] hover:brightness-110 disabled:opacity-60"
      >
        {loading ? "Syncing…" : "Sync"}
      </button>
    </div>
  );
}
