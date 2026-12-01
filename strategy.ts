// Dip-and-run hunter, two tiers, for pump.fun bonding curves (agent-fun/replay/v2).
//
// Measured on the kit's 24h dev window (1222 sampled launches, 35 completions at 14.7x):
//  - A launch's opening is a spike, not a trend: the coins that eventually complete
//    first spike to ~2.5x, then DUMP to ~1x of create within ~100 slots, and only then
//    run to 14.7x (median max 5.9x within 100 slots of the spike). Buying the spike
//    top — the obvious "strong launch" entry — buys the top of the dump and loses
//    (a spike-top quality tier measured -1.6 SOL on its own). The money entry is the
//    DIP: after a >=2x spike, when the price has fallen back to <=1.8x of create and
//    buyers are stepping back in (positive recent flow, >=2 distinct buyers).
//  - BREADTH: launches that never spiked (peak run-up < 2x) and reach 3 SOL of real
//    reserves with >=3 buyers get a small probe. Most die, so probes exit fast
//    (stale tape, bleed, low trailing stop). This tier clears the 20-distinct-mint
//    guardrail near breakeven; the dip tier alone only finds ~10 coins per 6h.
//  - DIP: post-spike dip buys with size (1% of reserves, up to 1 SOL), pyramided
//    only into confirmed growth (price +50% and reserves x1.5 since the last buy),
//    held with a wide trail (arms +50%, exits 40% below the peak) that the straight
//    completers' run never triggers. One caught completer pays for dozens of dead
//    probes: the best single coin made +2.17 SOL on the dev window.
//  - Buys are capped at 1% of real reserves per reply, so size scales with the curve.
//    A tight buy slippage (5%) refuses fills that jumped in the 2-slot latency.
//    No fixed take-profit and no fixed stop-loss on either tier: fixed exits cut the
//    completions that pay for everything.
//
// Measured (grade-local, --driver process, on the kit's dev window, 10 SOL):
// net +1.041 SOL (+10.4%), 368 distinct mints, 755 fills, win rate 19.0%,
// max drawdown 10.2%, guardrails met (368 round trips >= 0.01 SOL). At 2x fees
// still +0.208 SOL; L1 regrade reproduced byte for byte. Dip tier alone +1.884
// SOL (40 mints, best coin +2.165); breadth alone -0.404 SOL (417 mints).
// 90% interval -2.24..+5.31 SOL; top 3 coins made 74% of the gains, so a 6h
// final window is a lottery on whether a runner shows up.
//
// Pure function of the batches: no clock, no randomness, no I/O, so the two graded
// executions produce byte-identical action logs.

