# HPA-1066 — Fight the Landlord playable table implementation plan

This plan follows the [design](../specs/2026-12-19-hpa-1066-fight-the-landlord-table-design.md) and the [Linear ticket](https://linear.app/cwchanap/issue/HPA-1066/fight-the-landlord-playable-table-with-bidding-and-chip-stakes), against baseline `main` at `31674684`. All work stays in this one draft PR. Each numbered step is a reviewable commit with passing tests. The priorities, in order:

1. Every finished hand settles exactly once, for the right amount for your role.
2. Moving the shared CSS leaves the Big Two table pixel-identical.

## Before coding

- [ ] Re-open the ticket so the Linear links are fresh. Save `ddz-bid.jpg`, `ddz-play.jpg` and `shedding-games-mockup.html` to the scratchpad. Record the viewports used for comparison: desktop 1280×800 (the JPGs are 2560×1600 at 2×) and phone 390×844.
- [ ] With local D1 and the E2E bootstrap from `.dev.vars` (`CLAUDE.md`), capture a Big Two baseline through browser MCP. Take one desktop and one phone screenshot, each in two states: the stake board, and a hand dealt with seed 717 (the `e2e/big-two.spec.ts` seeding). These are compared in step 3.

## 1. Pure table transitions

- [ ] Write `src/lib/fight-the-landlord/table.test.ts` first, then `table.ts` as specified in the design. Cover:
  - each stake one chip below and exactly at 64, 320 and 640; invalid stakes; zero chips;
  - the stake locking at Deal; Deal and abandonment leaving the balance unchanged;
  - out-of-turn actions rejected while bidding and while playing; bids at or below the high bid rejected;
  - bid 3 awarding immediately;
  - all-passed returning `settlement: null`, and `redeal` incrementing `dealNumber` while keeping the stake and balance;
  - `redeal` refused outside all-passed;
  - exactly one settlement on the move into `result`, with nothing after it;
  - the signed chips at base 5 for each of the four role and outcome rows (use scripted engine states as in `game.test.ts`);
  - `adoptBalance` and `newHand`, matching Big Two.
- [ ] In the same file, test `multiplierBreakdown`:
  - `null` before any positive bid and after an all-pass;
  - ×6 with a 👑 chip after you bid 3, and ×3 with no 👑 chip as a Farmer;
  - ×12 after one bomb as Landlord (the mockup);
  - the spring factor in the result;
  - a total taken from the engine's capped `multiplier`/`finalMultiplier` even when 2ⁿ would exceed the cap.

## 2. Registration and localization

- [ ] Add `'fight-the-landlord'` to `GAME_TYPES`, `GAME_TYPE_LABELS` ("Fight the Landlord") and `GAME_TYPE_ICONS` (👑).
- [ ] Add the display names to `src/lib/i18n/messages/games.ts`: 鬥地主 (zh-Hant), 斗地主 (zh-Hans) and 闘地主 (ja).
- [ ] Add the lobby card to `src/pages/index.astro` with `cover-fight-the-landlord.webp` and `minBet: 1`.
- [ ] Update `src/lib/game-stats/game-stats.test.ts`: the game count goes from 12 to 13, and add membership and validation tests. `e2e/profile-statistics.spec.ts` already reads the canonical list.
- [ ] Create `src/lib/i18n/messages/fight-the-landlord.ts` with en, zh-Hant, zh-Hans and ja strings for:
  - controls, bids and bubbles, badges, kitty and multiplier labels;
  - readouts, the all-passed notice, the result and the rules;
  - out-of-chips, recovery and accessibility text;
  - card names, including both jokers.

  Use exhaustive `Record<LandlordRejection, …>` and `Record<LandlordComboCategory, …>` key maps. Mirror `big-two.test.ts` in a new `fight-the-landlord.test.ts` that checks key parity across locales, that both maps are complete, and that amounts format per locale.

## 3. Shared shedding-table CSS (Big Two must not change)

- [ ] Move the shared component rules from `big-two.astro`'s `<style>` into `src/styles/shedding-table.css`: seat, portrait, backs, count and low-count, pass bubble, stake board, hand row and card button, lead, readout, action buttons, result, guest reset, sound toggle, and the phone hand. Rename `bt-` to `shed-` in `big-two.astro`, `src/lib/big-two/client.ts`, its tests and the e2e selectors. Big Two keeps its own grid and seat positions scoped in the page.
- [ ] Re-capture the four baseline shots through browser MCP. Require no visible difference in size, position, art or legibility. Run `bun test src/lib/big-two` and `bunx playwright test e2e/big-two.spec.ts`.

## 4. Page, client and settlement

- [ ] Add the joker rules from the design to `src/styles/painted-cards.css`. Add a client-side `toSlotCard(card: LandlordCard): CardData` mapping, and test it for ordinary cards (J/Q/K/A display ranks) and both jokers.
- [ ] Compose `src/pages/games/fight-the-landlord.astro`:
  - `CasinoLayout`, public session metadata, the top bar and the stake board;
  - the two rival seats with bubbles and badges, the kitty (three `PaintedCardSlot`s) and the multiplier box with its caption;
  - the lead with combo tag and burst hook, a hand of up to 20 `PaintedCardSlot` buttons, the bidding bar and the play bar;
  - the readout, the result banner, and the existing recovery and guest-reset controls.

  Expose stable `data-testid`s and `fight-the-landlord-*` ids, plus accessible pressed and disabled states. Import `shedding-table.css` and `painted-cards.css`.
- [ ] Write `src/lib/fight-the-landlord/client.ts` with `createLandlordClient(deps)` and `initLandlordClient()`, then `client.test.ts` (happy-dom, as in Big Two). Test:
  - **Bidding:** the enabled bids equal `analyzeTurn(view).bids` on your turn and none otherwise; bubbles come from `bidHistory`; your bid replaces the bidding bar with the play bar after the award.
  - **Kitty and badges:** the kitty is face down before the award and face up after, through the result; badges show the correct role on all three seats, yours included; no badges while bidding or after an all-pass.
  - **Multiplier box:** shows the `multiplierBreakdown` text at each phase.
  - **Hand and actions:** strongest-first order; Hint selects without playing; Pass is disabled when you lead; invalid selections give rejection feedback; selections are cleared after your actions and redeals.
  - **Bot pacing:** one timeout per bot turn in both phases; a stale callback after a redeal or New Hand does nothing; timers are cleared on finish and on `pagehide`.
  - **All-pass:** the notice shows, one guarded redeal timeout runs, the stake stays locked, and `completeRound` is never called.
  - **Settle once (spy on `completeRound`):** a hand finished by you, finished by a bot, a repeated Play click, an obsolete timer and a re-render each give exactly one call with `deltas[0] * stake` and the post-hand balance. Abandonment gives zero calls. Deal is blocked while the controller is blocked, and the client adopts the authoritative balance.
  - **Celebration:** `celebrate` is called once with `WIN_TIER_MULTIPLES.points`; the win cue plays only when it returns `null`; a loss plays the loss cue.
  - **Guest and wallet glue:** guest bankroll persistence, the guest reset only between hands, and the back/forward-cache balance refresh, copied from Big Two's tests.
- [ ] Add a Fight the Landlord row to the guest route/reset table in `e2e/public-single-player-games.spec.ts`. Use 63 chips to trigger the out-of-chips state, then check the reset restores practice chips and survives a reload.

## 5. Sound and rules sheet

- [ ] Write `src/lib/fight-the-landlord/sound.ts` with the seven synthesized recipes (no audio files), and `sound.test.ts` mirroring Big Two's. In the client, bind the table button once with `bindSoundToggle`. Play the bomb and rocket cues in place of `play` for those combos. Check that unlocking from a gesture works and that missing Web Audio is tolerated.
- [ ] Open a localized `CabinetDrawer` from "?". It covers:
  - bidding, roles and the kitty;
  - the full combo list (all 14 categories, with bomb and rocket ranking);
  - passing and leading;
  - spring and anti-spring;
  - scoring (Landlord ±2m, Farmers ∓m, ×32 cap) and the 64 × base requirement.

## Automated acceptance (MCP)

Run everything in Chromium. Browser MCP drives the local app at `http://localhost:2000`, and the committed journeys live in `e2e/fight-the-landlord.spec.ts`. No production test hooks.

**Seeding.** Copy Big Two's `page.addInitScript` approach. Install a one-shot listener on the Deal click that replaces `Math.random` with `seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296`. Restore the original after **54** draws (53 for the shuffle plus 1 for the starting seat).

**Choosing seeds.** Before writing the spec file, run a throwaway local scan (not committed) through `createLandlordHand` and `suggestAction` with the same generator. Pick three seeds:

- **Seed L.** No rival bids 3 before you. You bid 3, then follow Hint to the result.
- **Seed F.** You pass every bid. A rival becomes Landlord (no all-pass), then you follow Hint to the result.
- **Seed B.** The starting seat is 1, the Shark bids 1 and the Maniac passes: the `ddz-bid.jpg` state.

Record each seed's expected `deltas[0]` as constants in the spec file.

**Journey policy.** On your bidding turn, click 3 (seed L) or Pass (seed F). On your play turn, click Hint, then Play if cards were selected or Pass if Hint recommends passing. Wait for your turn or the result, with a bounded move count. Bots keep their normal pacing.

- [ ] **Guest as Landlord (seed L, base 5).** Start from the lobby with empty storage.
  - While bidding, only legal bids are enabled.
  - After bidding 3: the 👑 badge is on your seat and the farmer badge on both rivals, the kitty is face up, your hand has 20 cards (joker art shows if dealt), and the multiplier box reads ×6 with a 👑 chip.
  - Play to the result. The banner shows the winning side, the breakdown and a chip change of `deltas[0] × 5`.
  - After a reload, the balance equals start + change. Zero `/api/wallet/settle` requests.
- [ ] **Signed in as Farmer (seed F, base 5).** Use the existing test login.
  - The farmer badge is on your seat, the 👑 badge on the Landlord rival, the kitty is face up, and the multiplier box has no 👑 chip.
  - In Playwright, route `**/api/wallet/settle` and assert exactly one command with `game: 'fight-the-landlord'`, `delta` = expected, and one round. Check that the returned balance is adopted.
  - In the MCP run, let the request reach local D1. Compare the balance, Fight the Landlord rounds and the net-profit leaderboard entry before and after.
- [ ] **No settlement on redeal or abandonment.** Covered by the step 4 client tests, which give zero `completeRound` calls. Also confirm in the guest journey that reloading mid-hand changes no balance.
- [ ] **Phone portrait (390×844, seed L).**
  - `document.documentElement.scrollWidth <= innerWidth`.
  - For every hand card, `elementFromPoint` at the centre of its exposed strip hits that card's button, and the strip is at least 24 px wide.
  - The bidding and play bars are fully visible.
  - Take a screenshot and compare it with the Big Two phone pattern (mockup view 4): rivals in a top row, kitty and multiplier in one row, two-row hand, full-width controls.
- [ ] **Visual parity (desktop 1280×800).**
  - Seed B at your bidding turn against `ddz-bid.jpg`: face-down kitty, the Shark's "🔔 1" and the Maniac's "Pass" bubbles, ×1 with the bid chip, bid 1 disabled and bids 2 and 3 enabled, the caption, and the fanned hand with jokers on the left.
  - Seed L right after the award against `ddz-play.jpg`, checking layout parity rather than identical cards: face-up kitty, three badges, the multiplier box with chips and caption, the lead with its combo tag, the hand fan and the Pass/Hint/Play bar.
  - Attach both comparisons and the step 3 Big Two before/after pairs to the PR, and fix any material difference.
- [ ] **Locales.** Switch the locale to zh-Hant, zh-Hans and ja. In each, take screenshots of bidding and of the result. No raw message keys, no clipped labels. The lobby card shows 鬥地主, 斗地主 and 闘地主. The step 2 key-parity unit test passes.
- [ ] **Regression gates.** Run each and record the results with the MCP evidence on the PR:
  - `bun run lint`
  - `bun run format:check`
  - `bunx astro check`
  - `bun run test`
  - `bun run build`
  - `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts`
