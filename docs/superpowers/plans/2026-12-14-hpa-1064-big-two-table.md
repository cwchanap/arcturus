# HPA-1064 — Big Two playable table implementation plan

Follow the [design](../specs/2026-12-14-hpa-1064-big-two-table-design.md) and [Linear ticket](https://linear.app/cwchanap/issue/HPA-1064/big-two-playable-table-with-chip-stakes) against baseline `2cf7aa68`. Keep all work in this draft PR. Each numbered step is a reviewable commit with passing tests. The first priority is proving a hand settles once. The second is preserving Poker's appearance when sharing card styles.

Before coding, open the desktop and phone JPGs and the Big Two views in `shedding-games-mockup.html` using fresh Linear links. Record viewport sizes. Use local D1 and the guarded E2E bootstrap in `.dev.vars` as described in `CLAUDE.md`.

## 1. Play and settle a hand from the lobby

- [ ] Start with `src/lib/big-two/table.test.ts` and pure `table.ts`. Cover all four stakes one chip below and at 39, 195, 390 and 975, invalid stakes, unavailable account balance and stake locking. Check that deal and abandonment leave chips unchanged. Reject out-of-turn and post-finish actions. Assert the single finished transition, signed chip delta and resulting balance for both a 39-point loss and a 117-point win.
- [ ] Add `decompose` beside `costTable` in `bots.ts`. Walk the full combo list using the subset and optimal-cost checks in the design. Reuse the four aces, two twos and king fixture in `bots.test.ts`. Expect two disjoint groups covering every card. Check deterministic order, empty hand and overlapping combinations. Rank view restores the engine's original hand order. Leave Hint policy unchanged.
- [ ] Implement `src/lib/shedding/hand-picker.ts` with caller-provided IDs and ordered projection. Test selection across clones and sorts, Hint replacement, reconciliation and clearing. Use a valid 20-card Landlord hand including both jokers and its actual `cardId` from `fight-the-landlord/rules.ts`. Assert IDs are non-null for the fixture. Keep Landlord out of the runtime imports.
- [ ] Register `big-two` in `src/lib/game-stats/constants.ts`, `src/lib/i18n/messages/games.ts` and `src/pages/index.astro`. Use the existing cover and minimum stake 1. Add the initial four-locale message dictionary and typed rejection/category maps alongside the first controls so the commit typechecks.
- [ ] Compose `src/pages/games/big-two.astro` with CasinoLayout, public session metadata including balance availability, plain `CardSlot` faces and scoped responsive layout. Include the top bar, stake selection, rival portraits/counts and pass bubbles, lead, selectable hand, readout, actions, result and existing recovery/reset controls. Expose stable locators and accessible buttons with pressed and disabled states.
- [ ] Wire `src/lib/big-two/client.ts` to the pure transitions. Show only the human view and public state. Use seat-specific suggestions, one 350–600 ms bot timeout and no human timer. Guard the callback by active phase and hand reference, clearing it on finish, reset and pagehide. Test a stale callback after redeal. Check opening 3♦, pass disabled on lead, pass recommendation, trick reset, invalid pick feedback and Hint without auto-play.
- [ ] **Prevent double settlement.** Set the finished state before invoking `completeRound(result.deltas[0] * stake, localBalance)`. Spy on the controller in a client test. Finish via both human and bot actions, repeat the click, invoke an obsolete timer and re-render. Expect one call per completed hand and zero on abandonment. Block redeal while the controller is blocked and adopt its authoritative balance. Reuse wallet tests for command retries and idempotency.
- [ ] Add the point thresholds and optional `multiples` in `celebrateWin` as described in the design. Test 29/30/59/60 points at stakes 1 and 25, displayed chip amount, no loss effect and unchanged default and Poker tiers.
- [ ] Add the Playwright journey below now. Extend the guest route/reset table in `e2e/public-single-player-games.spec.ts` for Big Two, using 38 chips to exercise the out-of-chips state and local reset.

## 2. Share painted faces and verify Poker

- [ ] Capture a stable Poker screenshot through browser MCP before editing CSS. Record cards, skin, locale, viewport and motion settings. Include player cards, a court face, pips and an opponent back.
- [ ] Move suit/rank attribute writes into `setSlotState`. Remove both attributes on facedown, placeholder, hidden or missing card. Test court → pip → back and slot reuse. Remove only duplicate art handling from `PokerUIRenderer` and preserve its accessibility tests.
- [ ] Reuse the detailed slot structure in `src/components/PokerCardContainer.astro` for Big Two. Supply J/Q/K/A strings for numeric face ranks. Extract shared painted rules into opt-in CSS with equivalent specificity and source order. Keep `#player-cards`, `.poker-seat`, highlights and skin overrides local to Poker.
- [ ] **Prevent Poker regressions.** Run existing Poker browser tests and compare the matching after screenshot with the baseline. Require unchanged size, art, position and legibility. For detailed cards check the visible corner rank and `[data-suit-small]`. The plain-card helper in `e2e/card-legibility.ts` assumes a visible `[data-suit-center]`, which detailed faces hide. Reuse its contrast utilities on the visible corner elements.

## 3. Share sound playback

- [ ] Move lazy playback, context unlock and tone/noise types to `src/lib/sound/synth.ts`. Keep `createPokerSound`, the singleton and Poker recipes intact. Run existing sound tests.
- [ ] Add Big Two's five synthesized recipes. Check gesture unlock, live mute, unavailable Web Audio and one sound per accepted event. Skip the ordinary win cue on a tiered celebration. No new media assets.

## 4. Finish rules and localization

- [ ] Add the “?” sheet with opening 3♦, suit order, 1/2/3/5-card categories, passing and scoring (1–9 cards ×1, 10–12 ×2, 13 ×3). Explain the 39× entry requirement.
- [ ] Verify en, zh-Hant, zh-Hans and ja key parity and translated names, readouts, amounts, results, recovery and accessibility text. Switch locale in the browser and check longer labels for clipping.

## Automated acceptance

Use browser MCP against the local app in Chromium for the journeys and visual checks. Commit one shared journey for guest and authenticated cases in `e2e/big-two.spec.ts`. Follow the Pai Gow setup with `page.addInitScript` for deterministic deals. Drive Hint then Play or Pass through the UI, waiting for the human turn or result with a bounded move count. Use normal bot pacing and no production test controls.

- [ ] **Guest.** Enter from the lobby with empty storage, choose a stake and deal. Verify invalid Play and leading Pass are disabled, sorting preserves selected IDs and all three rivals act. Reach the result, check winner, counts, chip changes and balance after reload. Expect zero settlement requests. With a guest balance below 39, verify the reset restores practice chips and survives reload. At 390×844 check horizontal overflow and that each exposed card and action can be tapped.
- [ ] **Signed in.** Use the existing test login and the same journey. In Playwright, route `**/api/wallet/settle` and assert exactly one command with `game: 'big-two'`, expected signed `delta`, one round and matching win/loss. Verify adoption of the returned balance. For the MCP run let the request reach local D1 and compare balance, Big Two rounds and the net-profit leaderboard entry before and after one seeded win. This checks the ticket's persisted updates without replaying wallet commands.
- [ ] **Visual parity.** Compare one matching desktop and one 390×844 portrait capture with the corresponding Linear mockups. Reproduce the raised Full House beating a Straight using a deterministic deal or test-only fixture. Check the low-card warning during play. Compare felt/brass styling, top bar, portraits, lead/author, fanned hand, readout and full-width phone controls. Verify visible corner indices and no clipped controls. Record the comparisons and the Poker before/after pair on this PR and correct material differences.
- [ ] **Regression gates.** Run `bun run lint`, `bun run format:check`, `bunx astro check`, `bun run test`, `bun run test:coverage`, `bun run build` and `bunx playwright test e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts`. Check required CI and record results alongside MCP evidence.
