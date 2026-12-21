# HPA-1066 — Fight the Landlord acceptance evidence (task 7 part B + fix wave)

**Date:** 2026-12-19 (refreshed after the fix wave) · **Game:** Fight the Landlord (`/games/fight-the-landlord`, guest + signed-in sessions) · **Branch:** `jack65786656/hpa-1066-fight-the-landlord-playable-table-with`

Captures and measurements only — mockup-parity judgement is the independent reviewer's. Every numeric check below is transcribed from [`numeric-checks.md`](./numeric-checks.md), the verbatim log of the final capture run (**96 assertions, 0 failures**).

## Environment

- Capture script: `<WS>/capture-landlord-acceptance.mjs` (Playwright/Chromium standalone, run with `bun`; seeding, journey policy and helpers copied verbatim from `e2e/fight-the-landlord.spec.ts` — the committed spec carries the M3 badge non-intersection assertion and the M1 fan-clears-seat assertion). Seeds: `B = 64`, `L = 5161`, `F = 1` (`A = 2631` untouched; the Deal-click LCG restored after 54 draws).
- App: `bun run dev` at `http://localhost:2000`; desktop captures 1280×800 at `deviceScaleFactor: 1`, `reducedMotion: 'reduce'`, `document.fonts.ready` + networkidle + dev-toolbar removed before each shot.
- Locales switched via the app's own mechanism: the `arcturus_locale` cookie (same cookie the picker writes; verified `html lang` / `data-locale` per capture).

## 1. Desktop parity (1280×800) — fix wave M1/M4/M5 proofs

| File | Shows |
| --- | --- |
| `parity-desktop-bid.png` | Seed B at the human bidding turn — the `ddz-bid.jpg` state: face-down kitty top-centre, Shark's "🔔 1" + Maniac's "Pass" bubbles, ×1 with the bid chip top-right, slim empty lead band, fanned 17-card single-row hand with the jokers on the left, full card opacity. |
| `parity-desktop-play.png` | Seed L at the bomb response (trick action 24) after Hint, before Play — the `ddz-play.jpg` state: the Maniac's bomb in the lead with its combo tag, ×12 with bid/bomb/👑 chips, both jokers raised, "Rocket beats Bomb.", face-up kitty, three badges, Pass/Hint/Play bar. |
| `parity-desktop-award.png` (new) | Seed L at the award: 20-card single-row fan (jokers left) starting right of the your-seat plate, face-up kitty top-centre, three badges (Landlord + two Farmers), ×6 (bid 3 × Landlord 2). |
| `compare-bid.png` | `ddz-bid.jpg` resized to 1280×800 (left) + `parity-desktop-bid.png` (right). |
| `compare-play.png` | Same construction for the play moment. |

