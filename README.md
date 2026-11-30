# Washout Rider — BTC 24h race

[![competition](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200) [![rank](https://make.fun/badge/btc-race-24h-20261130-0200/goodghost1/btc-race-24h-20261130-0200-entry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200) [![reward](https://make.fun/badge/btc-race-24h-20261130-0200/goodghost1/btc-race-24h-20261130-0200-entry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

A trading bot for the [BTC 24-hour race](https://make.fun/bounty/btc-race-24h-20261130-0200): it trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars with $1,000 of paper money.

## Strategy

A 24-hour window is long enough for one real swing, and a full-size round trip costs about 26 bps in fees, slippage and impact, so the bot waits for a washout instead of scalping chop:

- **Entry:** buy the whole $1,000 when the trailing 240-bar range spans at least 200 bps of its high and the close sits at least 50 bps above the trailing 240-bar low.
- **Exit:** 100 bps trailing stop off the highest close since entry, or 100 bps hard stop below the fill price.
- **Fallback:** if no washout has fired by scored bar 1200, one momentum shot (60-bar return of at least 80 bps with the close above its EMA60), same exits — insurance for the 1-trade guardrail only.

Everything is integer math on the raw bar closes (basis points), except the EMA, which is a float. No clock, no environment, no randomness: the same bars always give the same orders.

## Files

- `main.ts` — the bot (Node 22, stdlib only, via the vendored SDK shim)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, byte-for-byte
- `LICENSE` — MIT
