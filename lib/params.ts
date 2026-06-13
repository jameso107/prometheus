/**
 * Model parameters. The Elo (eloK, eloHFA) values drive the historical rating
 * computation; the goal model (mu, beta, rho) maps an Elo gap to scoring rates
 * with a Dixon-Coles low-score correction.
 *
 * These defaults are sensible priors; `npm run backtest` fits them on
 * historical internationals and prints the optimum, which is then baked here.
 *
 * Last fit (held-out test = 2022-06 → 2026, 4,258 internationals):
 *   RPS 0.171 (uniform 0.240) · log-loss 0.873 (uniform 1.099)
 *   · outcome acc 60.5% · well-calibrated across all probability bins.
 */
export interface ModelParams {
  mu: number; // base log scoring rate: exp(mu) = goals per team at parity
  beta: number; // Elo gap (per 400) -> goal supremacy slope
  rho: number; // Dixon-Coles correlation (negative boosts draws)
  eloK: number; // Elo update step
  eloHFA: number; // home-field advantage (Elo pts) for REAL home games
  hostHFA: number; // home advantage applied only to WC host nations
  maxGoals: number; // score-grid truncation
}

export const PARAMS: ModelParams = {
  mu: 0.3, // exp(0.30) ~ 1.35 goals at parity
  beta: 1.5, // fitted: Elo gap -> supremacy slope
  rho: -0.04, // fitted Dixon-Coles (mild draw boost)
  eloK: 25, // fitted Elo step
  eloHFA: 100, // fitted real-home advantage (Elo pts)
  hostHFA: 100, // hosts get the full home advantage at the WC
  maxGoals: 10,
};

/** WC 2026 host nations — the only sides that get a home advantage. */
export const HOSTS = new Set(["United States", "Canada", "Mexico"]);

/** Default blend weight on the statistical model vs the de-vigged market. */
export const MODEL_WEIGHT = 0.4; // 0.4 model / 0.6 market when odds exist
