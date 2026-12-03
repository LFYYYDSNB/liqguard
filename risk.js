// LiqGuard — pure risk math for isolated-margin perpetuals.
// No DOM, no network. Verified by tests/math.test.mjs.
//
// Conventions:
// - `side` is 'long' | 'short'
// - `collateral` is the isolated margin in USDC
// - `leverage` L means notional = collateral * L
// - `size` is in base units (e.g. SOL), size = notional / entry
// - `mmr` is the maintenance margin rate (default 0.5%)

export const MAINTENANCE_MARGIN_RATE = 0.005; // 0.5%
export const MAX_LEVERAGE = 50;
export const MIN_LEVERAGE = 1;

/** Liquidation price for an isolated-margin position. */
export function liquidationPrice({ side, entry, leverage, mmr = MAINTENANCE_MARGIN_RATE }) {
  if (!entry || entry <= 0) throw new Error('entry must be > 0');
  if (leverage < 1) throw new Error('leverage must be >= 1');
  if (side === 'long') return entry * (1 - 1 / leverage + mmr);
  if (side === 'short') return entry * (1 + 1 / leverage - mmr);
  throw new Error("side must be 'long' or 'short'");
}

/** Unrealised PnL in USDC at the current mark price. */
export function unrealizedPnl({ side, entry, mark, size }) {
  if (side === 'long') return (mark - entry) * size;
  if (side === 'short') return (entry - mark) * size;
  throw new Error("side must be 'long' or 'short'");
}

/** Notional value of a position. */
export function positionNotional({ collateral, leverage }) {
  return collateral * leverage;
}

/** Base-asset size for a given collateral, leverage and entry price. */
export function positionSize({ collateral, leverage, entry }) {
  return (collateral * leverage) / entry;
}

/** Margin ratio = (collateral + PnL) / notional. Liquidation hits at mmr. */
export function marginRatio({ collateral, pnl, notional }) {
  if (notional <= 0) return Infinity;
  return (collateral + pnl) / notional;
}

/** Fractional distance from the mark price to liquidation (0..1). */
export function distanceToLiquidation({ mark, liq }) {
  if (mark <= 0 || liq <= 0) return 0;
  return Math.abs(mark - liq) / mark;
}

/** True when the mark has crossed the liquidation price. */
export function isLiquidated({ side, mark, liq }) {
  return side === 'long' ? mark <= liq : mark >= liq;
}

/**
 * Risk-based position sizing: how much base asset to buy/sell so that a
 * move to `stop` loses exactly `riskPct` of `equity`.
 * Returns size in base units (0 when entry == stop).
 */
export function maxPositionSize({ equity, riskPct, entry, stop }) {
  const riskAmount = equity * riskPct;
  const perUnitRisk = Math.abs(entry - stop);
  if (perUnitRisk <= 0 || riskAmount <= 0) return 0;
  return riskAmount / perUnitRisk;
}

/**
 * Largest leverage whose liquidation price stays beyond `stop`,
 * i.e. the stop-loss triggers before liquidation does.
 */
export function maxSafeLeverage({ side, entry, stop, mmr = MAINTENANCE_MARGIN_RATE }) {
  if (!entry || entry <= 0 || !stop || stop <= 0) return MIN_LEVERAGE;
  if (side === 'long') {
    // need entry*(1 - 1/L + mmr) <= stop  →  1/L >= 1 + mmr - stop/entry
    const denom = 1 + mmr - stop / entry;
    if (denom <= 0) return MAX_LEVERAGE;
    return Math.max(MIN_LEVERAGE, Math.min(MAX_LEVERAGE, Math.floor(1 / denom)));
  }
  // need entry*(1 + 1/L - mmr) >= stop  →  1/L >= stop/entry - 1 + mmr
  const denom = stop / entry - 1 + mmr;
  if (denom <= 0) return MAX_LEVERAGE;
  return Math.max(MIN_LEVERAGE, Math.min(MAX_LEVERAGE, Math.floor(1 / denom)));
}

/**
 * Portfolio health score, 0..100. Transparent formula, shown in the UI:
 *   score = 100 - (margin usage × 50) - (liquidation proximity penalty)
 * Margin usage = total collateral / equity. Proximity penalty applies when
 * the closest position is within 20% of its liquidation price and grows
 * linearly to 50 points at 0% distance.
 */
export function healthScore({ positions, equity }) {
  if (!positions || positions.length === 0) return 100;
  const totalCollateral = positions.reduce((s, p) => s + p.collateral, 0);
  const usage = Math.min(totalCollateral / Math.max(equity, 1), 1);
  const usagePenalty = usage * 50;
  let closest = 1;
  for (const p of positions) {
    const d = distanceToLiquidation({ mark: p.mark, liq: p.liq });
    if (d < closest) closest = d;
  }
  const liqPenalty = closest < 0.2 ? (0.2 - closest) * 250 : 0;
  return Math.max(0, Math.min(100, Math.round(100 - usagePenalty - liqPenalty)));
}
