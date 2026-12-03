// LiqGuard — Solana perps risk terminal (paper trading on live prices).
// No wallet, no real money. Prices: CoinGecko public API, no key.
// If the live feed is unreachable the terminal falls back to clearly
// labelled simulated prices (random walk from the last live price).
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
} from './risk.js';

// JUP is deliberately excluded: CoinGecko's `jupiter` id currently returns
// $0.00015, ~1000x below the real JUP price. Rather than show a wrong
// price, the market stays out until the feed is verified.
const MARKETS = [
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' },
  { id: 'render-token', symbol: 'RENDER', name: 'Render' },
  { id: 'pyth-network', symbol: 'PYTH', name: 'Pyth Network' },
  { id: 'bonk', symbol: 'BONK', name: 'Bonk' },
];
const CG_URL =
  'https://api.coingecko.com/api/v3/simple/price?ids=' +
  MARKETS.map((m) => m.id).join(',') +
  '&vs_currencies=usd&include_24hr_change=true';
const START_BALANCE = 10000;
const STORE_KEY = 'liqguard-v1';
const POLL_MS = 30000; // live price poll interval
const TICK_MS = 5000; // UI / simulation tick

// ---------- state ----------
let state = loadState();
let prices = {}; // symbol -> { price, chg24 }
let history = {}; // symbol -> [last 120 prices]
let feed = 'live'; // 'live' | 'simulated'
let lastLiveAt = 0;
let selected = state.selected || 'SOL';
let side = 'long';

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (typeof s.balance === 'number' && Array.isArray(s.positions)) return s;
    }
  } catch (_) { /* corrupted storage → fresh start */ }
  return { balance: START_BALANCE, positions: [], trades: [], equityHistory: [], selected: 'SOL' };
}
function saveState() {
  state.selected = selected;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* private mode */ }
}

