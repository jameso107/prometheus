import { runFullSync } from "../lib/sync";

async function main() {
  const args = new Set(process.argv.slice(2));
  const opts = {
    news: !args.has("--no-news"),
    llm: !args.has("--no-llm"),
  };
  console.log("Running full sync", opts, "...");
  const t0 = Date.now();
  try {
    const res = await runFullSync(opts);
    console.log("Done in", ((Date.now() - t0) / 1000).toFixed(1), "s");
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  } catch (e) {
    console.error("Sync failed:", (e as Error).message);
    process.exit(1);
  }
}

main();
