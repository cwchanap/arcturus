# HPA-1064 — Big Two playable table design

[HPA-1064](https://linear.app/cwchanap/issue/HPA-1064/big-two-playable-table-with-chip-stakes) builds on the engine in #116 and art in #118 at `2cf7aa68`. The Landlord engine shipped in #117. Its follow-up table HPA-1066 will reuse the picker, painted cards and synth. Keep planning and implementation in this draft PR until approved.

## Goal and scope

Guests and signed-in players can launch Hong Kong Big Two from the lobby, choose chips per point, play against three rivals and start another hand after settlement. Reuse the existing engine, art, wallet and stats. No new API, persistence, media files, multiplayer or Landlord route.

## Product and UI

Use HPA-1064's `bigtwo-desk.jpg`, `bigtwo-phone.jpg` and `shedding-games-mockup.html` as visual references. Open fresh Linear links before implementation and compare the rendered table with them through browser MCP.

- **Desktop.** Match Poker's felt and brass. Show the Shark, Maniac and Rock with portraits, card backs and remaining counts. Highlight the active seat. Counts glow red at three or fewer cards. Keep a Pass bubble until that seat next acts or the trick resets. Show the current play, author and combo in the centre. Prompt the next leader when the trick clears.
- **Top bar.** Show balance, suit order ♦ < ♣ < ♥ < ♠, chips per point, rules and site mute. Explain maximum loss and disable unaffordable stakes before Deal. The rules sheet covers opening 3♦, suit and combo rankings, passing and scoring.
- **Hand.** Fan the 13 rank-sorted cards with exposed corner indices. Tapping or pressing a card button lifts it in place and toggles `aria-pressed`. Keep rival card identities out of the DOM.
- **Actions.** Enable Play only for valid picks on the human turn. Show a localized explanation such as “Full House beats Straight” or the engine rejection. Disable Pass on lead and outside the human turn. Hint selects a suggestion or recommends passing without committing a move. Sort switches between rank and combo order.
- **Pacing and results.** Allow 350–600 ms per rival action and unlimited human time. Preserve the final lead, show one result banner with winner, remaining counts, signed chip changes and balance. Offer New Hand when settlement permits it.
- **Phone.** Place rivals in a compact top row with the lead and readout centrally, overlapping tappable cards and full-width controls below. Avoid horizontal overflow at 360–390 px. Respect reduced motion and communicate state without relying on color or sound alone.

## Table state and browser responsibilities

`src/lib/big-two/table.ts` owns the small, pure transition layer. It has no DOM, timers or wallet calls.

- Model stake selection, active hand and finished result as distinct phases. Carry the balance through each phase. Lock the chosen stake at Deal. `STAKES = [1, 5, 10, 25] as const` and `stakeError(stake, balance)` govern both the options and the final Deal check. Use a null balance for an unavailable account.
- `deal(session, rng)` validates the selection, calls `createBigTwoHand(rng)` and leaves the balance unchanged. Refreshing mid-hand abandons it without a debit.
- `act(session, seat, action)` only accepts an active hand. Delegate to `applyAction` and leave the session unchanged on rejection. Only the transition into finished returns a new settlement amount and post-hand balance. Keep the final lead and result for display. Further actions cannot finish that session again.
- The engine owns turns, opening 3♦, combinations, trick resets, winner and point deltas. The human is seat 0. Seats 1–3 are Shark (`tight-aggressive`), Maniac (`loose-aggressive`) and Rock (`tight-passive`).

`src/lib/big-two/client.ts` renders the human `viewFor(hand, 0)` and terminal result, manages selection and sort, and wires the settlement controller. Use `checkAction` for live feedback and `analyzeTurn` for available actions. Pass only the acting seat's view to `suggestAction`, including the human's `hint` profile. Apply actions against the current session even if the control was previously enabled.

Schedule one bot timeout after a successful transition into a bot turn. Capture the immutable hand object. If the phase is no longer active or the hand reference has changed when the callback runs, return immediately. Every successful move replaces that object. Clear the timeout on reset, finish and pagehide. Rendering alone never schedules a turn, submits a settlement or plays a sound.

## Hand order and selection

Rank order is already the order of `viewFor(hand, 0).hand`. For combo order, export `decompose(combos, handSize)` from `big-two/bots.ts` beside `costTable`. Use the full canonical `listCombos(hand)` result, including singles. The legal responses to the current trick alone cannot cover the hand.

Start with all bits set and walk the existing minimum-play costs backwards. In stable engine order take the first entry whose mask is wholly present (`(mask & entry.mask) === entry.mask`) and satisfies `cost[mask & ~entry.mask] + 1 === cost[mask]`. Emit that group and clear its bits until empty. The containment check prevents reusing a card. Flatten only for display. This shares Hint's optimization objective while allowing Hint to choose a different legal or tactical play.

Keep `src/lib/shedding/hand-picker.ts` independent of game rules. Hold a `Set<string>` of selections using caller-supplied `id(card)` and an ordered card list. Support toggle, replace from Hint, clear, reconcile and read selected cards in display order. Use rank and suit for Big Two IDs. Sort preserves picks, successful human actions and new deals clear them. Landlord can supply its own card identity without changing `Card`.

## Stake, settlement and celebrations

The balance must cover `39 * stake` (39, 195, 390 or 975 chips). A loser can owe 39 points and a winner can gain 117. Compute `netDelta = result.deltas[0] * stake` and `localBalance = balance + netDelta` once. For remaining counts [0, 13, 10, 5] the deltas are [64, −39, −20, −5], so seat 0 gains 320 chips at stake 5.

- The page uses `createPublicGameSession`. Pass through `balanceAvailableValue` as `data-balance-available`. The shared controller reads only the initial balance and can receive a fallback of 1,000. Add a Big Two guard for signed-in users when availability is false. Show a localized balance-unavailable message and disable Deal until an account balance is available. Guests use the controller's local starting balance as usual.
- In the client, commit the finished state before calling `createPublicGameSettlementController`'s `completeRound(netDelta, localBalance)` once. Use its existing blocked state, balance adoption, retry and reset callbacks. Revalidate affordability after adoption. Guests persist to `big-two-bankroll:anonymous` and can reset practice chips in safe phases via the existing control. Signed-in play uses the existing wallet, stats and leaderboard path.
- Add `points: { big: 30, huge: 60 }` to `WIN_TIER_MULTIPLES`. Keep HPA-1064's requested `celebrateWin` entry point by allowing an optional threshold pair in its options, defaulting to the existing stake thresholds. Forward it to `winTier`. Pass the positive chip win, chips per point and `WIN_TIER_MULTIPLES.points`. Comparing chips to 30 or 60 times the unit is equivalent to comparing points to 30 or 60, and the overlay displays chips. Play the ordinary win sound only below the big threshold, since tiered wins have their own audio. Poker's big-blind path stays unchanged.

In a planning check of 2,000 seeded deals (seed 1064, Hint against the three listed profiles, consecutive draws from `seed = (1664525 * seed + 1013904223) >>> 0` divided by 2³²), largest-first grouping with weaker ties used extra plays on 535 hands. Default 5/20 multiples celebrated 536 of 579 wins. The proposed 30/60 point tiers celebrated 77, including five huge wins. These are presentation defaults, independent of payouts.

## Shared presentation

- Move painted frame, back, suit, court and detail rules from `src/styles/poker.css` to opt-in painted-card CSS. Reuse the detailed slot markup from `PokerCardContainer.astro` for the hand and lead. Keep Poker's seat layout, player sizing, highlights, skin variables and cascade order intact.
- In `src/lib/card-slot-utils.ts`, let `setSlotState` set `data-card-rank` and `data-card-suit` on the slot for a visible face and remove both in every other state. Map Big Two ranks 11–14 to J/Q/K/A at the display boundary. Remove the duplicate writes and art cleanup from `PokerUIRenderer`, retaining its accessible names and roles.
- Extract the lazy Web Audio context, unlock, tone/noise playback and mute checks from `poker/sound.ts` to `src/lib/sound/synth.ts`. Keep Poker's wrapper, singleton, recipes and volume. Big Two owns deal, play, pass, win and lose recipes. Respect the live site mute setting and tolerate unavailable audio.

## Registration and localization

Register `big-two` in `src/lib/game-stats/constants.ts` (type, label, icon), `src/lib/i18n/messages/games.ts` (display names) and `src/pages/index.astro` (lobby card with `cover-big-two.webp` and minimum unit stake 1). Put table text in `src/lib/i18n/messages/big-two.ts` for en, zh-Hant 鋤大D, zh-Hans 锄大地 and ja. Map `BigTwoRejection` and `BigTwoComboCategory` separately with exhaustive `Record<…, MessageKey<typeof BIG_TWO_MESSAGES>>` types. Include controls, amounts, rules, rival labels, result, recovery and accessibility text.

## Acceptance

The [implementation plan](../plans/2026-12-14-hpa-1064-big-two-table.md) covers automated guest and signed-in hands, single settlement, stats and leaderboard updates, four locales, mockup comparisons at both viewport sizes and Poker regression checks. Browser MCP drives acceptance in Chromium. These are implementation checks and have not yet run.
