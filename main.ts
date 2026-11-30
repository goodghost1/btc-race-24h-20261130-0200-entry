// Washout rider for cbBTC, 1-minute bars (btc-race-24h-20261130-0200).
//
// Idea: a 24-hour window is long enough for one real swing, and a full-size
// round trip costs about 26 bps in fees, slippage and impact, so the bot
// waits for a washout instead of scalping chop. It buys the whole $1,000
// when the price has swept down hard and started to bounce, then rides the
// recovery with a trailing stop. If no washout ever comes, a late momentum
// fallback takes one shot so the entry still makes its one trade.
//
// Entry (flat only):
//   - trailing 240-bar range spans at least 200 bps of its high, and the
//     close sits at least 50 bps above the trailing 240-bar low.
// Exit (while holding):
//   - 100 bps trailing stop off the highest close since entry, or
//   - 100 bps hard stop below the fill price.
// Fallback (flat, no washout trade yet, scored bar >= 1200):
//   - 60-bar return of at least 80 bps and the close above its EMA60,
//     same exits as above. Insurance for the 1-trade guardrail only.
//
// Everything is integer math on the raw bar closes (basis points), except
// the EMA, which is a float like the reference model. No clock, no
// environment, no randomness: the same bars always give the same orders.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10000n;
const LOOKBACK = 240;
const WASH_BPS = 200n;
const BOUNCE_BPS = 50n;
const TRAIL_BPS = 100n;
const HARD_BPS = 100n;
const FALLBACK_START = 1200;
const MOM_LEN = 60;
const MOM_BPS = 80n;
const EMA_LEN = 60;
const MAX_SLIPPAGE_BPS = 300;
const MIN_NOTIONAL = 1000000n; // 1 USDC, in quote units

// Scored closes, in order. Warm-up bars (if the harness sends any) are
// never recorded, so index 0 is always the first scored bar.
const closes: bigint[] = [];
// EMA60 of the scored closes, seeded on the first close.
let ema = 0;
let emaSeeded = false;
// Fill price of the open position, and the highest close since it opened.
let entry: bigint | null = null;
let peak: bigint | null = null;
// True once a washout buy has filled. The fallback only runs before that.
let washTraded = false;
// Order counter, so each client id is used once.
let orderNo = 1;

function buyAllCash(state: BarsState, tag: string) {
  if (state.cash < MIN_NOTIONAL) return [];
  return [
    {
      side: 'buy',
      symbol: SYMBOL,
      notional_quote_units: state.cash,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: `${tag}${orderNo++}`,
    },
  ];
}

function onBatch(state: BarsState, batch: Batch) {
  // Fold in the fills of the previous batch's orders first: a buy fill
  // sets the entry (its fill price) and the peak; a sell fill clears both.
  for (const fill of batch.fills) {
    if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
    if (fill.side === 'buy') {
      entry = BigInt(fill.price);
      peak = entry;
      if (fill.client_id.startsWith('wash')) washTraded = true;
    } else {
      entry = null;
      peak = null;
    }
  }

  // Warm-up batches build no history and take no orders.
  if (state.warmingUp) return [];
  const close = state.close(SYMBOL);
  if (close === null) return [];

  closes.push(close);
  const k = closes.length - 1;
  const closeNum = Number(close);
  if (!emaSeeded) {
    ema = closeNum;
    emaSeeded = true;
  } else {
    ema += (2 / (EMA_LEN + 1)) * (closeNum - ema);
  }

  const held = state.positions.get(SYMBOL)?.qty ?? 0n;
  if (held > 0n) {
    // Holding: raise the peak, then test the two exits.
    if (peak === null || close > peak) peak = close;
    if (entry === null) entry = close; // defensive; fills set it in practice
    if (
      close * BPS < peak * (BPS - TRAIL_BPS) ||
      close * BPS < entry * (BPS - HARD_BPS)
    ) {
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty: held,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }
    return [];
  }

  // Flat: trailing 240-bar range, current close included. Seed the range
  // from the window's first bar, not the series start: seeding from
  // closes[0] would drag the low down (or the high up) whenever the whole
  // window sits on one side of the first close.
  const start = Math.max(0, closes.length - LOOKBACK);
  let lo = closes[start]!;
  let hi = closes[start]!;
  for (let i = start; i < closes.length; i++) {
    const c = closes[i]!;
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  const washed = hi > 0n && (hi - lo) * BPS >= WASH_BPS * hi;
  const bounced = close * BPS >= lo * (BPS + BOUNCE_BPS);
  if (washed && bounced) {
    return buyAllCash(state, 'wash');
  }

  // Momentum fallback: only before any washout trade, late in the window.
  if (!washTraded && k >= FALLBACK_START && k >= MOM_LEN) {
    const ago = closes[k - MOM_LEN]!;
    const rising = (close - ago) * BPS >= MOM_BPS * ago;
    if (rising && closeNum > ema) {
      return buyAllCash(state, 'mom');
    }
  }
  return [];
}

await runBars({ onBatch });
