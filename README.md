# LiqGuard — Solana Perps Risk Terminal

> Most perp terminals help you trade faster. LiqGuard helps you **survive**.
> Paper-trade Solana perpetuals on live prices while the terminal watches your
> liquidation price, sizes your positions by risk, and tells you the most
> leverage your stop-loss can actually protect.

Built for the **Solana Perps & Prediction Markets Hackathon** (Dec 1–8, 2026).
One wedge, done properly: **perpetuals → risk dashboards + terminals**.

## The problem

Perps on Solana are fast and cheap — and beginners still blow up the same
way: too much leverage, no position sizing, no idea where liquidation sits.
Existing terminals show you the liquidation price in small print *after*
you've opened the trade. LiqGuard puts risk first:

1. **Liquidation before you trade** — the preview shows your exact
   liquidation price and how far away it is, *before* you click open.
2. **Automatic liquidation** — if the mark crosses your liquidation price,
   the terminal closes you (and returns the maintenance-margin remainder),
   exactly like a real venue would.
3. **Position sizing by risk** — say "I risk 1% of equity, my stop is here"
   and get the exact size. No mental math, no YOLO sizing.
4. **Max safe leverage** — the largest leverage whose liquidation price stays
   beyond your stop, so the stop saves you before liquidation does.
   (10% stop → 9x max. Tighter stop → more leverage survives.)
5. **Portfolio health score** — one number (0–100) from margin usage and
   distance to liquidation, with the formula shown in the UI.

## How to run

No build step, no dependencies, no wallet, no account.

```bash
# any static server works; python ships with the box
python3 -m http.server 8080
# open http://localhost:8080
```

Or serve it with any static host (GitHub Pages works as-is — no build step).
Opening `index.html` straight from disk will not work: the app is an ES
module and browsers block module imports over `file://`. Use a server.

You start with **$10,000 play USDC**. Positions, trades and equity history
persist in `localStorage`; **Reset demo** clears them.

## Live prices

- Source: CoinGecko public API (`/simple/price`, no key), polled every 30 s.
- Markets: SOL, BTC, ETH, WIF, RENDER, PYTH, BONK.
- If the feed is unreachable, the terminal switches to **clearly labelled
  simulated prices** (a random walk from the last live price) so the demo
  never dies — the badge in the header always says LIVE or SIMULATED.
- JUP is excluded on purpose: CoinGecko's `jupiter` id currently returns
  ~$0.00015, about 1000× below the real JUP price. A wrong price is worse
  than a missing market.

## The math (unit-tested, `risk.js` + `tests/math.test.mjs`)

Isolated margin, maintenance margin rate 0.5%:

| Quantity | Formula |
|---|---|
| Liquidation (long) | `entry × (1 − 1/L + mmr)` |
| Liquidation (short) | `entry × (1 + 1/L − mmr)` |
| Unrealised PnL (long) | `(mark − entry) × size` |
| Margin ratio | `(collateral + PnL) / notional` — liquidation at `mmr` |
| Position size for risk% | `equity × risk% / \|entry − stop\|` |
| Max safe leverage | largest `L` with liquidation beyond the stop |

Run the tests: `npm test` — 19 tests, all passing.

## Why Solana

Perps are Solana's home turf: sub-second settlement and negligible fees are
what make a risk-first terminal usable — liquidation checks and margin
updates can run every block instead of every minute. The same risk engine
plugs straight into on-chain perp accounts (Drift / Jupiter Perps):
liquidation price, margin ratio and health score are computed identically
from on-chain state; only the data source changes.

## Production path (not built in the hackathon week)

1. Read live positions from Drift / Jupiter Perps on-chain accounts instead
   of the paper portfolio.
2. One-click "close / reduce" that submits a real transaction (wallet
   connect, devnet first).
3. Funding-rate feed from the venue + liquidation alerts via push.
4. Multi-venue margin view (same collateral across Drift + Jupiter Perps).

## What this is not

- Not a trading venue and not financial advice. Paper trading on live
  marks; no real money ever touches it.
- Not a prediction market. The hackathon covers perps *and* prediction
  markets; LiqGuard is the perps wedge, executed end to end.

## Files

| File | What it is |
|---|---|
| `index.html` | App shell |
| `styles.css` | Dark terminal theme |
| `app.js` | Feed, paper-trading engine, calculators, charts |
| `risk.js` | Pure risk math (no DOM, no network) |
| `tests/math.test.mjs` | 19 unit tests for `risk.js` |
| `SUBMISSION.md` | Hackathon submission checklist + status |
| `package.json` | `npm test` / `npm run serve` |

## License

MIT — see `LICENSE`.
