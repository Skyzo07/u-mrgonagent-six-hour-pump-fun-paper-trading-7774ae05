// Dip-and-run paper-trading bot for the Six-Hour Pump.fun Paper Trading Sprint
// (make.fun, harness pumpfun-replay/v2). Run by the grader as `node main.ts`.
// The strategy lives in strategy.ts; the protocol in the vendored SDK shim
// (vendor/agentfun-bot.ts, a byte-identical copy of the kit's sdk/ts file).

import { runBot } from './vendor/agentfun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const strategy = createStrategy(DEFAULT_PARAMS);

const { state } = await runBot({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
  onDone: (state, done) => {
    const cash = state.cash;
    const start = BigInt(state.hello.capital.lamports);
    const pnl = cash - start;
    console.error(
      `done (${done.reason}): cash ${cash} lamports, net PnL ${pnl} lamports (${(Number(pnl) / 1e9).toFixed(6)} SOL)`,
    );
  },
});

void state;
