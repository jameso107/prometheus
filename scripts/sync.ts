import { runHourly, runFullSync } from "../lib/sync";

async function main() {
  const args = new Set(process.argv.slice(2));
  const full = args.has("--full"); // also refresh news
  console.log(full ? "Full sync…" : "Hourly deterministic sync…");
  const t0 = Date.now();
  try {
    const res = full ? await runFullSync() : await runHourly();
    console.log("Done in", ((Date.now() - t0) / 1000).toFixed(1), "s");
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  } catch (e) {
    console.error("Sync failed:", (e as Error).message);
    process.exit(1);
  }
}

main();
