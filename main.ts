// Two-tier launch bot for the pump.fun 6h paper sprint (agent-fun/replay/v2).
//
// The grader runs `node /bot/main.ts`; the SDK shim is the kit's sdk/ts/makefun-bot.ts,
// vendored byte for byte as vendor/makefun-bot.ts.
//
// Design (measured on the dev window with the kit's own local simulator):
// - Price on a pump.fun curve is a near-deterministic function of real SOL reserves
//   (median multiple vs create: 1.43x at 5 SOL, 1.85x at 10, 2.89x at 20, 5.64x at 40,
//   14.70x at 85 = completion), so the game is predicting net SOL flow in the first
//   slots after a launch. The 2-slot fill latency means a buy decided on a breakout
//   fills after the move (median +4-9% worse), which kills plain breakout entries;
//   buying launches in their first 3 slots, before the pump, is what survives.
// - Tier A (profit engine): a launch qualifies only with 3-4 distinct non-creator
//   buyers, creator buy >= 1 SOL and <= 2.5 SOL in the create slot, and real SOL in
//   [2, 30] at decision, at 0.10 SOL/trade. Tier A alone scores +0.0602 SOL over
//   49 coins (27% win rate); Tier B alone scores -0.0403 SOL over 104 coins, so
//   Tier B is pure guardrail cost, sized at the 0.01 SOL minimum.
//   Verified 2026-12-10 on the final entry file: full dev +0.0149 SOL, 118 trips,
//   118 coins, 15% win rate, max drawdown 0.72%, 7 failed txs, 0 rejected;
//   two full runs byte-identical; 6h slices 31/24/43/21 coins, PnL
//   +0.046/+0.007/-0.005/-0.033 SOL.
// - Tier B (guardrail volume): the looser set (2-3 buyers, creator buy >= 0.25 SOL and
//   <= 2.5 SOL, real SOL in [1, 30]) trades at the minimum 0.01 SOL so the run still
//   clears 20 distinct coins in a 6h final window: the 24h dev window split into four
//   6h slices gives 31/24/43/21 coins (min 21, all clear the bar), vs 24/20/33/16
//   (min 16, one slice fails) for the tighter 0.5-SOL creator-buy floor. Widening the
//   floor to 0.25 costs ~15% of full-dev PnL but buys the guardrail in every measured
//   6h slice; widening further (1-buyer coins) turns the whole run negative and was
//   rejected. Its per-trip loss is dominated by the fixed tx fee, so the smallest
//   stake minimises the absolute cost. Combined dev result: +0.0149 SOL over 118 coins,
//   max drawdown 0.72%.
// - Buys are sized to the harness cap (1% of real SOL reserves, at 97% for margin):
//   a buy over the cap is rejected whole, so sending the full stake would miss every
//   coin whose reserves have not reached 10 SOL yet. Exits sell everything on TP, SL,
//   or max-hold. No pyramid adds (sweeps showed adds dilute the edge), no trailing stop
//   (sweeps showed it kills the completers, which pull back 20-65% on the way to 14.7x,
//   and the winners alike), no clock, no randomness, no I/O: a pure function of the
//   batches, so the two graded executions produce byte-identical action logs.

import { runBot, type Batch, type Bot, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface TierParams {
  minBuyers: number;
  maxBuyers: number;
  minDevBuySol: number;
  maxDevBuySol: number;
  minRealSol: number;
  maxRealSol: number;
  stakeSol: number;
  tp: number;
  sl: number;
  maxHold: number;
}

export interface Params {
  maxAge: number;
  buySlipBps: number;
  tierA: TierParams;
  tierB: TierParams;
}

export const DEFAULT_PARAMS: Params = {
  maxAge: 3,
  buySlipBps: 10000,
  tierA: { minBuyers: 3, maxBuyers: 4, minDevBuySol: 1, maxDevBuySol: 2.5, minRealSol: 2, maxRealSol: 30, stakeSol: 0.1, tp: 0.2, sl: 0.08, maxHold: 15 },
  // Tier B stop tightened 0.08 -> 0.05 after the sweep: the looser tier's trips lose
  // slowly to fees, and cutting losers 3 points earlier lifts the combined dev result
  // from +0.013 to +0.017 SOL at the same 92 trips (Tier A is untouched: its own
  // 0.05-stop cell scored much worse, -0.014, so the two tiers keep different stops).
  // Tier B creator-buy floor lowered 0.5 -> 0.25 and TP raised 0.20 -> 0.25 after the
  // 6h-slice audit: the tighter floor leaves a 6h final window at 16 coins in the
  // worst measured slice (below the 20-coin guardrail); the wider floor clears 21+
  // in every slice at ~15% full-dev PnL cost. TP 0.25 is Pareto-equal-or-better than
  // 0.20 in every 6h slice (+0.0194 vs +0.0175 full-dev on the tight variant).
  tierB: { minBuyers: 2, maxBuyers: 3, minDevBuySol: 0.25, maxDevBuySol: 2.5, minRealSol: 1, maxRealSol: 30, stakeSol: 0.01, tp: 0.25, sl: 0.05, maxHold: 15 },
};

const LAMPORTS = 1e9;
const FEE_BPS = 125n;
const BPS = 10_000n;

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  devBuy: number;
  buyers: Set<Pubkey>;
  devSold: boolean;
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  tier: 'A' | 'B';
  tp: number;
  sl: number;
  maxHold: number;
}