Numeric checks (bid state): disabled map pass/1/2/3 = `{"bid-pass":false,"bid-1":true,"bid-2":false,"bid-3":false}`; multiplier total `"×1"`; chips `["🔔 1"]`; seat bubbles `{"seat1":"🔔 1","seat2":"Pass"}`; kitty slots `["facedown","facedown","facedown"]`; **bidding caption `"Highest bid becomes Landlord and takes the kitty · bid 3 ends bidding"`** (this check now reads `#fight-the-landlord-bidding-caption`'s own text — an earlier run read the multiplier caption while claiming the bidding caption); leftmost hand card id `"joker:red"`; disabled card opacity `1`.

Numeric checks (play state): multiplier total `"×12"`; chips `["🔔 3","💣 ×2","👑 ×2"]`; lead author `"Maniac"`, combo tag `"Bomb"`; readout `"Rocket beats Bomb."`; picked joker buttons both `aria-pressed="true"`; kitty slots `["card","card","card"]`; badge srcs `…/badge-landlord.webp`, `…/badge-farmer.webp`, `…/badge-farmer.webp`; Pass/Hint/Play bar visible.

**M1 fold checks (the contract: everything inside 1280×800, no scroll):**

| State | scrollHeight | controls fully in view | hand |
| --- | --- | --- | --- |
| Seed B bidding (17 cards) | 800 ≤ 800 | bidding bar bottom 676 ≤ 800 · bidding caption bottom 664 ≤ 800 | one visual row (both row containers at y 503) |
| Seed L award (20 cards) | 800 ≤ 800 | play bar bottom 758 ≤ 800 | one visual row (both row containers at y 556) · fan starts at x 223.8 ≥ seat plate right 209.7 (gap 14.1 px, overlap step 44.1 px) |

`scrollWidth ≤ innerWidth` (1280) in both states; `parity-desktop-award.png` is the visual proof of the 20-card fan + badge clearance. The fix wave achieved the fold by cancelling the shared cabinet's bottom margin and tightening the page's own stage gaps/interior padding (`src/styles/table-cabinet.css` untouched).

**M3 badge non-intersection (desktop):** at the award and play checkpoints the badge art box and badge label box intersect NO seat name/status text box (0-area) on seats 0/1/2 — offenders `[]` (assertion also committed to `e2e/fight-the-landlord.spec.ts` as `expectBadgesClearOfSeatText`, demonstrated RED → GREEN by reverting the fix CSS: the pre-fix absolute badge covered "To play" by 330.0 px²).

## 1b. Big Two before/after pairs (step 3 CSS move — unchanged from part B)

Byte copies of `<WS>/shots/big-two-{before,after}/*.png`; sha256 over the copies:

| Pair | before = after (byte-identical) | sha256 |
| --- | --- | --- |
| `big-two-{before,after}-desktop-hand-717.png` | yes | `473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029` |
| `big-two-{before,after}-desktop-stake.png` | yes | `70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714` |
| `big-two-{before,after}-phone-hand-717.png` | yes | `f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d` |
| `big-two-{before,after}-phone-stake.png` | yes | `5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b` |

## 1c. Big Two before vs after2 — fix wave M5 re-proof (0 px)

`node`-captured `shots/big-two-after2/` at the same 10,000-chip baseline as `big-two-before/` (the first after2 attempt showed only the header balance digits: the test user's balance had drifted 10,000 → 11,485 through later e2e settles; the balance was walked back to 10,000 and re-captured). Per-pixel diff, tolerance 0, computed in-process (sharp) and with `pixel-diff.mjs`:

| Pair | differing pixels |
| --- | --- |
| `desktop-hand-717.png` | **0 of 1,024,000** |
| `desktop-stake.png` | **0 of 1,024,000** |
| `phone-hand-717.png` | **0 of 329,160** |
| `phone-stake.png` | **0 of 329,160** |

The fix wave's page-scoped CSS cannot touch Big Two.

## 2. Phone 390×844 (seed L, guest) — M2/m7 proofs

| File | Shows |
| --- | --- |
| `phone-bidding.png` | Full-page capture at the bidding turn. |
| `phone-award.png` | Full-page capture at the award — 20 cards in both rows, kitty \| multiplier sharing row A. |
| `phone-award-lifted.png` (new) | The leftmost top-row card (joker:red) lifted 22 px at the award. |
| `phone-long-lead.png` | The 6-card straight on the lead (trick action 13, the human's turn). |
| `phone-bomb-response.png` | After Hint at the bomb (both jokers selected, ×12). |
| `phone-360-award.png` (new) | 360×800 award: kitty \| multiplier one row, lifted joker. |
| `compare-phone-vs-big-two.png` | Big Two baseline `phone-hand-717.png` (left) + `phone-award.png` (right). |

**M2 same-row proof (kitty container and multiplier box overlap vertically):** at 390×844 award — kitty x 24–150 y 347–423, multiplier x 158–366 y 333–438, overlap **76.0 px**; at 360×800 award — kitty x 24–150 y 367–443, multiplier x 158–336 y 352–457, overlap **76.0 px**. `scrollWidth ≤ innerWidth` in every state (390 ≤ 390, 360 ≤ 360).

**m7 lift clearance (raised top-row joker vs your seat frame):** at 390 — seat frame bottom 684.8, lifted card top 692.8 → **8.0 px clearance**; at 360 — 704.5 vs 712.5 → **8.0 px**.

Per-state measurements (viewport 390×844; document-top ≥ viewport height ⇒ the control starts below the fold at page top, matching the part-A fold note):

| State | scrollWidth | page height | control below the fold | hand rows (w×h @ docTop) | bar widths |
| --- | --- | --- | --- | --- | --- |
| bidding | 390 | 1038 | bidding bar @ 877 | top 342×78 @ 689 · bottom 342×78 @ 791 | bidding 342 |
| award | 390 | 1013 | play bar @ 903 | top 342×78 @ 715 · bottom 342×78 @ 817 | play 342 |
| long lead | 390 | 886 | play bar in view @ 775 | top 342×78 @ 689 · bottom empty (0×0) | play 342 |
| bomb response | 390 | 886 | play bar in view @ 775 | top 342×78 @ 689 · bottom empty (0×0) | play 342 |

Both hand rows render when 20 cards are dealt; rows collapse to one once the hand shrinks below the two-row threshold. Lead card count at the long-lead checkpoint: 6. Phone badge art is 28 px on all three seats (M3).

## 3. Locales (zh-Hant, zh-Hans, ja)

Files per locale: `locale-<locale>-bidding.png` (seed L bidding turn), `locale-<locale>-result.png` (result banner after the rocket ends the hand), `lobby-<locale>.png` (the Fight the Landlord lobby card element, captured only after the cover `<img>` is `complete` with `naturalWidth > 0` — the card is scrolled into view first so the lazy cover decodes). All desktop 1280×800.

| Locale | `html lang`/`data-locale` | Lobby card title | Raw keys bidding / result | Genuinely clipped labels bidding / result |
| --- | --- | --- | --- | --- |
| zh-Hant | `zh-Hant` / `zh-Hant` | 鬥地主 | `[]` / `[]` | `[]` / `[]` |
| zh-Hans | `zh-Hans` / `zh-Hans` | 斗地主 | `[]` / `[]` | `[]` / `[]` |
| ja | `ja` / `ja` | 闘地主 | `[]` / `[]` | `[]` / `[]` |

- Raw-key scan: 124 keys (108 from `LANDLORD_MESSAGES.en` + 16 game-name keys from `games.ts`'s set) checked as case-sensitive substrings of `document.body.innerText` — zero hits on every bidding and result page.
- Clipped-label scan: the brief's formula (`scrollWidth <= clientWidth + 1 && scrollHeight <= clientHeight + 1`) over every visible element with its own text inside `#fight-the-landlord-root`, excluding `.sr-only`. The formula flags the known benign families (card-corner rank/suit spans and the `‹` chevron whose glyphs paint whole under `overflow: visible`; the CJK badge labels 地主/農民 top the same benign list at the result). The asserted subset — offenders whose overflowing axis is actually hidden/clip/auto/scroll on the element itself — is empty in all six page states.
- **m6:** the seat turn label computes `white-space: nowrap` in every locale (no 輪到出/牌, 出番で/す mid-word wraps), the multiplier caption computes `word-break: keep-all` + `overflow-wrap: anywhere`, and `scrollWidth ≤ innerWidth` holds at every checked state.
- **Bid-caption check per locale:** `#fight-the-landlord-bidding-caption` is present and equals the locale's own string (出價最高者成為地主並取走底牌 · 出價 3 立即結束叫分 / 出价最高者成为地主并取走底牌 · 出价 3 立即结束叫分 / 最高入札者が地主になりキティを取ります · 3 の入札で即終了).
- **M3 per locale:** at the result checkpoint the badge art/label boxes intersect no seat text (0-area offenders `[]`) — the part-B observation about the badge art covering the bottom-left seat label is fixed by the fix wave's static your-seat badge and 28 px phone badge art.

## 4. D1 before/after — signed-in Farmer (seed F, base 5, settle NOT routed; part-B run)

Not re-run in the fix wave (settlement untouched; the fix wave did not modify wallet or stats code). The part-B run's evidence stands: exactly one `POST /api/wallet/settle` (response 200), `user.chipBalance` 11330 → 11340, `game_stats` for `fight-the-landlord` +1 handsPlayed, +10 netProfit (rank 1 of 1 before and after). Note for reproduction: later e2e gate runs keep settling +10 per signed-in landlord/farmer run, so the live local-D1 rows drift past these figures (the header balance shown in `after2` Big Two captures was re-based to the 10,000-chip baseline of `big-two-before/` for the 0-px proof).

## Regression gates (fix wave, same tree + fix commits)

| Command | Result |
| --- | --- |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 1) | exit 0 — 5 passed |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 2) | exit 0 — 5 passed |
| `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts` | exit 0 — 59 passed (2.2m) |
| `bun test src/` | exit 0 — 3899 passed / 0 failed (208 files) |
| `bun run lint` | exit 0 — 0 problems (max-warnings 0) |
| `bun run format:check` | exit 0 — All matched files use Prettier code style! |
| `bunx astro check` | exit 0 — 0 errors, 0 warnings, 111 pre-existing hints |
| `bun run build` | exit 0 — Completed (output disposable; not deployed) |
| Big Two before ↔ after2 pixel diff ×4 pairs | 0 differing pixels each |
