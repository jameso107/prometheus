# 🔥 Prometheus — World Cup prediction tool

A personal webapp that pulls together statistics and news on World Cup teams and
runs a reasoning pipeline to predict each match: winner, scoreline, possession,
confidence, and a written analysis. Browse by calendar → day → match. As matches
finish, results feed back in to re-rate every team (Elo) and score the model.

## Stack

- **Next.js 16** (App Router, TypeScript, Tailwind v4) — runs locally
- **Supabase** (Postgres) — cloud project `prometheus-worldcup`
- **football-data.org** — fixtures, scores, squads, results (free tier covers the World Cup)
- **Google News RSS** — per-team news (free, no key)
- **Elo + Poisson model** — win/draw/loss %, expected goals, modal scoreline, possession
- **Claude (optional)** — narrative match analysis + small news/form-driven adjustments

## Setup

1. **football-data.org token (required, free).** Register at
   <https://www.football-data.org/client/register>, then add it to `.env.local`:

   ```
   FOOTBALL_DATA_API_KEY=your_token_here
   ```

2. **Anthropic key (optional).** For written analysis + news-aware nudges:

   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```

   Without it, the statistical model still produces every number.

3. **Install & ingest:**

   ```bash
   npm install
   npm run sync        # ingest fixtures, results, news, then predict
   npm run dev         # http://localhost:3000
   ```

## How it works

`lib/sync.ts` orchestrates a full run:

1. **Fixtures/teams** ← football-data.org (`syncFixtures`)
2. **Results → Elo + accuracy** — finished matches update each team's Elo in
   chronological order and score any prediction made beforehand (`processResults`)
3. **News** ← Google News RSS per team (`syncNews`)
4. **Predictions** — Elo+Poisson baseline, optionally adjusted by Claude using
   recent form + news, written for every upcoming match (`generatePredictions`)

Re-run `npm run sync` (or hit the **Sync** button in the header) any time —
predictions refresh against the latest Elo and news, and finished matches get
scored on the **Model** page.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app |
| `npm run sync` | Full ingest + predict (with news + Claude if keys present) |
| `npm run sync:fast` | Fixtures + results + predict only (skip news/Claude) |

## Model notes

- Elo seeded from world-football-Elo-style priors (`lib/elo-seed.ts`), then learned from results.
- Poisson goal model maps the Elo gap to two scoring rates; the score grid yields
  outcome probabilities, the modal scoreline, expected goals, and a possession estimate.
- Confidence = how far the strongest outcome sits above a random 1-in-3.
- Accuracy tracked as outcome hit-rate, exact-score rate, Brier score, and goal error.

This is a single-user local tool: Supabase RLS is off and the publishable key has
full access. Don't deploy it publicly as-is without adding auth.
