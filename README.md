# Dip-and-Run Hunter — Six-Hour Pump.fun Paper Trading Sprint

[![make.fun](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/c/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/Skyzo07/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/rank.svg)](https://make.fun/c/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/Skyzo07/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/reward.svg)](https://make.fun/c/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/)

A paper-trading bot for the [Six-Hour Pump.fun Paper Trading Sprint](https://make.fun/c/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/) competition on [make.fun](https://make.fun/). It trades 10 SOL of paper money on a 6-hour replay of pump.fun bonding-curve events (harness `pumpfun-replay/v2`). No real chain, wallet, or funds — simulation only.

## How it trades

A launch's opening is a spike, not a trend. Measured on the kit's 24h dev window (1,222 sampled launches, 35 completions at 14.7x): the coins that eventually complete first spike to ~2.5x, then dump back to ~1x of create within ~100 slots, and only then run to 14.7x. Buying the spike top loses — so this bot buys the dip instead.

**Dip tier — the edge.** After a >=2x spike, when the price has fallen back to <=1.8x of create and buyers are stepping back in (positive recent flow, >=2 distinct buyers in 20 slots), it buys 1% of real reserves (up to 1 SOL) and pyramids only into confirmed growth (price +50% and reserves x1.5 since the last buy). Exits on a wide price trail (arms at +50%, exits 40% below the peak), a creator sale, a stale tape, or a slow bleed. Completers run almost straight up from the dip, so the trail rarely triggers on them — one caught completer made +2.17 SOL on the dev window.

**Breadth tier — the guardrail.** Launches that never spiked (peak run-up < 2x) and reach 3 SOL of real reserves with >=3 buyers get a small probe (1% of reserves). Most die, so probes exit fast (10-slot stale, -15% bleed, low trailing stop). This tier exists to clear the 20-distinct-mint guardrail — the dip tier alone only finds ~10 coins per 6h — and it is kept out of the dip tier's way by a slot reservation and a cash reserve.

No fixed take-profit and no fixed stop-loss on either tier: fixed exits cut the completions that pay for everything. Buys are capped at 1% of real reserves per reply, and a tight 5% buy slippage refuses fills that jumped in the 2-slot latency.

## Measured results (grade-local, `--driver process`, kit's 24h dev window, 10 SOL)

| | net PnL | mints | fills | max drawdown |
|---|---|---|---|---|
| Full bot | **+1.041 SOL (+10.4%)** | 368 | 755 | 10.2% |
| Dip tier only | +1.884 SOL | 40 | 86 | 7.8% |
| Breadth tier only | −0.404 SOL | 417 | 857 | 13.5% |

Guardrails met (368 round trips of at least 0.01 SOL); at 2x fees still +0.208 SOL; L1 regrade reproduced byte for byte. Win rate 19.0%; 90% interval −2.24..+5.31 SOL.

The edge is concentrated in a few runners (the second half of the window made +1.76 SOL; the first half lost −0.76), so a 6-hour final window is a lottery on whether a runner shows up — the sizing is the honest response to that: small probes everywhere, real size only into proven dip recoveries.

Rejected by measurement, kept out of the final config: a spike-top "quality" entry (buy at 10 SOL reserves already doubled: −1.6 SOL on its own — it buys the top of the dump), fixed stop-losses (they cut runners that dip first), tight trailing stops, and buying without the 5% slippage cap (fills chase spikes).

## Run it

The grader runs `node main.ts` (Node 22+, erasable TypeScript only, zero dependencies, no build, no install). The bot speaks `agent-fun/replay/v2` on stdin/stdout: one JSON reply per batch, diagnostics on stderr only, fully deterministic (no clock, no randomness; the only seed is `hello.seed`).

- `main.ts` — entrypoint: runs the bot, logs final cash / net PnL to stderr.
- `strategy.ts` — the two-tier dip-and-run strategy.
- `vendor/agentfun-bot.ts` — the kit's protocol shim (byte-identical copy of the kit's `sdk/ts/makefun-bot.ts`).

## License

MIT — see [LICENSE](LICENSE).