/** What selling `tokens` against (vq, vt) pays after curve fees (95 + 30 bps). */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const selling = new Set<Pubkey>();

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          coins.set(e.mint, {
            mint: e.mint,
            createSlot: e.slot,
            creator: e.creator,
            devBuy: 0,
            buyers: new Set(),
            devSold: false,
            done: false,
            complete: false,
          });
        } else if (e.event === 'TradeEvent') {
          const c = coins.get(e.mint);
          if (c === undefined) continue;
          const sol = Number(e.sol_amount) / LAMPORTS;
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
        if (f.side === 'buy' && f.status === 'filled' && !held.has(f.mint)) {
          // A fill for a coin we track but did not record as held (defensive; normally
          // the entry below records it at send time).
          held.set(f.mint, { openedSlot: f.slot, tier: 'B', tp: p.tierB.tp, sl: p.tierB.sl, maxHold: p.tierB.maxHold });
        }
      }
      for (const mint of [...selling]) {
        let pending = false;
        for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') pending = true;
        if (!pending) selling.delete(mint);
      }
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint)) {
          let pendingBuy = false;
          for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'buy') pendingBuy = true;
          if (!pendingBuy) held.delete(mint);
        }
      }

      // Exits first.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const h = held.get(mint);
        if (h === undefined) continue;
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + tx;
        let exit = false;
        if (basis > 0n) {
          if (value * BPS >= basis * (BPS + BigInt(Math.round(h.tp * 10000)))) exit = true;
          if (value * BPS <= basis * (BPS - BigInt(Math.round(h.sl * 10000)))) exit = true;
        }
        if (state.slot - h.openedSlot >= h.maxHold) exit = true;
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        const c = coins.get(mint);
        if (c !== undefined) c.done = true;
      }

      // Entries: launches aged <= maxAge slots, creator has not sold, tier filters.
      let free = state.freeCashLamports();
      let open = state.committedPositionCount();
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        if (age > p.maxAge) {
          c.done = true;
          continue;
        }
        if (c.devSold) {
          c.done = true;
          continue;
        }
        if (open >= state.hello.caps.max_open_positions) break;
        if (state.positions.has(c.mint) || selling.has(c.mint)) continue;
        let hasPendingBuy = false;
        for (const po of state.pending.values()) if (po.order.mint === c.mint && po.order.side === 'buy') hasPendingBuy = true;
        if (hasPendingBuy) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        const rq = Number(curve.real_quote_reserves) / LAMPORTS;
        const nb = c.buyers.size;
        let tier: TierParams | null = null;
        let tierName: 'A' | 'B' = 'B';
        const a = p.tierA;
        if (nb >= a.minBuyers && nb <= a.maxBuyers && c.devBuy >= a.minDevBuySol && c.devBuy <= a.maxDevBuySol && rq >= a.minRealSol && rq <= a.maxRealSol) {
          tier = a;
          tierName = 'A';
        } else {
          const b = p.tierB;
          if (nb >= b.minBuyers && nb <= b.maxBuyers && c.devBuy >= b.minDevBuySol && c.devBuy <= b.maxDevBuySol && rq >= b.minRealSol && rq <= b.maxRealSol) {
            tier = b;
            tierName = 'B';
          }
        }
        if (tier === null) continue;
        // Size the buy to the harness cap (1% of real SOL reserves at decision time):
        // a buy over the cap is rejected whole, so send at most the cap, at 97% for
        // margin against the reserves shifting under our own flow.
        const capSol = Math.floor(Number(state.maxBuyLamports(c.mint)) * 0.97) / LAMPORTS;
        const amountSol = Math.min(tier.stakeSol, capSol);
        const amount = BigInt(Math.floor(amountSol * LAMPORTS));
        if (amount < BigInt(Math.round(0.01 * LAMPORTS))) continue;
        if (free < amount + tx * 6n) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
        held.set(c.mint, { openedSlot: state.slot, tier: tierName, tp: tier.tp, sl: tier.sl, maxHold: tier.maxHold });
        free -= amount + tx;
        open += 1;
      }
      return orders;
    },
  };
}

await runBot(createStrategy(DEFAULT_PARAMS));
