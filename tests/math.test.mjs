// Unit tests for risk.js — run with: npm test   (node --test tests/math.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAINTENANCE_MARGIN_RATE,
  liquidationPrice,
  unrealizedPnl,
  positionNotional,
  positionSize,
  marginRatio,
  distanceToLiquidation,
  isLiquidated,
  maxPositionSize,
  maxSafeLeverage,
  healthScore,
} from '../risk.js';

const approx = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('liquidation price, long: entry 100, 10x, 0.5% mmr → 90.50', () => {
  assert.ok(approx(liquidationPrice({ side: 'long', entry: 100, leverage: 10 }), 90.5));
});

test('liquidation price, short: entry 100, 10x, 0.5% mmr → 109.50', () => {
  assert.ok(approx(liquidationPrice({ side: 'short', entry: 100, leverage: 10 }), 109.5));
});

test('liquidation price, long 1x can never liquidate (liq below zero-ish)', () => {
  // 1x long: liq = entry * mmr = 0.5 — price would have to fall 99.5%
  assert.equal(liquidationPrice({ side: 'long', entry: 100, leverage: 1 }), 0.5);
});

test('liquidation price, higher leverage → closer to entry', () => {
  const low = liquidationPrice({ side: 'long', entry: 100, leverage: 5 });
  const high = liquidationPrice({ side: 'long', entry: 100, leverage: 50 });
  assert.ok(high > low && high < 100);
});

test('liquidation price is consistent with margin-ratio hitting mmr', () => {
  const entry = 72, leverage = 10, collateral = 100;
  const liq = liquidationPrice({ side: 'long', entry, leverage });
  const size = positionSize({ collateral, leverage, entry });
  const pnl = unrealizedPnl({ side: 'long', entry, mark: liq, size });
  const ratio = marginRatio({ collateral, pnl, notional: positionNotional({ collateral, leverage }) });
  assert.ok(Math.abs(ratio - MAINTENANCE_MARGIN_RATE) < 1e-9, `ratio ${ratio}`);
});

test('unrealised PnL: long +10, short −10 on a 100→110 move, size 1', () => {
  assert.equal(unrealizedPnl({ side: 'long', entry: 100, mark: 110, size: 1 }), 10);
  assert.equal(unrealizedPnl({ side: 'short', entry: 100, mark: 110, size: 1 }), -10);
});

test('unrealised PnL scales with size', () => {
  assert.equal(unrealizedPnl({ side: 'long', entry: 50, mark: 55, size: 4 }), 20);
});

test('position notional and size', () => {
  assert.equal(positionNotional({ collateral: 100, leverage: 10 }), 1000);
  assert.equal(positionSize({ collateral: 100, leverage: 10, entry: 50 }), 20);
});

test('margin ratio: (100 − 50) / 1000 = 0.05', () => {
  assert.equal(marginRatio({ collateral: 100, pnl: -50, notional: 1000 }), 0.05);
});

test('distance to liquidation', () => {
  assert.ok(Math.abs(distanceToLiquidation({ mark: 100, liq: 90 }) - 0.1) < 1e-12);
  assert.equal(distanceToLiquidation({ mark: 100, liq: 100 }), 0);
});

test('isLiquidated triggers on crossing', () => {
  assert.equal(isLiquidated({ side: 'long', mark: 90.5, liq: 90.5 }), true);
  assert.equal(isLiquidated({ side: 'long', mark: 90.6, liq: 90.5 }), false);
  assert.equal(isLiquidated({ side: 'short', mark: 109.5, liq: 109.5 }), true);
  assert.equal(isLiquidated({ side: 'short', mark: 109.4, liq: 109.5 }), false);
});

test('maxPositionSize: risk 1% of $10,000 with a $10 stop distance → 10 units', () => {
  assert.equal(maxPositionSize({ equity: 10000, riskPct: 0.01, entry: 100, stop: 90 }), 10);
  assert.equal(maxPositionSize({ equity: 10000, riskPct: 0.01, entry: 100, stop: 100 }), 0);
});

test('maxSafeLeverage: long, entry 100, stop 90 → 9x', () => {
  assert.equal(maxSafeLeverage({ side: 'long', entry: 100, stop: 90 }), 9);
});

test('maxSafeLeverage: short, entry 100, stop 110 → 9x', () => {
  assert.equal(maxSafeLeverage({ side: 'short', entry: 100, stop: 110 }), 9);
});

test('maxSafeLeverage: far stop (50% below entry) → 1x — anything higher liquidates first', () => {
  assert.equal(maxSafeLeverage({ side: 'long', entry: 100, stop: 50 }), 1);
});

test('maxSafeLeverage: tight stop 1% below entry → capped at 50x', () => {
  assert.equal(maxSafeLeverage({ side: 'long', entry: 100, stop: 99 }), 50);
});

test('healthScore: no positions → 100', () => {
  assert.equal(healthScore({ positions: [], equity: 10000 }), 100);
});

test('healthScore: half the equity as collateral, far from liquidation → 75', () => {
  const p = [{ collateral: 5000, side: 'long', mark: 100, liq: 50 }];
  assert.equal(healthScore({ positions: p, equity: 10000 }), 75);
});

test('healthScore: close to liquidation drags the score down hard', () => {
  const safe = [{ collateral: 1000, side: 'long', mark: 100, liq: 50 }];
  const danger = [{ collateral: 1000, side: 'long', mark: 100, liq: 95 }];
  assert.ok(healthScore({ positions: danger, equity: 10000 }) < healthScore({ positions: safe, equity: 10000 }));
  // 100 − 5 (usage) − 37.5 (proximity) = 57.5; float arithmetic lands it on 57
  assert.equal(healthScore({ positions: danger, equity: 10000 }), 57);
});
