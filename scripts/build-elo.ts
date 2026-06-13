/**
 * Compute data-driven current Elo ratings by running the full history of
 * international results through the Elo model, then write them onto our teams.
 *
 * Excludes the in-progress 2026 World Cup so the baseline is each team's
 * pre-tournament strength; our own sync then applies the actual WC results on
 * top (elo_history is cleared here so they re-apply cleanly with no double count).
 */
import { supabase } from "../lib/supabase";
import { loadMatches, runElo, canon } from "../lib/intl-data";
import { PARAMS } from "../lib/params";

async function main() {
  console.log("Loading internationals dataset…");
  const all = await loadMatches();
  // exclude the current World Cup (applied later from football-data)
  const matches = all.filter(
    (m) => !(m.date >= "2026-06-01" && /world cup/i.test(m.tournament))
  );
  console.log(
    `${all.length} played matches (${all.length - matches.length} excluded as WC2026).`
  );

  const ratings = runElo(matches, {
    k: PARAMS.eloK,
    hfaElo: PARAMS.eloHFA,
  });
  console.log(`Computed Elo for ${ratings.size} national teams.`);

  const { data: teams } = await supabase.from("teams").select("id, name");
  let matched = 0;
  const unmatched: string[] = [];
  for (const t of teams ?? []) {
    const elo = ratings.get(canon(t.name));
    if (elo == null) {
      unmatched.push(t.name);
      continue;
    }
    await supabase
      .from("teams")
      .update({ elo: Math.round(elo * 10) / 10 })
      .eq("id", t.id);
    matched++;
  }

  // clear Elo history so finished WC results re-apply onto the fresh baseline
  await supabase.from("elo_history").delete().neq("id", 0);

  console.log(`Updated ${matched} teams.`);
  if (unmatched.length)
    console.log("UNMATCHED (left at default):", unmatched.join(", "));

  // show the strongest for a sanity check
  const { data: top } = await supabase
    .from("teams")
    .select("name, elo")
    .order("elo", { ascending: false })
    .limit(12);
  console.log("\nTop ratings:");
  for (const t of top ?? []) console.log(`  ${t.elo}  ${t.name}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
