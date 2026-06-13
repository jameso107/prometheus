import { storeOdds } from "../lib/odds";

storeOdds()
  .then((r) => {
    console.log(`Odds: ${r.events} events, ${r.matched} matched to fixtures.`);
    process.exit(0);
  })
  .catch((e) => {
    console.error("Odds fetch failed:", (e as Error).message);
    process.exit(1);
  });
