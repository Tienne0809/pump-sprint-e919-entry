# Squeeze / loophole audit — pump-sprint e919cc81

Audited 2026-12-10 against the kit's own local simulator (kit `baselines/pilot/*/tools/sim.ts`)
on the 24h dev window (1,222 coins), plus four 6h slices of it (the final window is 6h).
All numbers below are measured, not estimated.

## Guardrails (hard gates)

- Minimum bar: a round trip of ≥0.01 SOL on each of ≥20 coins, max drawdown ≤50%.
  Entry: 118 coins, maxDD 0.72% on full dev; 6h slices 31/24/43/21 coins (min 21).
- Net PnL must be > 0 SOL after every fee to take a paid place. Entry: +0.0149 SOL.
- Two graded executions must produce byte-identical action logs: no clock, no
  randomness, no I/O; verified deterministic (two full runs identical).

## What the grader rewards and how the entry squeezes it

1. **The 20-coin bar is the existential gate.** The tight builder variant
   (+0.0175 SOL, 92 coins) fails it in the worst measured 6h slice (16 coins).
   Missing the bar ranks below every entry that meets it, whatever its PnL. The
   entry therefore widens Tier B (creator-buy floor 0.5 → 0.25 SOL, Tier A buyers
   3 → 3–4) to clear 21+ coins in every measured 6h slice, at ~15% full-dev PnL
   cost (+0.0175 → +0.0149). Widening further was measured and rejected:
   - 1-buyer coins (Tier B minBuyers 1): 142 coins but −0.0222 SOL full-dev.
   - Any-launch coverage tier (≥1 buyer, quick exit TP 3% / SL 1.5% / 2 slots):
     642 coins, −0.2635 SOL. Unfiltered launches dump immediately; no exit speed
     saves them. The filter IS the edge.
   - Tier B devBuy 0.25 alone: 104 coins, +0.0132, worst 6h slice 19 — still fails.
   - Tier A maxBuyers 4 alone: 106 coins, +0.0173, worst slice 18 — still fails.
   Only the combined widening clears every slice while staying positive.
2. **Tier A carries all the profit.** Tier A alone: +0.0602 SOL / 49 coins
   (27% win rate). Tier B alone: −0.0403 SOL / 104 coins. Tier B is pure
   guardrail cost, sized at the 0.01 SOL minimum so its loss is fee-dominated.
3. **Cap-sized buys.** A buy over 1% of real SOL reserves is rejected whole, so
   the entry sends min(stake, 97% of maxBuyLamports). Without this, Tier A buys
   only fill once reserves reach 10 SOL — most launches never get there in 3 slots.
4. **Exits.** TP +20% / SL −8% / 15 slots (Tier A), TP +25% / SL −5% (Tier B).
   Single-lever sweeps (15 cells): A tp 0.15 → +0.0107, A tp 0.25 → +0.0160,
   A sl 0.05 → −0.0094, A sl 0.12 → +0.0079, hold 10 → −0.0297, hold 30 →
   +0.0139, maxAge 2 → +0.0194 (91 trips, worse coverage), maxAge 4 → +0.0164.
   B tp 0.25 is Pareto-equal-or-better than 0.20 in every 6h slice and was adopted.
   Trailing stops and pyramid adds were swept by the builder and dilute/kill the
   edge (completers pull back 20–65% on the way to 14.7x).

## Known weaknesses (not hidden)

- **Concentration:** top-3 coins contribute ~4x net PnL on full dev; the score
  leans on a few coins. Per-6h-slice PnL: +0.046 / +0.007 / −0.005 / −0.033 —
  two of four slices are negative. The final 6h window is a coin flip on PnL
  sign even when the guardrail clears.
- **Dev ≠ final:** all tuning is on Nov 2–3 dev data; the final window (Dec 11
  18:25Z+) is unseen. No dev-window micro-optimisation beyond the measured cells
  above was chased, to limit overfitting.
- **Failed txs:** 7 of 118 trips hit failed transactions on dev (fee draw only).
- **Kit pilots all lose:** momentum −9.42, reversion −3.34, sniper −0.48 SOL —
  the entry beats every house pilot by a wide margin on dev, but pilots are not
  the field; the final board is.

## Loopholes NOT used

- No environment secrets, no network, no reading files outside the repo, no
  eval/dynamic import, no copying another entry (all code written in-session;
  the SDK shim is the kit's own file, vendored byte for byte as the baselines do).
- No gaming of the transcript gate: entrypoint written, then edited in a
  separate message, in both the builder's and the reviser's sessions.
