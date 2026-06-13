/** Daily job: refresh news, then run reasoning-model enrichment. */
import { syncNews } from "../lib/sync";
import { enrichMatches } from "../lib/enrich";

async function main() {
  const t0 = Date.now();
  console.log("Refreshing news…");
  const news = await syncNews();
  console.log(`News rows upserted: ${news}`);
  console.log("Running reasoning enrichment…");
  const enriched = await enrichMatches();
  console.log(
    `Enriched ${enriched} matches in ${((Date.now() - t0) / 1000).toFixed(1)}s`
  );
  process.exit(0);
}

main().catch((e) => {
  console.error("Daily job failed:", (e as Error).message);
  process.exit(1);
});