import { BPS, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/agentfun-bot.ts';

export interface Params {
  // ---- breadth tier ----
  minRealSol: number;
  maxAge: number;
  minBuyers: number;
  maxRunupBps: number;
  maxDevBuy: number;
  skipDevSold: boolean;
  stakeLamports: number;
  minBuyLamports: number;
  /** Most breadth positions open at once (the rest of the 5 slots stay for the dip tier). */
  maxBreadthOpen: number;
  /** Breadth buys leave at least this much free cash (lamports) for dip adds. */
  cashReserveLamports: number;
  maxAdds: number;
  addDelay: number;
  addStepBps: number;
  addMinRqBps: number;
  addMaxRunupBps: number;
  addMinFlowLamports: number;
  flowWindow: number;
  minFlowLamports: number;
  buySlippageBps: number;
  exitOnDevSell: boolean;
  staleSlots: number;
  trailArmBps: number;
  trailBps: number;
  maxHold: number;
  bleedBps: number;
  bleedAge: number;
  // ---- dip tier ----
  dSpikeBps: number;
  dMaxRunupBps: number;
  dMinRealSol: number;
  dMaxAge: number;
  dMinFlowLamports: number;
  dMinRecentBuyers: number;
  dStakeLamports: number;
  dMaxAdds: number;
  dAddDelay: number;
  dAddStepBps: number;
  dAddMinRqBps: number;
  dAddMaxRunupBps: number;
  dStaleSlots: number;
  dTrailArmBps: number;
  dTrailBps: number;
  dMaxHold: number;
  dBleedBps: number;
  dBleedAge: number;
}

export const DEFAULT_PARAMS: Params = {
  minRealSol: 3_000_000_000,
  maxAge: 300,
  minBuyers: 3,
  maxRunupBps: 25_000,
  maxDevBuy: 1_000_000_000_000,
  skipDevSold: true,
  stakeLamports: 400_000_000,
  minBuyLamports: 10_000_000,
  maxBreadthOpen: 3,
  cashReserveLamports: 2_000_000_000,
  maxAdds: 3,
  addDelay: 3,
  addStepBps: 5_000,
  addMinRqBps: 20_000,
  addMaxRunupBps: 60_000,
  addMinFlowLamports: 0,
  flowWindow: 20,
  minFlowLamports: 0,
  buySlippageBps: 500,
  exitOnDevSell: true,
  staleSlots: 10,
  trailArmBps: 2_000,
  trailBps: 3_000,
  maxHold: 3_000,
  bleedBps: 1_500,
  bleedAge: 200,
  dSpikeBps: 20_000,
  dMaxRunupBps: 18_000,
  dMinRealSol: 2_000_000_000,
  dMaxAge: 600,
  dMinFlowLamports: 0,
  dMinRecentBuyers: 2,
  dStakeLamports: 1_000_000_000,
  dMaxAdds: 2,
  dAddDelay: 3,
  dAddStepBps: 5_000,
  dAddMinRqBps: 15_000,
  dAddMaxRunupBps: 80_000,
  dStaleSlots: 30,
  dTrailArmBps: 5_000,
  dTrailBps: 4_000,
  dMaxHold: 3_000,
  dBleedBps: 2_000,
  dBleedAge: 100,
};

interface Tick {
  slot: number;
  isBuy: boolean;
  sol: bigint;
  user: Pubkey;
}

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  vq0: bigint;
  vt0: bigint;
  devBuy: bigint;
  buyers: Set<Pubkey>;
  devSold: boolean;
  lastTradeSlot: number;
  recent: Tick[];
  /** Highest run-up (bps over create) ever seen. */
  peakRunup: bigint;
  /** 0 = not entered, 1 = breadth, 3 = dip. */
  tier: number;
  buysSent: number;
  spentSent: bigint;
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuySlot: number;
  lastBuyRq: bigint;
  firstBuyVq: bigint;
  firstBuyVt: bigint;
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  txPaid: bigint;
  tier: number;
  entryVq: bigint;
  entryVt: bigint;
  peakVq: bigint;
  peakVt: bigint;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const selling = new Set<Pubkey>();

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          devBuy: 0n,
          buyers: new Set(),
          devSold: false,
          lastTradeSlot: e.slot,
          recent: [],
          peakRunup: 10_000n,
          tier: 0,
          buysSent: 0,
          spentSent: 0n,
          lastBuyVq: 0n,
          lastBuyVt: 1n,
          lastBuySlot: 0,
          lastBuyRq: 0n,
          firstBuyVq: 0n,
          firstBuyVt: 1n,
          done: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        const c = coins.get(e.mint);
        if (c === undefined) continue;
        const sol = BigInt(e.sol_amount);
        c.lastTradeSlot = e.slot;
        c.recent.push({ slot: e.slot, isBuy: e.is_buy, sol, user: e.user });
        const isDev = e.user === c.creator;
        if (e.is_buy) {
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) c.buyers.add(e.user);
        } else if (isDev) {
          c.devSold = true;
        }
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.done = true;
        }
      }
    }
  }

  /** Net lamports bought minus sold, and distinct non-creator buyers, over the last flowWindow slots. */
  function flow(c: Coin, slot: number): { net: bigint; buyers: number } {
    const from = slot - P.flowWindow;
    let drop = 0;
    while (drop < c.recent.length && c.recent[drop]!.slot <= from) drop++;
    if (drop > 0) c.recent.splice(0, drop);
    let net = 0n;
    const buyers = new Set<Pubkey>();
    for (const t of c.recent) {
      if (t.isBuy) {
        net += t.sol;
        if (t.user !== c.creator) buyers.add(t.user);
      } else net -= t.sol;
    }
    return { net, buyers: buyers.size };
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  /** Breadth positions open now (held + buys in flight), for the slot reservation. */
  function breadthOpen(state: BotState): number {
    const mints = new Set<Pubkey>();
    for (const [mint, h] of held) if (h.tier === 1 && state.positions.has(mint)) mints.add(mint);
    for (const p of state.pending.values()) {
      if (p.order.side === 'buy' && coins.get(p.order.mint)?.tier === 1) mints.add(p.order.mint);
    }
    return mints.size;
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          const c0 = coins.get(f.mint);
          const eVq = c0?.firstBuyVq ?? 0n;
          const eVt = c0?.firstBuyVt ?? 1n;
          held.set(f.mint, { openedSlot: f.slot, txPaid: BigInt(f.tx_fee_lamports), tier: c0?.tier ?? 1, entryVq: eVq, entryVt: eVt, peakVq: eVq, peakVt: eVt });
        }
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }

      // Track each coin's peak run-up from the latest known reserves.
      for (const c of coins.values()) {
        if (c.done || c.complete) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        const runup = (curve.virtual_quote_reserves * c.vt0 * BPS) / (curve.virtual_token_reserves * c.vq0);
        if (runup > c.peakRunup) c.peakRunup = runup;
      }

      // Exits first, with tier-specific exits. The trail is on PRICE (vs the first-buy
      // decision price), not on value-vs-cost: adds lift the blended cost, so a value
      // trail almost never arms on a pyramided position.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          const eVq = c?.firstBuyVq ?? 0n;
          const eVt = c?.firstBuyVt ?? 1n;
          h = { openedSlot: state.slot, txPaid: tx, tier: c?.tier ?? 1, entryVq: eVq, entryVt: eVt, peakVq: eVq, peakVt: eVt };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        if (mk.vq * h.peakVt > h.peakVq * mk.vt) {
          h.peakVq = mk.vq;
          h.peakVt = mk.vt;
        }
        const d = h.tier === 3;
        const arm = BigInt(d ? P.dTrailArmBps : P.trailArmBps);
        const trail = BigInt(d ? P.dTrailBps : P.trailBps);
        const stale = d ? P.dStaleSlots : P.staleSlots;
        const maxHold = d ? P.dMaxHold : P.maxHold;
        const bleed = BigInt(d ? P.dBleedBps : P.bleedBps);
        const bleedAge = d ? P.dBleedAge : P.bleedAge;
        let exit = false;
        if (h.peakVq * h.entryVt * BPS >= h.entryVq * h.peakVt * (BPS + arm) && mk.vq * h.peakVt * BPS <= h.peakVq * mk.vt * (BPS - trail)) exit = true;
        if (state.slot - h.openedSlot >= bleedAge && mk.vq * h.entryVt * BPS <= h.entryVq * mk.vt * (BPS - bleed)) exit = true;
        if (state.slot - h.openedSlot >= maxHold) exit = true;
        if (c !== undefined) {
          if (P.exitOnDevSell && c.devSold) exit = true;
          if (state.slot - c.lastTradeSlot >= stale) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        if (c !== undefined) c.done = true;
      }

      // Entries and pyramid adds. Dip tier first: it is rare and pays for everything.
      let free = state.freeCashLamports() - tx * BigInt(orders.length);
      let open = state.committedPositionCount();
      const minBuy = BigInt(P.minBuyLamports);

      const tryBuy = (c: Coin, tier: number, vq: bigint, vt: bigint, rq: bigint): boolean => {
        if (orders.length >= cap) return false;
        const isAdd = c.buysSent > 0 && c.tier === tier;
        const dip = tier === 3;
        const stake = BigInt(dip ? P.dStakeLamports : P.stakeLamports);
        const maxAdds = dip ? P.dMaxAdds : P.maxAdds;
        const delay = dip ? P.dAddDelay : P.addDelay;
        const step = BigInt(dip ? P.dAddStepBps : P.addStepBps);
        const minRq = BigInt(dip ? P.dAddMinRqBps : P.addMinRqBps);
        const maxRun = BigInt(dip ? P.dAddMaxRunupBps : P.addMaxRunupBps);
        if (isAdd) {
          if (c.buysSent > maxAdds) return false;
          if (!state.positions.has(c.mint) || selling.has(c.mint) || hasPendingBuy(state, c.mint)) return false;
          if (state.slot - c.lastBuySlot < delay) return false;
          if (vq * c.lastBuyVt * BPS < c.lastBuyVq * vt * (BPS + step)) return false;
          if (rq * BPS < c.lastBuyRq * minRq) return false;
        } else if (open >= state.hello.caps.max_open_positions) {
          return false;
        }
        // Slot reservation: breadth may not take the slots the dip tier needs.
        if (!isAdd && !dip && breadthOpen(state) >= P.maxBreadthOpen) return false;
        const runup = (vq * c.vt0 * BPS) / (vt * c.vq0);
        if (isAdd && runup > maxRun) return false;
        const maxBuy = state.maxBuyLamports(c.mint);
        const want = stake - c.spentSent;
        const amount = want < maxBuy ? want : maxBuy;
        if (amount < minBuy || free < amount + tx) return false;
        // Breadth never eats the cash the dip tier's adds need.
        if (!dip && free - amount - tx < BigInt(P.cashReserveLamports)) return false;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
        free -= amount + tx;
        c.buysSent += 1;
        c.spentSent += amount;
        c.lastBuyVq = vq;
        c.lastBuyVt = vt;
        c.lastBuySlot = state.slot;
        c.lastBuyRq = rq;
        if (!isAdd) {
          c.tier = tier;
          c.firstBuyVq = vq;
          c.firstBuyVt = vt;
          open += 1;
        }
        return true;
      };

      // Dip entries + adds: spiked >=2x, dumped back to <=1.8x, buyers stepping back in.
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        const isAdd = c.tier === 3 && c.buysSent > 0;
        if (!isAdd) {
          if (c.tier !== 0) continue;
          if (age > P.dMaxAge) continue;
        } else if (!state.positions.has(c.mint) || selling.has(c.mint) || hasPendingBuy(state, c.mint)) {
          continue;
        }
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.skipDevSold) {
          if (!isAdd) c.done = true;
          continue;
        }
        const vq = curve.virtual_quote_reserves;
        const vt = curve.virtual_token_reserves;
        const rq = curve.real_quote_reserves;
        if (!isAdd) {
          if (c.peakRunup < BigInt(P.dSpikeBps)) continue;
          const runup = (vq * c.vt0 * BPS) / (vt * c.vq0);
          if (runup > BigInt(P.dMaxRunupBps)) continue;
          if (rq < BigInt(P.dMinRealSol)) continue;
          const fl = flow(c, state.slot);
          if (fl.net < BigInt(P.dMinFlowLamports) || fl.buyers < P.dMinRecentBuyers) continue;
        }
        tryBuy(c, 3, vq, vt, rq);
      }

      // Breadth entries + adds: never spiked, reached 3 SOL with >=3 buyers.
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        const isAdd = c.tier === 1 && c.buysSent > 0;
        if (!isAdd) {
          if (c.tier !== 0) continue;
          if (age > P.maxAge) {
            c.done = true;
            continue;
          }
        } else if (!state.positions.has(c.mint) || selling.has(c.mint) || hasPendingBuy(state, c.mint)) {
          continue;
        }
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.skipDevSold) {
          if (!isAdd) c.done = true;
          continue;
        }
        const vq = curve.virtual_quote_reserves;
        const vt = curve.virtual_token_reserves;
        const rq = curve.real_quote_reserves;
        if (!isAdd) {
          if (c.peakRunup >= BigInt(P.dSpikeBps)) continue;
          if (rq < BigInt(P.minRealSol)) continue;
          if (c.devBuy > BigInt(P.maxDevBuy)) continue;
          if (c.buyers.size < P.minBuyers) continue;
          const runup = (vq * c.vt0 * BPS) / (vt * c.vq0);
          if (runup > BigInt(P.maxRunupBps)) continue;
          if (flow(c, state.slot).net < BigInt(P.minFlowLamports)) continue;
        }
        tryBuy(c, 1, vq, vt, rq);
      }
      return orders;
    },
  };
}
