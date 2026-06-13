# Prometheus Model Methodology

This document explains how all predictions and statistics are calculated in Prometheus.

## Core Model

### Input: Effective Elo Rating

Each team has a base Elo rating (seeded from ~49k historical international matches). Before prediction, we adjust for:

1. **Host home advantage** (if applicable): +100 Elo for teams playing in their home country (USA, Canada, Mexico only)
2. **Reasoning enrichment** (if available): ±0 to ±70 Elo based on extracted facts (injuries, rest, travel, altitude acclimatization)

```
Effective Elo (Home) = Base Elo + Host HFA + Enrichment Adjustment
Effective Elo (Away) = Base Elo + Enrichment Adjustment
```

### Step 1: Goal Scoring Rates (λ)

We convert the Elo gap to two Poisson scoring rates using a log-linear model:

```
Supremacy = β × (Elo_Home - Elo_Away) / 400

λ_Home = exp(μ + Supremacy/2)
λ_Away = exp(μ - Supremacy/2)
```

**Fitted parameters** (from backtest):
- **μ = 0.3**: baseline goal rate (exp(0.3) ≈ 1.35 goals/team)
- **β = 1.5**: Elo-to-goals sensitivity
- Clamped to [0.05, 6] goals/match

### Step 2: Dixon-Coles Joint Distribution

We build a normalized grid of scoreline probabilities (0–6 goals each) from the Poisson marginals, with a low-score correction (Dixon-Coles):

```
P(i, j) ∝ Poisson(i|λ_H) × Poisson(j|λ_A) × τ(i, j)
```

Where the correction term `τ` is:

```
τ(0,0) = 1 - λ_H × λ_A × ρ
τ(0,1) = 1 + λ_H × ρ
τ(1,0) = 1 + λ_A × ρ
τ(1,1) = 1 - ρ
τ(i,j) = 1 otherwise
```

**Fitted parameter**:
- **ρ = -0.04**: downweights low-score outcomes (0–0, 0–1, 1–0, 1–1)

The grid is normalized to sum to 1.

### Step 3: Match Prediction (Analytic)

From the Dixon-Coles grid, we derive:

- **Home win**: Σ P(i,j) for i > j
- **Draw**: Σ P(i,j) for i = j
- **Away win**: Σ P(i,j) for i < j
- **Expected goals**: E[Home] = λ_H, E[Away] = λ_A (weighted from Poisson)
- **Modal scoreline**: Highest-probability cell
- **Top 6 scorelines**: Most likely outcomes
- **Possession**: `50 + (Elo_Home - Elo_Away) × 0.045`, clamped to [28%, 72%]
- **Confidence**: `(max_prob - 1/3) / (2/3)`, clamped to [0, 1]

### Step 4: Market Ensemble

If bookmaker odds are available:

1. **De-vigging**: For each bookmaker, convert decimal odds to implied probabilities, then normalize proportionally across 3+ books to remove the vig
2. **Blending**: Weighted average of model and market
   ```
   Final Prob = 0.4 × Model + 0.6 × Market
   ```
3. **Three columns shown**: model probs, market probs, final blended probs

### Step 5: Monte Carlo Simulation (10,000 runs)

For each simulated match:

1. Sample a scoreline from the Dixon-Coles grid (cumulative distribution sampling)
2. Derive auxiliary markets:
   - **Both-teams-to-score (BTTS)**: P(home_goals > 0 AND away_goals > 0)
   - **Over 2.5 / Under 2.5**: P(total > 2.5) and P(total ≤ 2.5)
   - **Home clean sheet**: P(away_goals = 0)
   - **Away clean sheet**: P(home_goals = 0)

3. **For knockout stages only**:
   - If the simulated scoreline is a draw, simulate extra time (~33% of a match):
     ```
     ET goals = Poisson(λ × 1/3)
     ```
   - If still tied after ET, determine penalties based on Elo gap:
     ```
     P(Home penalty win) = 0.5 + clamp((Elo_H - Elo_A) / 4000, -0.1, 0.1)
     ```

**Results**: Reported as frequencies from 10k simulations.

## Scoring Rules

These metrics evaluate prediction accuracy *after* matches finish.

### Ranked Probability Score (RPS)

Measures how well your probability forecast matches the ordered outcomes [Home, Draw, Away].

```
RPS = (1/2) × Σ(CumProb_Pred[k] - CumProb_Actual[k])²

where:
  CumProb_Pred = [P_home, P_home + P_draw, 1]
  CumProb_Actual = [outcome_prob_1, outcome_prob_2, 1]
```

- **Range**: [0, 1], lower is better
- **0**: Perfect forecast
- **0.667**: Completely wrong (predicted opposite with certainty)
- **0.333**: Naive uniform forecast

**Interpretation**: Penalizes near-misses less than log-loss; good for ranking predictions.

### Log-Loss

Measures how much probability you assigned to the actual outcome.

```
Log-Loss = -log(P_actual)
```

