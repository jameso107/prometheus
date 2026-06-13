# 🔥 Prometheus — World Cup prediction tool

A personal webapp that pulls together statistics and news on World Cup teams and
predicts every match: winner, scoreline, possession, simulated markets, and a
written analysis. Browse by calendar → day → match. As matches finish, results
re-rate every team (Elo) and score the model against proper scoring rules.

## Stack

- **Next.js 16** (App Router, TypeScript, Tailwind v4) — runs locally
- **Supabase** (Postgres) — cloud project `prometheus-worldcup`
- **football-data.org** — fixtures, scores, squads, results (free tier covers the WC)
- **martj42 internationals dataset** — ~49k historical results for data-driven Elo + backtesting
- **The Odds API** — bookmaker odds, de-vigged and ensembled with the model
- **Google News RSS** — per-team news (free, no key)
- **OpenAI** — a reasoning model extracts structured facts (injuries, rest, travel, altitude)

## The model

1. **Data-driven Elo.** `npm run build-elo` runs the full history of international
   results through an Elo model (params fit by backtest) to produce each team's
   current rating — not hand-guessed priors.
2. **Goal model.** The effective Elo gap maps log-linearly to two Poisson scoring
   rates, with a **Dixon–Coles** low-score correction → win/draw/loss, expected
   goals, modal scoreline, possession.
3. **Monte Carlo.** 10k simulations per match → both-teams-score, over/under 2.5,
   clean sheets, and knockout advancement (extra time + penalties).
4. **Market ensemble.** Bookmaker odds are de-vigged and blended with the model
   (default 40% model / 60% market). Model, market, and blend are all shown.
5. **Reasoning enrichment.** A reasoning model extracts structured facts; a
   transparent function converts them to bounded Elo adjustments. The LLM does
   signal extraction, not prediction.
6. **Backtested + calibrated.** `npm run backtest` fits μ, β (Dixon–Coles) ρ, Elo
   K and home advantage on 2008–2018, selects on 2019–2022, and reports on a
   held-out 2022→now test set.

**Held-out backtest (4,258 internationals):** RPS 0.171 (uniform 0.240) ·
log-loss 0.873 · outcome accuracy 60.5% · well-calibrated across all probability
bins. Home advantage is fit from real home games and applied only to the WC hosts
(USA/Canada/Mexico).

## Setup

```
FOOTBALL_DATA_API_KEY=...   # free: football-data.org/client/register
ODDS_API_KEY=...            # free: the-odds-api.com
OPENAI_API_KEY=...          # enrichment (reasoning model)
```

```bash
npm install
npm run build-elo   # compute data-driven Elo from history (run once / periodically)
npm run backtest    # fit + print calibration metrics (optional; params already baked)
npm run odds        # pull + de-vig bookmaker odds
npm run sync        # fixtures, results/Elo, predictions (model + sim + ensemble)
npm run daily       # news + reasoning enrichment
npm run dev         # http://localhost:3000
```

### Commands

| Command | What it does | Cadence |
| --- | --- | --- |
| `npm run sync` | Fixtures, results→Elo, deterministic predictions (no LLM) | hourly |
| `npm run odds` | Fetch + de-vig bookmaker odds | every 2h |
| `npm run daily` | Refresh news + reasoning-model enrichment | daily |
| `npm run build-elo` | Recompute Elo from the full results history | as needed |
| `npm run backtest` | Refit params + print held-out calibration | as needed |

## Scheduled jobs (macOS launchd)

| Agent | Runs | Job |
| --- | --- | --- |
| `com.prometheus.sync` | hourly | `npm run sync` (deterministic, no LLM) |
| `com.prometheus.odds` | every 2h | `npm run odds` |
| `com.prometheus.daily` | 05:30 daily | `npm run daily` (news + enrichment) |

Manage: `launchctl load -w / unload ~/Library/LaunchAgents/com.prometheus.*.plist`.
Logs: `/tmp/prometheus-{sync,odds,daily}.log`.

## Notes

- Reasoning models are kept OUT of the hourly refresh; enrichment runs daily.
- Match dates bucket in the host's local timezone (`APP_TIMEZONE` to override).
- Single-user local tool: Supabase RLS is off; don't deploy publicly without auth.
