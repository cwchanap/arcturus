# HPA-1066 — Fight the Landlord playable table implementation plan

This plan follows the [design](../specs/2026-12-19-hpa-1066-fight-the-landlord-table-design.md) and the [Linear ticket](https://linear.app/cwchanap/issue/HPA-1066/fight-the-landlord-playable-table-with-bidding-and-chip-stakes), against baseline `main` at `31674684`. All work stays in this one draft PR. Each numbered step is a reviewable commit with passing tests, and no commit leaves a dead lobby link. The priorities, in order:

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
- [ ] Verify: `bun test src/lib/fight-the-landlord/table.test.ts`.

## 2. Registration and localization (no lobby card yet)

- [ ] Add `'fight-the-landlord'` to `GAME_TYPES`, `GAME_TYPE_LABELS` ("Fight the Landlord") and `GAME_TYPE_ICONS` (👑).
- [ ] Add the display names to `src/lib/i18n/messages/games.ts`: 鬥地主 (zh-Hant), 斗地主 (zh-Hans) and 闘地主 (ja).
- [ ] Update `src/lib/game-stats/game-stats.test.ts`: the game count goes from 12 to 13, and add membership and validation tests. `e2e/profile-statistics.spec.ts` already reads the canonical list.
- [ ] Create `src/lib/i18n/messages/fight-the-landlord.ts` with en, zh-Hant, zh-Hans and ja strings for:
  - controls, bids and bubbles, badges, kitty labels;
  - the three multiplier captions (bidding, you are Landlord, you are a Farmer);
  - readouts, the all-passed notice, the result and the rules;
  - out-of-chips, recovery and accessibility text;
  - card names, including both jokers.

  Use exhaustive `Record<LandlordRejection, …>` and `Record<LandlordComboCategory, …>` key maps. Mirror `src/lib/i18n/messages/big-two.test.ts` in a new `fight-the-landlord.test.ts` that checks key parity across locales, that both maps are complete, and that amounts format per locale.
- [ ] Verify: `bun test src/lib/game-stats src/lib/i18n/messages/fight-the-landlord.test.ts`.

## 3. Shared shedding-table CSS (Big Two must not change)

- [ ] Move only the identical components from `big-two.astro`'s `<style>` into `src/styles/shedding-table.css`: seats, portraits, card backs and counts, bubbles, pills, stake board, readout, action buttons, result banner, guest reset and sound toggle. Rename `bt-` to `shed-` in `big-two.astro`, `src/lib/big-two/client.ts`, its tests and the e2e selectors.
- [ ] Leave Big Two's grid, seat positions, lead band (`.bt-lead-cards`) and hand fan (`.big-two-card + .big-two-card`, including the phone step) scoped in `big-two.astro`.
- [ ] Remove the `:global(...)` wrappers from the moved rules. Import the sheets in the order `table-cabinet.css` → `shedding-table.css` → `painted-cards.css`. Moved rules lose the scoped `[data-astro-cid-*]` specificity. Where a rule relied on it to beat `table-cabinet.css` (the pills over `.tc-top { display: none }`, documented in `big-two.astro`), add an explicit `.shed-table` parent selector and put the `shed-table` class on the Big Two root.
- [ ] Update `src/lib/i18n/messages/big-two.test.ts`. It reads `big-two.astro` as source text and asserts literal `.bt-*` rules. Point the moved-rule assertions at `src/styles/shedding-table.css` with `shed-` names, and keep the scoped-rule assertions on `big-two.astro`.
- [ ] Re-capture the four baseline shots through browser MCP. Require no visible difference in size, position, art or legibility.
- [ ] Verify: `bun test src/lib/big-two src/lib/i18n/messages/big-two.test.ts` and `bunx playwright test e2e/big-two.spec.ts`.

## 4. Jokers and sound (before the client imports them)

- [ ] Change `src/lib/card-format.ts`: add `'joker-red': ''` and `'joker-black': ''` to `SUIT_SYMBOLS` and `'joker-red'` to `RED_SUITS`. In `card-format.test.ts`, update the exact-map assertion. Add tests that `isRedSuit('joker-red')` is true, that `isRedSuit('joker-black')` is false and that both `getSuitSymbol` values are `''`.
- [ ] Add the joker rules from the design to `src/styles/painted-cards.css`.
- [ ] Write `src/lib/fight-the-landlord/sound.ts` with the seven synthesized recipes (no audio files) and the `landlordSound` singleton. Write `sound.test.ts` mirroring Big Two's, covering the gesture unlock and tolerating missing Web Audio.
- [ ] Verify: `bun test src/lib/card-format.test.ts src/lib/fight-the-landlord/sound.test.ts`.

## 5. Page, client, settlement and lobby card

- [ ] Compose `src/pages/games/fight-the-landlord.astro` with the `shed-table` root class:
  - `CasinoLayout`, public session metadata, the top bar and the stake board;
  - the two rival seats with bubbles and badges, the kitty (three `PaintedCardSlot`s) and the multiplier box with its caption;
  - the lead band with combo tag and burst hook. It pre-renders 20 `PaintedCardSlot`s in an overlapping layout whose step shrinks above 5 cards.
  - the hand: 20 `PaintedCardSlot` buttons in two explicit row containers, with a phone row gap that clears the 22 px lift;
  - the bidding bar, the play bar, the readout, the result banner, and the existing recovery and guest-reset controls.

  Expose stable `data-testid`s and `fight-the-landlord-*` ids, plus accessible pressed and disabled states. Keep the grid, seat positions, lead and hand layout in scoped CSS.
- [ ] Write `src/lib/fight-the-landlord/client.ts` with `createLandlordClient(deps)`, `initLandlordClient()`, `toSlotCard(card: LandlordCard): CardData` and the single `scheduleNextStep()`. Then write `client.test.ts` (happy-dom, as in Big Two). Test:
  - **Card mapping:** `toSlotCard` gives J/Q/K/A display ranks for ordinary cards and `JOKER` with `joker-red`/`joker-black` for the jokers.
  - **Bidding:** the enabled bids equal `analyzeTurn(view).bids` on your turn and none otherwise; bubbles come from `bidHistory`; hand buttons stay disabled during bidding, after an all-pass and at the result; your bid replaces the bidding bar with the play bar after the award.
  - **Kitty and badges:** the kitty is face down before the award and face up after, through the result; badges show the correct role on all three seats, yours included; no badges while bidding or after an all-pass.
  - **Multiplier box:** shows the `multiplierBreakdown` text and the right caption for bidding, Landlord and Farmer.
  - **Lead:** a scripted 12-card straight and a 20-card pair run show exactly that many visible slots, with the rest hidden.
  - **Hand and actions:** strongest-first order across both rows; Hint selects without playing; Pass is disabled when you lead; invalid selections give rejection feedback; selections are cleared after your actions and redeals.
  - **Scheduling:** `scheduleNextStep()` arms one timeout per bot turn in both phases and one 1.2 s redeal after an all-pass; it arms none on your turn; a stale callback after a redeal or New Hand does nothing; timers are cleared on finish and on `pagehide`.
  - **Back/forward cache:** `pagehide` followed by a persisted `pageshow` re-arms exactly one timer, both during a bot's bidding turn and during the all-pass pause. The all-pass case then redeals. A guest bankroll that no longer covers the stake drops a bidding hand back to selection.
  - **Bomb and rocket:** a bomb or rocket transition plays its cue (not `play`) and sets the burst attribute once. A re-render or a card toggle does not set it again.
  - **All-pass:** the notice shows, the stake stays locked, and `completeRound` is never called.
  - **Settle once (spy on `completeRound`):** a hand finished by you, finished by a bot, a repeated Play click, an obsolete timer and a re-render each give exactly one call with `deltas[0] * stake` and the post-hand balance. Abandonment gives zero calls. Deal is blocked while the controller is blocked, and the client adopts the authoritative balance.
  - **Celebration:** `celebrate` is called once with `WIN_TIER_MULTIPLES.points`; the win cue plays only when it returns `null`; a loss plays the loss cue.
  - **Guest and wallet glue:** guest bankroll persistence, the guest reset only between hands, the back/forward-cache balance refresh, and the table sound button bound once with `bindSoundToggle`.
- [ ] Add the lobby card to `src/pages/index.astro` with `cover-fight-the-landlord.webp` and `minBet: 1`. It lands here, so no earlier commit links to a missing page.
- [ ] Add a Fight the Landlord row to the guest route/reset table in `e2e/public-single-player-games.spec.ts`. Use 63 chips to trigger the out-of-chips state, then check the reset restores practice chips and survives a reload.
- [ ] Verify: `bun test src/lib/fight-the-landlord && bunx astro check`.

## 6. Rules sheet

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

- **Seed L.** No rival bids 3 before you. You bid 3, then follow Hint to the result. The journey must include at least one lead of 6 or more cards.
- **Seed F.** You pass every bid. A rival becomes Landlord (no all-pass), then you follow Hint to the result.
- **Seed B.** The starting seat is 1, the Shark bids 1 and the Maniac passes: the `ddz-bid.jpg` state.

Record each seed's expected `deltas[0]` as constants in the spec file.

**Journey policy.** On your bidding turn, click 3 (seed L) or Pass (seed F). On your play turn, click Hint, then Play if cards were selected or Pass if Hint recommends passing. Wait for your turn or the result, with a bounded move count. Bots keep their normal pacing.

- [ ] **Guest as Landlord (seed L, base 5).** Start from the lobby with empty storage.
  - While bidding, only legal bids are enabled and the hand cards are disabled.
  - After bidding 3: the 👑 badge is on your seat and the farmer badge on both rivals, the kitty is face up, your hand has 20 cards (joker art shows if dealt), and the multiplier box reads ×6 with a 👑 chip and the Landlord caption.
  - When the 6+ card lead appears, every lead card is visible and the lead band's `scrollWidth <= clientWidth`.
  - Play to the result. The banner shows the winning side, the breakdown and a chip change of `deltas[0] × 5`.
  - After a reload, the balance equals start + change. Zero `/api/wallet/settle` requests.
- [ ] **Signed in as Farmer (seed F, base 5).** Use the existing test login.
  - The farmer badge is on your seat, the 👑 badge on the Landlord rival, the kitty is face up, and the multiplier box has no 👑 chip and shows the Farmer caption.
  - In Playwright, route `**/api/wallet/settle` and assert exactly one command with `game: 'fight-the-landlord'`, `delta` = expected, and one round. Check that the returned balance is adopted.
  - In the MCP run, let the request reach local D1. Compare the balance, Fight the Landlord rounds and the net-profit leaderboard entry before and after.
- [ ] **No settlement on redeal or abandonment.** Covered by the step 5 client tests, which give zero `completeRound` calls. Also confirm in the guest journey that reloading mid-hand changes no balance.
- [ ] **Phone portrait (390×844, seed L).**
  - `document.documentElement.scrollWidth <= innerWidth`, including while the 6+ card lead is shown.
  - With 20 cards, both hand rows are visible. For every card, `elementFromPoint` at the centre of its exposed strip hits that card's button, and the strip is at least 24 px wide.
  - With a bottom-row card lifted, `elementFromPoint` at each top-row card's corner index still hits that top-row card.
  - The bidding and play bars are fully visible.
  - Take a screenshot and compare it with the Big Two phone pattern (mockup view 4): rivals in a top row, kitty and multiplier in one row, two-row hand, full-width controls.
- [ ] **Visual parity (desktop 1280×800).**
  - Seed B at your bidding turn against `ddz-bid.jpg`: face-down kitty, the Shark's "🔔 1" and the Maniac's "Pass" bubbles, ×1 with the bid chip, bid 1 disabled and bids 2 and 3 enabled, the caption, and the fanned hand with jokers on the left.
  - Seed L right after the award against `ddz-play.jpg`, checking layout parity rather than identical cards: face-up kitty, three badges, the multiplier box with chips and caption, the lead with its combo tag, the hand fan, the red/black joker corners and the Pass/Hint/Play bar.
  - Attach both comparisons and the step 3 Big Two before/after pairs to the PR, and fix any material difference.
- [ ] **Locales.** Switch the locale to zh-Hant, zh-Hans and ja. In each, take screenshots of bidding and of the result. No raw message keys, no clipped labels. The lobby card shows 鬥地主, 斗地主 and 闘地主. The step 2 key-parity unit test passes.
- [ ] **Regression gates.** Run each and record the results with the MCP evidence on the PR:
  - `bun run lint`
  - `bun run format:check`
  - `bunx astro check`
  - `bun run test`
  - `bun run build`
  - `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts`
