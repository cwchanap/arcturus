# HPA-1066 — Fight the Landlord playable table design

[HPA-1066](https://linear.app/cwchanap/issue/HPA-1066/fight-the-landlord-playable-table-with-bidding-and-chip-stakes) turns the Landlord engine from #117 (HPA-1065) into a lobby table. It uses the art from #118 (HPA-1062) and the shared hand picker, painted card slot and synth from the Big Two table in #121 (HPA-1064). Baseline: `main` at `31674684`. Keep planning and implementation in one draft PR until approved.

## Goal and scope

Guests and signed-in players open Fight the Landlord from the lobby. They choose a base stake, bid against the Shark and the Maniac, play the hand as Landlord or Farmer, settle once and deal again.

**In scope:** the route `/games/fight-the-landlord`, the pure table transitions, the browser client, synthesized sound, the rules sheet, joker faces and role badges, registration in all four locales, unit tests and one Playwright journey file.

**Non-goals:**

- No new API, D1 migration, persistence, media files or multiplayer.
- No Sort button and no Hint during bidding. The ticket and mockups show only Pass/1/2/3 while bidding and Pass/Hint/Play during play.
- Reloading mid-hand abandons the hand with no debit, as at the Big Two table. There is no mid-hand restore.
- The multiplier box shows the engine's total. It has no separate "capped" tag when bombs push past ×32.
- No missions, achievements or guest-bankroll hardening.
- No shared JavaScript table controller (see Trade-offs).

## Product and UI

References: `ddz-bid.jpg`, `ddz-play.jpg` and views 2–3 of `shedding-games-mockup.html` on the ticket. There is no Landlord phone mockup. The phone layout follows view 4, the Big Two phone view.

- **Top bar.** Back, balance, title, base-stake pill, "?" rules and the sound toggle, as at Big Two.
- **Stake board (before Deal).** Base stakes are 1, 5 and 10. Each needs 64 × base in the balance (64, 320 or 640 chips), because a Landlord at the ×32 cap loses 64 points. An unaffordable stake is disabled and shows the chips it needs. Below 64 chips, the existing out-of-chips state appears. Only guests can reset practice chips.
- **Rivals.** The Shark (seat 1) sits left and the Maniac (seat 2) right. Each has a portrait, card backs and a count that glows red at 2 or fewer cards. The seat to act is highlighted.
  - While bidding, a bubble shows each seat's latest bid ("🔔 2") or "Pass", taken from `bidHistory`.
  - During play, a Pass bubble lasts until that seat acts again or the trick clears (Big Two's rule).
- **Role badges.** After the Landlord is chosen, every seat shows a badge, your own included: `badge-landlord.webp` for the Landlord and `badge-farmer.webp` for a Farmer. Each badge has a text label.
- **Kitty.** Three card slots at the top. They are face down while bidding and after an all-pass. They are face up (`revealedKitty`) from the moment the Landlord is chosen until the result.
- **Multiplier box.** Hidden until the first positive bid. It always shows **your** multiplier: the factor applied to the base stake for your seat.

  | Phase | Total | Chips |
  | --- | --- | --- |
  | Bidding | `highBid` | 🔔 bid |
  | Playing | `multiplier × (you are Landlord ? 2 : 1)` | 🔔 bid, 💣 ×2ⁿ (n = `bombCount`, shown when n > 0), 👑 ×2 (only when you are Landlord) |
  | Result | `result.finalMultiplier × (you are Landlord ? 2 : 1)` | as Playing, plus 🌸 ×2 for a spring or anti-spring |

  The total always comes from engine fields and is never multiplied out from the chips. For example, ×12 is bid 3 × one bomb ×2 × Landlord ×2. The caption reads "bid × bombs × Landlord (pays or collects from both Farmers)".
- **Centre.** The play to beat, with its author and combo tag, and a prompt for the next lead when the trick clears. A bomb or rocket adds a one-shot CSS burst on the lead. The burst is skipped under `prefers-reduced-motion`.
- **Hand.** Up to 20 cards, strongest first (jokers left, as in the mockup), which is the reverse of the engine's canonical order. Selection uses `createHandPicker(cardId)` from `src/lib/shedding/hand-picker.ts`. Each card is a button with `aria-pressed`. Rival cards and the hidden kitty never reach the DOM.
- **Bidding bar.** While bidding, Pass, 1, 2 and 3 replace the play buttons. A button is enabled only on your turn and only when `analyzeTurn(view).bids` includes it, so bids at or below the current high bid are disabled. Caption: "Highest bid becomes Landlord and takes the kitty · bid 3 ends bidding".
- **Play bar.** As at Big Two:
  - Pass is disabled when you lead.
  - Hint selects `suggestAction(view, 'hint')`'s cards, or recommends passing, without playing anything.
  - Play is enabled only when the selected cards are a legal play.
  - The readout shows "Rocket beats Bomb" or the localized engine rejection.
- **All passed.** The readout says everyone passed. After about 1.2 s, a new deal starts at the same locked stake. Nothing settles.
- **Result.** The existing banner pattern shows:
  - who won (Landlord or Farmers) and whether you won;
  - the multiplier breakdown and remaining card counts;
  - your signed chip change and the new balance;
  - a New Hand button.

  A qualifying win triggers the big-win celebration.
- **Phone (≤ 700 px, portrait).**
  - Rivals sit in a compact top row with badges and counts. The kitty and multiplier box share one row, with the lead in the centre.
  - With more than 10 cards, the hand overlaps in two rows. Every card keeps its corner index visible and at least 24 px of exposed width to tap.
  - Bidding and play controls are full width.
  - No horizontal overflow at 360–390 px.

## Architecture

The layout mirrors `src/lib/big-two/`. Each file has one job, and none touches rules the engine already owns.

| File | Responsibility |
| --- | --- |
| `src/lib/fight-the-landlord/table.ts` | Pure table transitions plus `multiplierBreakdown`. No DOM, timers, storage or wallet calls. |
| `src/lib/fight-the-landlord/client.ts` | `createLandlordClient(deps)` / `initLandlordClient()`: rendering, selection, bot and redeal pacing, sound, settlement wiring. |
| `src/lib/fight-the-landlord/sound.ts` | `createLandlordSound` recipes on `src/lib/sound/synth.ts`. |
| `src/lib/i18n/messages/fight-the-landlord.ts` | Table strings in en, zh-Hant, zh-Hans and ja. |
| `src/pages/games/fight-the-landlord.astro` | Composes `CasinoLayout`, `createPublicGameSession`, `PaintedCardSlot` (hand, lead, kitty) and `CabinetDrawer` (rules). Only the page-specific grid is scoped here. |
| `src/styles/shedding-table.css` | Shared table component styles moved out of `big-two.astro`. |

### Table transitions (`table.ts`)

- `STAKES = [1, 5, 10] as const`. `stakeError(stake, balance)` returns `'invalid-stake'`, `'insufficient-balance'` (when `balance < 64 * stake`) or `null`. The stake board and the final Deal check both use it.
- `TableSession` has three phases: `selecting`, `playing` and `finished`, and every phase carries `balance`.
  - In `playing`, `hand: LandlordHandState` can be in `bidding`, `playing` or `all-passed`.
  - `finished` keeps the result state and `netDelta`.
- `deal(session, rng)` locks the stake and calls `createLandlordHand(rng)`. The balance does not change.
- `act(session, seat, action)` delegates to `applyAction`.
  - A rejection leaves the session unchanged.
  - Moving into `all-passed` succeeds with `settlement: null`.
  - Only the move into `result` returns `{ netDelta: result.deltas[0] * stake, balance }`, and it happens once. A finished session rejects further actions.
- `redeal(session, rng)` works only on an `all-passed` hand. It calls `createLandlordHand(rng, hand.dealNumber + 1)`, keeps the stake and balance, and never settles.
- `newHand` and `adoptBalance` behave exactly as at Big Two.
- `multiplierBreakdown(view)` returns `{ total, bid, bombFactor, landlordFactor, springFactor } | null` from seat 0's view, using the rules in the table above. It returns `null` while bidding with no positive bid and after an all-pass.

### Settlement and celebration

The engine's `scoreRound` gives the Landlord ±2m points and each Farmer ∓m, where m is the capped final multiplier.

| Your role | Outcome | `deltas[0]` | Chips at base 5 |
| --- | --- | --- | --- |
| Landlord | win | +2m | +10m |
| Landlord | loss | −2m | −10m |
| Farmer | win | +m | +5m |
| Farmer | loss | −m | −5m |

- The client commits the finished state first, then calls `celebrateWin` (wins only) and then `completeRound(netDelta, balance)` once, through `createPublicGameSettlementController({ gameKey: 'fight-the-landlord', … })`.
- An all-pass redeal and an abandoned hand call nothing.
- Guest chips persist under `fight-the-landlord-bankroll:anonymous`.
- Recovery, retry, balance adoption, back/forward-cache balance refresh and the guest reset follow the Big Two client.
- Celebration reuses `WIN_TIER_MULTIPLES.points` (big at 30, huge at 60) with `win: netDelta, stake: base`. For example, a Landlord spring with bid 3 and two bombs is m = 24 and pays +48 points, which counts as a big win. The ordinary win cue plays only when `celebrateWin` returns `null`.

### Client behaviour (`client.ts`)

- The client takes the same injectable dependencies as Big Two: `createSettlement`, `schedule`, `cancel`, `random`, `sound` and `celebrate`.
- **Bots.** The Shark uses the `tight-aggressive` profile and the Maniac `loose-aggressive`. Your Hint uses `'hint'`. Each bot turn gets one 450 ms timeout, in bidding and in play. The callback first checks that the hand object is still the one it captured and that the phase is still active. It is cleared on finish, reset and `pagehide`.
- **All-pass redeal.** It uses one guarded timeout with the same reference check. Rendering alone never schedules a turn, settles or plays a sound.
- **Joker faces.** The client renders a joker by passing `{ rank: 'JOKER', suit: 'joker-red' | 'joker-black' }` to `setSlotState`. `painted-cards.css` gains joker rules:
  - `--court-art` is set from `joker-red.webp` or `joker-black.webp`;
  - `JOKER` joins the court-art selector;
  - the small suit glyph is hidden;
  - the corner shows a vertical red or black "JOKER".

  `setSlotState` itself does not change.
- **Sound.** Recipes are `deal`, `play`, `pass`, `bomb`, `rocket`, `win` and `lose`. A positive bid plays `play` and a bid pass plays `pass`. A bomb or rocket plays its own cue instead of `play`. The table button is bound with `bindSoundToggle`.

### Registration

- `src/lib/game-stats/constants.ts`: `'fight-the-landlord'`, label "Fight the Landlord", icon 👑. The wallet already validates games through `isValidGameType`, so settlement, stats and leaderboards need no other change.
- `src/lib/i18n/messages/games.ts`: 鬥地主 (zh-Hant), 斗地主 (zh-Hans), 闘地主 (ja).
- Lobby card in `src/pages/index.astro`: `cover-fight-the-landlord.webp`, `minBet: 1`.
- Table messages use exhaustive `Record<LandlordRejection, …>` and `Record<LandlordComboCategory, …>` maps. Rival names reuse the Poker translator's `rivalShark` and `rivalManiac`.

## Trade-offs

- **The client copies Big Two's wiring instead of extracting a shared controller.** About 150 lines of settlement, back/forward-cache and guest-reset glue are repeated. Extracting them would mean redesigning Big Two's single 680-line client closure and its 2,700-line test suite, which expands this ticket's risk.

  > `ponytail:` extract a shared shedding-table controller when a third shedding table lands, or when a fix has to be made in both clients.
- **Shared CSS is extracted.** Both tables render the same seats, stake board, hand fan, lead, readout, buttons, result and phone hand. Moving those rules (renaming `bt-` to `shed-`) avoids about 600 duplicated lines. Big Two before/after screenshots check the move is pixel-safe, so the risk is visual, not logic.
- **Jokers are CSS-only.** The joker art matches the court art's 256×384 format, so a CSS selector does the work and the shared slot renderer stays unchanged.

## Acceptance

The [implementation plan](../plans/2026-12-19-hpa-1066-fight-the-landlord-table.md) lists the automated checks, all run through browser MCP and Playwright in Chromium:

- seeded guest (Landlord) and signed-in (Farmer) hands from the lobby;
- exactly one settlement with the role-correct amount, and none on redeal or abandonment;
- the kitty, role badges and multiplier at each phase;
- mockup parity on desktop and screenshots of the 390×844 phone layout;
- all four locales;
- Big Two visual and test regression.

None of these checks has run yet.
