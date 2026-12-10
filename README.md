# Pump.fun 6h Paper Sprint — Two-Tier Launch Bot

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/Tienne0809/pump-sprint-e919-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/Tienne0809/pump-sprint-e919-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

A deterministic paper-trading bot for make.fun's "Pump.fun 6h Paper Sprint: Free Entry Trading Bot Arena" (https://make.fun/competitions/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81). It trades 10 SOL of paper money on a live 6-hour Pump.fun replay, ranked by net PnL.

## Strategy

Price on a pump.fun bonding curve is a near-deterministic function of real SOL reserves, so the game is predicting net SOL flow in the first slots after a launch. The 2-slot fill latency kills plain breakout entries (a buy decided on a breakout fills after the move), so the bot buys launches in their first 3 slots, before the pump.

- **Tier A (profit engine):** 3–4 distinct non-creator buyers, creator buy 1–2.5 SOL in the create slot, real SOL 2–30 at decision, 0.10 SOL/trade, TP +20% / SL −8% / 15 slots. Tier A alone scores +0.0602 SOL over 49 coins on the dev window.
- **Tier B (guardrail volume):** 2–3 buyers, creator buy 0.25–2.5 SOL, real SOL 1–30, at the minimum 0.01 SOL/trade. It exists to clear the 20-distinct-coin guardrail: across four 6h slices of the dev window the entry trades 31/24/43/21 coins (min 21, every slice clears the bar).
- Buys are sized to the harness cap (1% of real SOL reserves, at 97% for margin); exits sell everything on TP, SL, or max-hold. No pyramid adds, no trailing stop, no clock, no randomness, no I/O — a pure function of the batches, so the two graded executions produce byte-identical action logs.

## Measured on the dev window (kit's own local simulator)

| | Net PnL | Coins | Max drawdown |
|---|---|---|---|
| This entry | +0.0149 SOL | 118 | 0.72% |
| Kit pilot momentum | −9.4239 SOL | 46 | 95.33% |
| Kit pilot reversion | −3.3396 SOL | 198 | 42.56% |
| Kit pilot sniper | −0.4758 SOL | 352 | 5.20% |

Determinism verified: two full dev runs produce identical results (+0.0149 SOL, 118 trips, 0.72% drawdown).

## Run

```sh
node main.ts
```

The grader runs `node /bot/main.ts` on Node 22.23.4; the SDK shim is vendored byte for byte as `vendor/makefun-bot.ts`. Paper money only; no real funds are traded.
