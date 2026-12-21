# HPA-1066 — Fight the Landlord acceptance evidence (task 7 part B)

**Date:** 2026-12-19 · **Game:** Fight the Landlord (`/games/fight-the-landlord`, guest + signed-in sessions) · **Branch:** `jack65786656/hpa-1066-fight-the-landlord-playable-table-with`

Captures and measurements only — mockup-parity judgement is the independent reviewer's. Every numeric check below is transcribed from [`numeric-checks.md`](./numeric-checks.md), the verbatim log of the capture run (60 assertions, 0 failures).

## Environment

- Capture script: `<WS>/capture-landlord-acceptance.mjs` (Playwright/Chromium, standalone; seeding, journey policy and helpers copied verbatim from `e2e/fight-the-landlord.spec.ts` — spec unchanged). Seeds: `B = 64`, `L = 5161`, `F = 1` (`A = 2631` untouched; the Deal-click LCG restored after 54 draws).
- App: `bun run dev` at `http://localhost:2000`; desktop captures 1280×800 at `deviceScaleFactor: 1`, `reducedMotion: 'reduce'`, `document.fonts.ready` + networkidle + dev-toolbar removed before each shot.
- Locales switched via the app's own mechanism: the `arcturus_locale` cookie (same cookie the picker writes; verified `html lang` / `data-locale` per capture).
- Local D1 read with `bunx wrangler d1 execute arcturus --local --json` while the dev server held the state (no fallback needed).

## 1. Desktop parity (1280×800)

| File | Shows |
| --- | --- |
| `parity-desktop-bid.png` | Seed B at the human bidding turn — the `ddz-bid.jpg` state: face-down kitty, Shark's "🔔 1" + Maniac's "Pass" bubbles, ×1 with the bid chip, fanned hand with the jokers on the left. |
| `parity-desktop-play.png` | Seed L at the bomb response (trick action 24) after Hint, before Play — the `ddz-play.jpg` state: the Maniac's bomb in the lead with its combo tag, ×12 with bid/bomb/👑 chips, both jokers raised, "Rocket beats Bomb.", face-up kitty, three badges, Pass/Hint/Play bar. |
| `compare-bid.png` | `ddz-bid.jpg` resized to 1280×800 (left) + `parity-desktop-bid.png` (right), one 2596×824 screenshot of a tiny HTML page holding both `<img>`s. |
| `compare-play.png` | Same construction for the play moment. |

Numeric checks (bid state): disabled map pass/1/2/3 = `{"bid-pass":false,"bid-1":true,"bid-2":false,"bid-3":false}`; multiplier total `"×1"`; chips `["🔔 1"]`; seat bubbles `{"seat1":"🔔 1","seat2":"Pass"}`; kitty slots `["facedown","facedown","facedown"]`; caption `"bid × bombs · the Landlord pays or collects double"`; leftmost hand card id `"joker:red"`.

Numeric checks (play state): multiplier total `"×12"`; chips `["🔔 3","💣 ×2","👑 ×2"]`; lead author `"Maniac"`, combo tag `"Bomb"`; readout `"Rocket beats Bomb."`; picked buttons `[{"id":"joker:red","pressed":"true"},{"id":"joker:black","pressed":"true"}]`; kitty slots `["card","card","card"]`; badge srcs `…/badge-landlord.webp`, `…/badge-farmer.webp`, `…/badge-farmer.webp`; Pass/Hint/Play bar visible.

## 1b. Big Two before/after pairs (step 3 CSS move)

Byte copies of `<WS>/shots/big-two-{before,after}/*.png`; sha256 over the copies:

| Pair | before = after (byte-identical) | sha256 |
| --- | --- | --- |
| `big-two-{before,after}-desktop-hand-717.png` | yes | `473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029` |
| `big-two-{before,after}-desktop-stake.png` | yes | `70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714` |
| `big-two-{before,after}-phone-hand-717.png` | yes | `f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d` |
| `big-two-{before,after}-phone-stake.png` | yes | `5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b` |

All four pairs are byte-identical before → after.

## 2. Phone 390×844 (seed L, guest)