- **Range**: [0, ∞], lower is better
- **0**: Perfect (100% confidence on the right outcome)
- **1.099**: Uniform forecast (1/3 probability to each)
- **6.91**: Predicted outcome at 0.1% probability

**Interpretation**: Harsh penalty for confident mistakes; good for calibration.

### Brier Score

Mean squared error of probabilities (treats each outcome independently).

```
Brier = (P_home - home_actual)² + (P_draw - draw_actual)² + (P_away - away_actual)²
```

- **Range**: [0, 2], lower is better
- **0**: Perfect
- **0.667**: Uniform forecast
- **1**: Completely confident and wrong

**Interpretation**: Symmetric; emphasizes confidence over ranking.

## Calibration Metrics

### Reliability Curve

Pools all predictions across the three outcome classes (3 × N observations):

1. Bin predictions by probability: [0–0.1), [0.1–0.2), ..., [0.9–1.0]
2. For each bin, compute:
   - **Predicted probability**: Average forecast in that bin
   - **Actual frequency**: How often the outcome actually happened
3. Plot: Perfect calibration is the diagonal (predicted = actual)

**Interpretation**: 
- On the diagonal = well-calibrated
- Above = overconfident (you said 60%, it happened 50%)
- Below = underconfident (you said 60%, it happened 70%)

### Total Variation Distance (TVD)

Measures disagreement between model and market across all three outcomes:

```
TVD = (1/2) × |P_model_home - P_market_home| 
            + |P_model_draw - P_market_draw| 
            + |P_model_away - P_market_away|
```

- **Range**: [0, 1]
- **0**: Identical probabilities
- **1**: Complete disagreement (e.g., model says 100% home, market says 100% away)
- **~0.05–0.15**: Typical disagreement on close matches

**Interpretation**: High TVD = potential edge or data issue worth investigating.

## Elo Ratings

### Building Current Ratings

We train the Elo model on ~49k international matches (1930–2025), excluding in-progress 2026 WC matches:

1. Chronologically step through each match
2. Before the match, compute expected score:
   ```
   E_Home = 1 / (1 + 10^(-(Elo_Home - Elo_Away + HFA) / 400))
   ```
3. After the match, update ratings:
   ```
   Actual_Score = 1 if home won, 0.5 if draw, 0 if away won
   
   Goal_Diff_Multiplier:
     if |goals| ≤ 1: 1.0
     if |goals| = 2: 1.5
     if |goals| ≥ 3: (11 + |goals|) / 8
   
   Delta = K × Multiplier × (Actual_Score - Expected_Score)
   Elo_Home_new = Elo_Home + Delta
   Elo_Away_new = Elo_Away - Delta
   ```

**Fitted parameters**:
- **K = 25**: Learning rate (higher = faster adaptation)
- **HFA = 100 Elo**: Home advantage for *typical* matches (applied only to WC hosts)

### New Team Seeding

Teams appearing for the first time in a tournament are seeded at **1500 Elo** (slightly below average).

## Enrichment Adjustments

A reasoning model (gpt-5-mini) extracts structured facts daily:

- **Injuries**: Player name, estimated importance (1–5)
- **Rest days**: Days since last match
- **Long travel**: Inter-continental movement
- **Venue acclimatization**: Altitude, temperature, humidity

These facts are converted to a bounded Elo adjustment:

```
Adjustment = clamp(fact_impact_sum, -70, +70)
```

**Clamped to ±70 Elo** to avoid over-trusting noisy signal. Deterministic: no randomness, all facts are explicit in the database.

## Backtesting & Validation

### Train / Val / Test Split

- **Train (2008–2018)**: 4,126 matches — fit μ, β, ρ
- **Validation (2019–2022)**: 1,147 matches — select K (Elo learning rate) and HFA
- **Test (2022→now)**: 4,258 matches — final performance report

**No leakage**: Each match is evaluated with parameters selected *before* it occurred.

### Coordinate Descent Optimization

1. **Fit μ, β** on training set to minimize RPS (goal model parameters)
2. **Fit ρ** on training set to minimize scoreline log-loss (Dixon-Coles correction)
3. **Grid search K, HFA** on validation set to maximize RPS
4. **Report on test set**: RPS, log-loss, outcome accuracy, calibration

### Held-Out Test Results

On 4,258 international matches (2022→now):

- **RPS: 0.171** (vs 0.240 uniform) = **28% better than random**
- **Log-loss: 0.873** (vs 1.099 uniform)
- **Outcome accuracy: 60.5%** (correct W/D/L prediction)
- **Calibration: Tight** — reliability curve is close to the diagonal

## Live Accuracy Tracking

After each World Cup match:

1. Retrieve the stored prediction (W/D/L probs)
2. Compute RPS, log-loss, Brier, outcome accuracy, exact score accuracy
3. Store in `prediction_accuracy` table
4. Update reliability curve and live metrics

---

**See**: `lib/model.ts` (goal model), `lib/intl-data.ts` (Elo training), `scripts/backtest.ts` (parameter fitting), `lib/queries.ts` (calibration), `lib/enrich.ts` (enrichment).