// ---------- formatting ----------
function fmtPrice(v) {
  if (v == null || !isFinite(v)) return '—';
  const dp = v >= 1000 ? 0 : v >= 100 ? 2 : v >= 1 ? 2 : v >= 0.1 ? 4 : v >= 0.001 ? 6 : 8;
  return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
function fmtUsd(v, dp = 2) {
  if (v == null || !isFinite(v)) return '—';
  const sign = v < 0 ? '−' : '';
  return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
function fmtSignedUsd(v, dp = 2) {
  if (v == null || !isFinite(v)) return '—';
  return (v >= 0 ? '+' : '−') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
function fmtPct(v) {
  if (v == null || !isFinite(v)) return '—';
  return (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%';
}
const $ = (id) => document.getElementById(id);

// ---------- derived ----------
function equity() {
  return state.balance + state.positions.reduce((s, p) => s + p.collateral + pnlOf(p), 0);
}
function pnlOf(p) {
  const mark = prices[p.symbol] ? prices[p.symbol].price : p.mark;
  return unrealizedPnl({ side: p.side, entry: p.entry, mark, size: p.size });
}
function markOf(symbol) {
  return prices[symbol] ? prices[symbol].price : null;
}

// ---------- price feed ----------
async function fetchLivePrices() {
  try {
    const res = await fetch(CG_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    let got = 0;
    for (const m of MARKETS) {
      const d = data[m.id];
      if (d && typeof d.usd === 'number' && d.usd > 0) {
        prices[m.symbol] = { price: d.usd, chg24: d.usd_24h_change / 100 };
        got++;
      }
    }
    if (!got) throw new Error('no prices in response');
    if (feed !== 'live') {
      feed = 'live';
      log('Live price feed restored (CoinGecko).');
    }
    lastLiveAt = Date.now();
  } catch (err) {
    if (feed !== 'simulated') {
      feed = 'simulated';
      log('Live feed unreachable — switched to SIMULATED prices (random walk from last live price).');
    }
  }
}

function simulateStep() {
  for (const m of MARKETS) {
    const cur = prices[m.symbol];
    if (!cur) continue;
    const drift = (Math.random() - 0.5) * 0.004; // ±0.2% per 5s tick
    cur.price = cur.price * (1 + drift);
  }
}

// ---------- trading ----------
function openPosition() {
  const err = $('tradeError');
  err.hidden = true;
  const mark = markOf(selected);
  if (mark == null) { err.textContent = 'Waiting for a price — try again in a few seconds.'; err.hidden = false; return; }
  const leverage = parseInt($('leverage').value, 10);
  const collateral = parseFloat($('collateral').value);
  if (!collateral || collateral <= 0) { err.textContent = 'Collateral must be more than $0.'; err.hidden = false; return; }
  if (collateral > state.balance) { err.textContent = `Not enough available balance ($${state.balance.toFixed(2)}).`; err.hidden = false; return; }
  const size = positionSize({ collateral, leverage, entry: mark });
  const liq = liquidationPrice({ side, entry: mark, leverage });
  const pos = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    symbol: selected, side, entry: mark, mark, leverage, collateral, size, liq,
    openedAt: new Date().toISOString(),
  };
  state.positions.push(pos);
  state.balance -= collateral;
  log(`Opened <b>${side.toUpperCase()} ${size.toFixed(4)} ${selected}</b> @ ${fmtPrice(mark)} · ${leverage}x · collateral ${fmtUsd(collateral)} · liq ${fmtPrice(liq)}`);
  saveState();
  renderAll();
}

function closePosition(id, reason) {
  const i = state.positions.findIndex((p) => p.id === id);
  if (i < 0) return;
  const p = state.positions[i];
  const pnl = pnlOf(p);
  state.balance += p.collateral + pnl;
  state.positions.splice(i, 1);
  state.trades.unshift({ ...p, closedAt: new Date().toISOString(), pnl, reason });
  log(`Closed <b>${p.side.toUpperCase()} ${p.size.toFixed(4)} ${p.symbol}</b> · PnL <b>${fmtSignedUsd(pnl)}</b> (${reason})`);
  saveState();
  renderAll();
}

function checkLiquidations() {
  for (const p of [...state.positions]) {
    const mark = markOf(p.symbol);
    if (mark == null) continue;
    p.mark = mark;
    if (isLiquidated({ side: p.side, mark, liq: p.liq })) {
      // At liquidation only the maintenance-margin remainder comes back.
      const remainder = MAINTENANCE_MARGIN_RATE * positionNotional({ collateral: p.collateral, leverage: p.leverage });
      state.balance += remainder;
      state.positions = state.positions.filter((x) => x.id !== p.id);
      state.trades.unshift({ ...p, closedAt: new Date().toISOString(), pnl: -p.collateral + remainder, reason: 'LIQUIDATED' });
      log(`<b>LIQUIDATED</b> ${p.side.toUpperCase()} ${p.size.toFixed(4)} ${p.symbol} @ ${fmtPrice(mark)} — collateral lost, ${fmtUsd(remainder)} maintenance remainder returned.`, 'liq');
    }
  }
}

// ---------- rendering ----------
function renderAll() {
  renderHeader();
  renderMarkets();
  renderPicker();
  renderPreview();
  renderPositions();
  renderCalculators();
  renderCharts();
}

function renderHeader() {
  const badge = $('feedBadge');
  badge.textContent = feed === 'live' ? '● LIVE' : '● SIMULATED';
  badge.className = 'badge ' + (feed === 'live' ? 'live' : 'sim');
  $('solPrice').textContent = markOf('SOL') != null ? '$' + fmtPrice(markOf('SOL')) : '—';
  const eq = equity();
  $('equity').textContent = fmtUsd(eq);
  const positions = state.positions.map((p) => ({ ...p, mark: markOf(p.symbol) ?? p.mark }));
  const score = healthScore({ positions, equity: eq });
  const h = $('health');
  h.textContent = score;
  h.className = 'value ' + (score >= 70 ? 'health-good' : score >= 40 ? 'health-warn' : 'health-bad');
  $('availBal').textContent = fmtUsd(state.balance);
}

function renderMarkets() {
  const tbody = document.querySelector('#marketTable tbody');
  tbody.innerHTML = MARKETS.map((m) => {
    const d = prices[m.symbol];
    const pos = state.positions.filter((p) => p.symbol === m.symbol);
    const posTxt = pos.length
      ? pos.map((p) => `${p.side === 'long' ? 'LONG' : 'SHORT'} ${p.size.toFixed(3)}`).join(' · ')
      : '—';
    const chg = d && d.chg24 != null
      ? `<span class="${d.chg24 >= 0 ? 'up' : 'down'}">${fmtPct(d.chg24)}</span>` : '—';
    return `<tr data-symbol="${m.symbol}" class="${m.symbol === selected ? 'selected' : ''}">
      <td><b>${m.symbol}</b> <span style="color:var(--muted)">${m.name}</span></td>
      <td>${d ? '$' + fmtPrice(d.price) : '—'}</td>
      <td>${chg}</td>
      <td>${posTxt}</td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('tr').forEach((tr) => {
    tr.addEventListener('click', () => { selected = tr.dataset.symbol; saveState(); renderAll(); });
  });
}

function renderPicker() {
  const el = $('marketPicker');
  el.innerHTML = MARKETS.map((m) =>
    `<button data-symbol="${m.symbol}" class="${m.symbol === selected ? 'active' : ''}">${m.symbol}</button>`).join('');
  el.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => { selected = b.dataset.symbol; saveState(); renderAll(); });
  });
  document.querySelectorAll('#sideSeg button').forEach((b) => {
    b.classList.toggle('active', b.dataset.side === side);
    b.onclick = () => { side = b.dataset.side; renderAll(); };
  });
  $('levLabel').textContent = $('leverage').value + 'x';
}

function renderPreview() {
  const mark = markOf(selected);
  const el = $('preview');
  if (mark == null) { el.innerHTML = 'Waiting for a live price…'; $('openBtn').disabled = true; return; }
  const leverage = parseInt($('leverage').value, 10);
  const collateral = parseFloat($('collateral').value) || 0;
  const notional = positionNotional({ collateral, leverage });
  const size = positionSize({ collateral, leverage, entry: mark });
  const liq = liquidationPrice({ side, entry: mark, leverage });
  const dist = distanceToLiquidation({ mark, liq });
  const ratio = marginRatio({ collateral, pnl: 0, notional });
  $('openBtn').disabled = collateral <= 0 || collateral > state.balance;
  el.innerHTML =
    `Entry (mark) <b>$${fmtPrice(mark)}</b> · Notional <b>${fmtUsd(notional)}</b> · Size <b>${size.toFixed(4)} ${selected}</b><br>` +
    `Liquidation <b>$${fmtPrice(liq)}</b> <span class="${dist < 0.1 ? 'warn' : ''}">(${(dist * 100).toFixed(1)}% away)</span> · ` +
    `Margin ratio at entry <b>${(ratio * 100).toFixed(2)}%</b><br>` +
    `Max loss if liquidated: <b>${fmtUsd(collateral * (1 - MAINTENANCE_MARGIN_RATE))}</b> of your ${fmtUsd(collateral)} collateral.`;
}

function renderPositions() {
  const tbody = document.querySelector('#posTable tbody');
  const rows = state.positions.map((p) => {
    const mark = markOf(p.symbol) ?? p.mark;
    const pnl = pnlOf(p);
    const roe = (pnl / p.collateral) * 100;
    const dist = distanceToLiquidation({ mark, liq: p.liq });
    const pct = Math.min(dist * 5, 1) * 100; // bar scale: 20% distance = full
    const cls = dist < 0.05 ? 'danger' : dist < 0.1 ? 'warn' : '';
    return `<tr>
      <td><b>${p.symbol}</b></td>
      <td class="${p.side === 'long' ? 'up' : 'down'}">${p.side.toUpperCase()} ${p.leverage}x</td>
      <td>$${fmtPrice(p.entry)}</td>
      <td>$${fmtPrice(mark)}</td>
      <td class="${pnl >= 0 ? 'up' : 'down'}">${fmtSignedUsd(pnl)} (${roe >= 0 ? '+' : ''}${roe.toFixed(1)}%)</td>
      <td>$${fmtPrice(p.liq)}</td>
      <td><span class="distbar ${cls}"><div style="width:${pct.toFixed(0)}%"></div></span> ${(dist * 100).toFixed(1)}%</td>
      <td><button class="close-btn" data-id="${p.id}">Close</button></td>
    </tr>`;
  }).join('');
  tbody.innerHTML = rows;
  $('noPos').hidden = state.positions.length > 0;
  tbody.querySelectorAll('.close-btn').forEach((b) => {
    b.addEventListener('click', () => closePosition(b.dataset.id, 'manual close'));
  });
}

function renderCalculators() {
  const eq = parseFloat($('calcEquity').value) || equity();
  const riskPct = (parseFloat($('calcRisk').value) || 1) / 100;
  const entry = parseFloat($('calcEntry').value) || markOf(selected) || 0;
  const stop = parseFloat($('calcStop').value);
  if (entry && stop && entry !== stop) {
    const size = maxPositionSize({ equity: eq, riskPct, entry, stop });
    const notional = size * entry;
    $('calcOut').innerHTML =
      `Risk amount <b>${fmtUsd(eq * riskPct)}</b> (${(riskPct * 100).toFixed(2)}% of equity)<br>` +
      `Max size <b>${size.toFixed(4)} ${selected}</b> · notional <b>${fmtUsd(notional)}</b><br>` +
      `At 10x that needs <b>${fmtUsd(notional / 10)}</b> collateral — at 5x, <b>${fmtUsd(notional / 5)}</b>.`;
  } else {
    $('calcOut').innerHTML = 'Enter an entry price and a stop price to size the trade.';
  }

  const levSide = $('levSide').value;
  const levEntry = parseFloat($('levEntry').value) || markOf(selected) || 0;
  const levStop = parseFloat($('levStop').value);
  if (levEntry && levStop && levEntry !== levStop) {
    const maxLev = maxSafeLeverage({ side: levSide, entry: levEntry, stop: levStop });
    $('levOut').innerHTML =
      `Max safe leverage: <b>${maxLev}x</b><br>` +
      `Above ${maxLev}x your liquidation price sits closer than your stop — the market liquidates you before your stop can save you.`;
  } else {
    $('levOut').innerHTML = 'Enter an entry price and a stop price.';
  }
}

function drawLineChart(canvas, values, { color = '#14f195', fill = true } = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!values || values.length < 2) {
    ctx.fillStyle = '#8b93a7'; ctx.font = '13px sans-serif';
    ctx.fillText('Collecting data — keep the tab open a few ticks…', 16, H / 2);
    return;
  }
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const px = (i) => (i / (values.length - 1)) * (W - 8) + 4;
  const py = (v) => H - 8 - ((v - min) / span) * (H - 16);
  ctx.beginPath();
  values.forEach((v, i) => (i === 0 ? ctx.moveTo(px(i), py(v)) : ctx.lineTo(px(i), py(v))));
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  if (fill) {
    ctx.lineTo(px(values.length - 1), H); ctx.lineTo(px(0), H); ctx.closePath();
    ctx.fillStyle = 'rgba(20,241,149,0.08)'; ctx.fill();
  }
  ctx.fillStyle = '#8b93a7'; ctx.font = '11px monospace';
  ctx.fillText('$' + fmtPrice(max), 6, 14);
  ctx.fillText('$' + fmtPrice(min), 6, H - 6);
}

function renderCharts() {
  $('chartSymbol').textContent = selected;
  drawLineChart($('equityChart'), state.equityHistory.map((p) => p.v), { color: '#9945ff', fill: false });
  drawLineChart($('priceChart'), history[selected] || [], { color: '#14f195' });
}

function log(html, cls = '') {
  const ul = $('activity');
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.innerHTML = `<span style="color:var(--muted)">${new Date().toLocaleTimeString()}</span> ${html}`;
  ul.prepend(li);
  while (ul.children.length > 50) ul.removeChild(ul.lastChild);
}

// ---------- main loop ----------
function tick() {
  const now = Date.now();
  if (now - lastLiveAt > POLL_MS - 2000) fetchLivePrices();
  if (feed === 'simulated') simulateStep();
  for (const m of MARKETS) {
    const d = prices[m.symbol];
    if (!d) continue;
    (history[m.symbol] = history[m.symbol] || []).push(d.price);
    if (history[m.symbol].length > 120) history[m.symbol].shift();
  }
  checkLiquidations();
  state.equityHistory.push({ t: now, v: equity() });
  if (state.equityHistory.length > 240) state.equityHistory.shift();
  saveState();
  renderAll();
}

function init() {
  // Seed calculator defaults from the selected market.
  const mark = markOf(selected);
  if (mark) {
    $('calcEntry').value = mark;
    $('levEntry').value = mark;
    $('calcStop').value = (mark * 0.95).toFixed(2);
    $('levStop').value = (mark * 0.95).toFixed(2);
  }
  $('openBtn').addEventListener('click', openPosition);
  $('leverage').addEventListener('input', renderPreview);
  $('collateral').addEventListener('input', renderPreview);
  ['calcEquity', 'calcRisk', 'calcEntry', 'calcStop'].forEach((id) => $(id).addEventListener('input', renderCalculators));
  ['levSide', 'levEntry', 'levStop'].forEach((id) => $(id).addEventListener('change', renderCalculators));
  ['levEntry', 'levStop'].forEach((id) => $(id).addEventListener('input', renderCalculators));
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('Reset the demo? All positions, trades and history are cleared and your balance returns to $10,000 play USDC.')) return;
    localStorage.removeItem(STORE_KEY);
    state = { balance: START_BALANCE, positions: [], trades: [], equityHistory: [], selected: 'SOL' };
    selected = 'SOL';
    log('Demo reset — balance back to $10,000 play USDC.');
    renderAll();
  });
  fetchLivePrices().then(() => {
    const m = markOf(selected);
    if (m) {
      $('calcEntry').value = m;
      $('levEntry').value = m;
      $('calcStop').value = (m * 0.95).toFixed(2);
      $('levStop').value = (m * 0.95).toFixed(2);
    }
    renderAll();
  });
  renderAll();
  setInterval(tick, TICK_MS);
}

init();