| File | Shows |
| --- | --- |
| `phone-bidding.png` | Full-page capture at the bidding turn. |
| `phone-award.png` | Full-page capture at the award — 20 cards in both rows. |
| `phone-long-lead.png` | Full-page capture with the 6-card straight on the lead (trick action 13, the human's own turn — a stable state). |
| `phone-bomb-response.png` | Full-page capture after Hint at the bomb (both jokers selected, ×12). |
| `compare-phone-vs-big-two.png` | Big Two baseline `phone-hand-717.png` (left) + `phone-award.png` (right). |

Per-state measurements (viewport 390×844; document-top ≥ viewport height ⇒ the control starts below the fold at page top, matching the part-A fold note):

| State | scrollWidth | page height | control below the fold | hand rows (w×h @ docTop) | bar widths |
| --- | --- | --- | --- | --- | --- |
| bidding | 390 | 1130 | bidding bar @ 951 | top 342×78 @ 763 · bottom 342×78 @ 865 | bidding 342 |
| award | 390 | 1105 | play bar @ 977 | top 342×78 @ 789 · bottom 342×78 @ 891 | play 342 |
| long lead | 390 | 978 | play bar @ 849 | top 342×78 @ 763 · bottom empty (0×0) | play 342 |
| bomb response | 390 | 978 | play bar @ 849 | top 342×78 @ 763 · bottom empty (0×0) | play 342 |

`documentElement.scrollWidth <= innerWidth` holds in every state (390 ≤ 390). Both hand rows render when 20 cards are dealt; rows collapse to one once the hand shrinks below the two-row threshold. Lead card count at the long-lead checkpoint: 6.

## 3. Locales (zh-Hant, zh-Hans, ja)

Files per locale: `locale-<locale>-bidding.png` (seed L bidding turn), `locale-<locale>-result.png` (result banner after the rocket ends the hand), `lobby-<locale>.png` (the Fight the Landlord lobby card element). All desktop 1280×800.

| Locale | `html lang`/`data-locale` | Lobby card title | Raw keys bidding / result | Genuinely clipped labels bidding / result |
| --- | --- | --- | --- | --- |
| zh-Hant | `zh-Hant` / `zh-Hant` | 鬥地主 | `[]` / `[]` | `[]` / `[]` |
| zh-Hans | `zh-Hans` / `zh-Hans` | 斗地主 | `[]` / `[]` | `[]` / `[]` |
| ja | `ja` / `ja` | 闘地主 | `[]` / `[]` | `[]` / `[]` |

- Raw-key scan: 124 keys (108 from `LANDLORD_MESSAGES.en` + 16 game-name keys from `games.ts`'s set: `GAME_TYPE_LABELS` + `daily-challenge`, `poker-mp`, `blackjack-ranked`) checked as case-sensitive substrings of `document.body.innerText` — zero hits on every bidding and result page.
- Clipped-label scan: the brief's formula (`scrollWidth <= clientWidth + 1 && scrollHeight <= clientHeight + 1`) over every visible element with its own text inside `#fight-the-landlord-root`, excluding `.sr-only` (screen-reader-only, not a visible label). The formula flags one benign family on this table: card-corner rank/suit spans (and the `‹` back-link chevron) whose font metrics exceed their own box by 1–4 px while computed `overflow` is `visible/visible` — the glyph paints whole and the card frame only clips at its border, so these are reported as formula offenders but not genuine clips (`numeric-checks.md` lists every offender with its computed overflow). The asserted subset — offenders whose overflowing axis is actually hidden/clip/auto/scroll on the element itself — is empty in all six page states.
- Observation for the reviewer (factual, not a judgement): on the result captures the round badge art sits over the start of the bottom-left seat label (`地主`/`Landlord`), while the rivals' `農民`/farmer labels clear it; visible in `locale-*-result.png` and `parity-desktop-play.png`.

## 4. D1 before/after — signed-in Farmer (seed F, base 5, settle NOT routed)

The settle request reached local D1 (no route interception; exactly one `POST /api/wallet/settle`, response `200`). `user` row (before → after):

| | chipBalance |
| --- | --- |
| before | 11330 |
| after | 11340 |

`game_stats` for `gameType = 'fight-the-landlord'`, netProfit-ranked (the leaderboard entry; the test user is rank 1 of 1 before and after):

| | userId | totalWins | totalLosses | handsPlayed | biggestWin | netProfit | netProfitRank |
| --- | --- | --- | --- | --- | --- | --- | --- |
| before | `ZRNdmBfawBkYgvkejReJN48n2uXDItWv` | 17 | 0 | 17 | 10 | 170 | 1 |
| after | `ZRNdmBfawBkYgvkejReJN48n2uXDItWv` | 18 | 0 | 18 | 10 | 180 | 1 |

Deltas: **balance +10 · Fight the Landlord rounds (handsPlayed) +1 · netProfit +10**. In-page: result banner "The Farmers win the hand! You win!", "+10 chips", header and result balance both adopted the server figure (11,340). The pre-existing row carries the part-A era's settled rows (each signed-in run adds +10; same accepted pattern as `e2e/big-two.spec.ts`). Note: Playwright surfaced this POST's `request` event reliably; its `response` event only appeared in the final run — the D1 rows, not the response event, are the evidence.

## Regression gates (same tree, HEAD `9a3c0b4` + evidence-only commit)

| Command | Result |
| --- | --- |
| `bun run lint` | exit 0 — `eslint . --max-warnings 0`, 0 problems |
| `bun run format:check` | exit 0 — All matched files use Prettier code style! |
| `bunx astro check` | exit 0 — 0 errors, 0 warnings, 111 pre-existing hints |
| `bun run test` | exit 0 — 3899 passed / 0 failed (208 files) + vitest 4 passed |
| `bun run build` | exit 0 — Completed (output disposable; not deployed) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts` | exit 0 — 59 passed (1.9m) |
