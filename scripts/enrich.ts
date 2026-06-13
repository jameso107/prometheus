import { enrichMatches } from "../lib/enrich";

const limit = process.argv[2] ? Number(process.argv[2]) : undefined;

enrichMatches(limit)
  .then((n) => {
    console.log(`Enriched ${n} matches.`);
    process.exit(0);
  })
  .catch((e) => {
    console.error("Enrich failed:", (e as Error).message);
    process.exit(1);
  });
