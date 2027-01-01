# HPA-1066 — Fight the Landlord acceptance evidence (task 7 part B + fix waves 1–3 + final review)

**Date:** 2026-12-19 (refreshed after the final review wave) · **Game:** Fight the Landlord (`/games/fight-the-landlord`, guest + signed-in sessions) · **Branch:** `jack65786656/hpa-1066-fight-the-landlord-playable-table-with`

Captures and measurements only — mockup-parity judgement is the independent reviewer's. Every numeric check below is transcribed from [`numeric-checks.md`](./numeric-checks.md), the verbatim log of the final capture run (**130 assertions, 0 failures**).

## Environment

- Capture script: `<WS>/capture-landlord-acceptance.mjs` (Playwright/Chromium standalone, run with `bun`; seeding, journey policy and helpers copied verbatim from `e2e/fight-the-landlord.spec.ts` — the committed spec carries the M3/F3 badge assertions, the M1 fan-clears-seat assertion and the F2 1024 px fan-fit assertion). Seeds: `B = 64`, `L = 5161`, `F = 1` (`A = 2631` untouched; the Deal-click LCG restored after 54 draws). The capture/measurement scripts referenced here live in the local gitignored SDD workspace and are not committed.
- App: `bun run dev` at `http://localhost:2000`; desktop captures 1280×800 at `deviceScaleFactor: 1`, `reducedMotion: 'reduce'`, `document.fonts.ready` + networkidle + dev-toolbar removed before each shot.
- Locales switched via the app's own mechanism: the `arcturus_locale` cookie (same cookie the picker writes; verified `html lang` / `data-locale` per capture).

## 1. Desktop parity (1280×800) — fix wave M1/M4/M5 proofs

| File | Shows |
| --- | --- |
| `parity-desktop-bid.png` | Seed B at the human bidding turn — the `ddz-bid.jpg` state: face-down kitty top-centre, Shark's "🔔 1" + Maniac's "Pass" bubbles, ×1 with the bid chip top-right, slim empty lead band, fanned 17-card single-row hand with the jokers on the left, full card opacity. |
| `parity-desktop-play.png` | Seed L at the bomb response (trick action 24) after Hint, before Play — the `ddz-play.jpg` state: the Maniac's bomb in the lead with its combo tag, ×12 with bid/bomb/👑 chips, both jokers raised, "Rocket beats Bomb.", face-up kitty, three badges, Pass/Hint/Play bar. **F1: captured at `scrollY = 0`** — the populated 4-card lead no longer pushes the play bar past the fold (bar bottom 793 ≤ 800, site header fully visible 0–81). Re-shot after fix wave 3: the lead author/combo tag is now an in-flow label column (see §1a). |
| `parity-desktop-award.png` (new) | Seed L at the award: 20-card single-row fan (jokers left) starting right of the your-seat plate, face-up kitty top-centre, three badges (Landlord + two Farmers), ×6 (bid 3 × Landlord 2). |
| `compare-bid.png` | `ddz-bid.jpg` resized to 1280×800 (left) + `parity-desktop-bid.png` (right). |
| `compare-play.png` | Same construction for the play moment. |

Numeric checks (bid state): disabled map pass/1/2/3 = `{"bid-pass":false,"bid-1":true,"bid-2":false,"bid-3":false}`; multiplier total `"×1"`; chips `["🔔 1"]`; seat bubbles `{"seat1":"🔔 1","seat2":"Pass"}`; kitty slots `["facedown","facedown","facedown"]`; **bidding caption `"Highest bid becomes Landlord and takes the kitty · bid 3 ends bidding"`** (this check now reads `#fight-the-landlord-bidding-caption`'s own text — an earlier run read the multiplier caption while claiming the bidding caption); leftmost hand card id `"joker:red"`; disabled card opacity `1`.

Numeric checks (play state): multiplier total `"×12"`; chips `["🔔 3","💣 ×2","👑 ×2"]`; lead author `"Maniac"`, combo tag `"Bomb"`; readout `"Rocket beats Bomb."`; picked joker buttons both `aria-pressed="true"`; kitty slots `["card","card","card"]`; badge srcs `…/badge-landlord.webp`, `…/badge-farmer.webp`, `…/badge-farmer.webp`; Pass/Hint/Play bar visible.

**M1/F1 fold checks (the contract: everything inside 1280×800, no scroll):**

| State | scrollHeight | controls fully in view | hand |
| --- | --- | --- | --- |
| Seed B bidding (17 cards) | 800 ≤ 800 | bidding bar bottom 668 ≤ 800 · bidding caption bottom 656 ≤ 800 | one visual row (both row containers at y 495) |
| Seed L award (20 cards) | 800 ≤ 800 | play bar bottom 750 ≤ 800 | one visual row (both row containers at y 548) · fan starts at x 223.7 ≥ seat plate right 209.7 (gap 14.0 px, overlap step 44.1 px) |
| Seed L bomb response (F1, 4-card lead) | 800 ≤ 800 at `scrollY` 0 | play bar bottom **793 ≤ 800** · site header **0–81 fully visible** | — |

`scrollWidth ≤ innerWidth` (1280) in every state; `parity-desktop-play.png` is shot at `scrollY = 0` right after the F1 assertion. The F1 fold keeps the desktop lead band slim by keeping the author/combo tag and the card band on one row (fix wave 3: the tag is an in-flow label COLUMN — see §1a; before that wave it was an out-of-flow overlay), letting the card faces fill the band with no vertical padding and slimming the readout (~51 px recovered); the ≤700 px compact query restores the full R13 band, so phones are unchanged.

## 1a. Fix wave 3 — the lead label can no longer overlap the lead cards

Fix wave 2's re-review found the out-of-flow desktop author/combo tag reserved NO horizontal space: at narrower desktop widths a long localized combo could overlap the centred cards (RED, pre-fix, measured: at 768 px the ja label `スリーカード＋ペア` ended at x 288.2 while the leftmost lead card began at x 243.2 — 45 px of overlap). Fix wave 3 makes the tag an in-flow label column of a one-row grid over the band (populated lead only): the cards centre in the remaining space, so label and cards can never intersect at any width, while the row height (and therefore the 1280×800 fold) is unchanged.

- New committed spec test: `seed 5161 at 768 and 900: the ja lead label never intersects the lead cards` — a real 5-card triple+pair lead (played by hand from seed L's dealt 20-card hand) with the ja locale at 768 and 900 (desktop layout): the `.ll-lead-line` box and every visible lead card box have 0-area intersection. GREEN after the fix (scratch RED demonstrated before it, never committed).
- Fold re-proof after the CSS change (capture-script F1 eval, bomb response, `scrollY` 0): `{"scrollY":0,"vh":800,"playBarBottom":793,"headerTop":0,"headerBottom":81}` — unchanged from wave 2. `parity-desktop-play.png` + `compare-play.png` re-shot (unscrolled); `parity-desktop-bid.png` / `parity-desktop-award.png` stayed byte-identical (empty lead → the new grid does not apply).
- Workspace-only capture for the controller: `<WS>/shots/lead-900-ja.png` (900×800, ja populated 5-card lead with the long label).

**F2 fan width (the 20-card award fan measured at real widths):** the fan step is derived from the hand row's own width (`container-type: inline-size` + `100cqi`; floor 22 px keeps every corner index visible) instead of the old `100vw` estimate that overflowed between ~700 and 1000 px.

| Viewport width | content right | fan right edge | first card left (seat plate right) | `scrollWidth` | fold |
| --- | --- | --- | --- | --- | --- |
| 701 | 650 | 650.1 | 131.9 (118.0) | 701 ≤ 701 | — |
| 768 | 717 | 717.0 | 132.6 (118.6) | 768 ≤ 768 | — |
| 900 | 849 | 849.0 | 133.6 (119.6) | 900 ≤ 900 | — |
| 1024 | 973 | 973.0 | 134.3 (120.3) | 1024 ≤ 1024 | play bar bottom 794 ≤ 800, header 0–81 (also committed as a spec assertion) |
| 1280 | 1140 | 1140.0 | 223.7 (209.7) | 1280 ≤ 1280 | — |

All 20 cards in every row; the fan exactly fills its row at every width and the first card clears the seat plate.

**M3/F3 badge non-intersection + paint (desktop):** at the award and play checkpoints the badge art box and badge label box intersect NO seat name/status text box (0-area) on seats 0/1/2 — offenders `[]` (assertion committed as `expectBadgesClearOfSeatText`; a missing or `[hidden]` badge is an offender, never a vacuous skip). **F3 extends this to all four locales:** the committed test `award badges are painted, loaded and clear of seat text in all four locales` walks en / zh-Hant / zh-Hans / ja through the award and requires, for ALL THREE seats: the expected localized badge present, the art loaded (`complete && naturalWidth > 0`), a non-zero painted box through the ancestor chain (opacity > 0 / visibility ≠ hidden / display ≠ none), and 0-area non-intersection with the seat's own text. TDD demonstrated RED→GREEN: with a scratch `visibility: hidden` on `.ll-badge-art` (never committed) the poll fails on all three seats — `seat 0/1/2 badge layer img.ll-badge-art is not painted (block / hidden / opacity 1)` — and passes again after removal.

## 1b. Big Two before/after pairs (step 3 CSS move — unchanged from part B)

Byte copies of `<WS>/shots/big-two-{before,after}/*.png`; sha256 over the copies:

| Pair | before = after (byte-identical) | sha256 |
| --- | --- | --- |
| `big-two-{before,after}-desktop-hand-717.png` | yes | `473a6134a3936a0aa54a72217ab957bb243c01b27e3d7cfa718b8bb1e1a3f029` |
| `big-two-{before,after}-desktop-stake.png` | yes | `70b22c99bdea2496fc87c7f7eb29a61999b79c53adb7586b64517b2fd2362714` |
| `big-two-{before,after}-phone-hand-717.png` | yes | `f9b9b1bb836aac44c0a004929babaeb2dedb2bc76784cad112ecd5592d9aed5d` |
| `big-two-{before,after}-phone-stake.png` | yes | `5fa13c5dbc15581c9e714a92ebd5a07a783706b921ef6902ff88fb8609aa7e6b` |

## 1c. Big Two before vs after2/after3 — fix-wave M5 re-proof (0 px)

`shots/big-two-after2/` (fix wave 1) and `shots/big-two-after3/` (fix wave 2, re-captured after the F1/F2/F5 CSS on the desktop fan and lead band) were each captured at the same 10,000-chip baseline as `big-two-before/` (later signed-in e2e runs keep settling chips — before the after3 capture the balance had drifted 10,000 → 10,145 and was walked back to 10,000 via the local settle helper; local test data only). Per-pixel diff, tolerance 0, `node <WS>/pixel-diff.mjs` on every before ↔ after3 pair:

| Pair (before ↔ after3) | differing pixels |
| --- | --- |
| `desktop-hand-717.png` | **0 of 1,024,000** |
| `desktop-stake.png` | **0 of 1,024,000** |
| `phone-hand-717.png` | **0 of 329,160** |
| `phone-stake.png` | **0 of 329,160** |

`bounding box: n/a (images identical)` for all four. The fix waves' page-scoped CSS cannot touch Big Two (after2 reproduced the same four 0s in fix wave 1).

## 2. Phone 390×844 (seed L, guest) — M2/m7 proofs

| File | Shows |
| --- | --- |
| `phone-bidding.png` | Full-page capture at the bidding turn. |
| `phone-award.png` | Full-page capture at the award — 20 cards in both rows, kitty \| multiplier sharing row A. |
| `phone-award-lifted.png` (new) | A BOTTOM-row card lifted 22 px at the award (the earlier shot pressed the top-row joker); in that state every visible top-row card's corner index hit-tests to its own card (`elementFromPoint` sweep, offender `null`). |
| `phone-long-lead.png` | The 6-card straight on the lead (trick action 13, the human's turn). |
| `phone-bomb-response.png` | After Hint at the bomb (both jokers selected, ×12). |
| `phone-360-award.png` (new) | 360×800 award: kitty \| multiplier one row, lifted joker. |
| `compare-phone-vs-big-two.png` | Big Two baseline `phone-hand-717.png` (left) + `phone-award.png` (right). |

**M2 same-row proof (kitty container and multiplier box overlap vertically):** at 390×844 award — kitty x 24–150 y 346–422, multiplier x 158–366 y 332–437, overlap **76.0 px**; at 360×800 award — kitty x 24–150 y 366–442, multiplier x 158–336 y 351–456, overlap **76.0 px**. `scrollWidth ≤ innerWidth` in every state (390 ≤ 390, 360 ≤ 360).

**m7 lift clearance (raised top-row joker vs your seat frame):** at 390 — seat frame bottom 683.8, lifted card top 691.8 → **8.0 px clearance**; at 360 — 703.5 vs 711.5 → **8.0 px**. **F4 bottom-row hit-test:** with a bottom-row card pressed, every top-row card's corner index still hit-tests to its own card — sweep offender `null` (mirrors the committed spec's corner sweep). **F5:** the rival badges sit in a reserved grid slot beside the portrait (seat 1 badge left 86 ≥ portrait right 80; seat 2 badge left 324 ≥ portrait right 318) and keep the full 8 px label on both seats.

Per-state measurements (viewport 390×844; document-top ≥ viewport height ⇒ the control starts below the fold at page top, matching the part-A fold note):

| State | scrollWidth | page height | control below the fold | hand rows (w×h @ docTop) | bar widths |
| --- | --- | --- | --- | --- | --- |
| bidding | 390 | 1037 | bidding bar @ 876 | top 342×78 @ 688 · bottom 342×78 @ 790 | bidding 342 |
| award | 390 | 1012 | play bar @ 902 | top 342×78 @ 714 · bottom 342×78 @ 816 | play 342 |
| long lead | 390 | 885 | play bar in view @ 774 | top 342×78 @ 688 · bottom empty (0×0) | play 342 |
| bomb response | 390 | 885 | play bar in view @ 774 | top 342×78 @ 688 · bottom empty (0×0) | play 342 |

Both hand rows render when 20 cards are dealt; rows collapse to one once the hand shrinks below the two-row threshold. Lead card count at the long-lead checkpoint: 6. Phone badge art is 28 px on all three seats (M3).

## 3. Locales (zh-Hant, zh-Hans, ja)

Files per locale: `locale-<locale>-bidding.png` (seed L bidding turn), `locale-<locale>-result.png` (result banner after the rocket ends the hand), `lobby-<locale>.png` (the Fight the Landlord lobby card element, captured only after the card is scrolled into view, the cover `<img>` is `complete` with `naturalWidth > 0`, `img.decode()` resolves, and a painted-frame canvas check confirms the art really rendered — `naturalWidth` 768, `opaqueRatio` 1, 444 distinct shades in all three locales; the earlier zh-Hant/ja shots still showed the placeholder because decode was not awaited). All desktop 1280×800.

| Locale | `html lang`/`data-locale` | Lobby card title | Raw keys bidding / result | Genuinely clipped labels bidding / result |
| --- | --- | --- | --- | --- |
| zh-Hant | `zh-Hant` / `zh-Hant` | 鬥地主 | `[]` / `[]` | `[]` / `[]` |
| zh-Hans | `zh-Hans` / `zh-Hans` | 斗地主 | `[]` / `[]` | `[]` / `[]` |
| ja | `ja` / `ja` | 闘地主 | `[]` / `[]` | `[]` / `[]` |

- Raw-key scan: 124 keys (108 from `LANDLORD_MESSAGES.en` + 16 game-name keys from `games.ts`'s set) checked as case-sensitive substrings of `document.body.innerText` — zero hits on every bidding and result page.
- Clipped-label scan: the brief's formula (`scrollWidth <= clientWidth + 1 && scrollHeight <= clientHeight + 1`) over every visible element with its own text inside `#fight-the-landlord-root`, excluding `.sr-only`. The formula flags the known benign families (card-corner rank/suit spans and the `‹` chevron whose glyphs paint whole under `overflow: visible`; the CJK badge labels 地主/農民 top the same benign list at the result). The asserted subset — offenders whose overflowing axis is actually hidden/clip/auto/scroll on the element itself — is empty in all six page states.
- **m6:** the seat turn label computes `white-space: nowrap` in every locale (no 輪到出/牌, 出番で/す mid-word wraps), the multiplier caption computes `word-break: keep-all` + `overflow-wrap: anywhere`, and `scrollWidth ≤ innerWidth` holds at every checked state.
- **Bid-caption check per locale:** `#fight-the-landlord-bidding-caption` is present and equals the locale's own string (出價最高者成為地主並取走底牌 · 出價 3 立即結束叫分 / 出价最高者成为地主并取走底牌 · 出价 3 立即结束叫分 / 最高入札者が地主になりキティを取ります · 3 の入札で即終了).
- **M3/F3 per locale:** at the result checkpoint the badge art/label boxes intersect no seat text (0-area offenders `[]`) — the part-B observation about the badge art covering the bottom-left seat label is fixed by the fix wave's static your-seat badge and 28 px phone badge art. The committed F3 test additionally proves the present + loaded + painted + non-intersecting contract for all three seats in all four locales (en included).

## 4. D1 before/after — signed-in Farmer (seed F, base 5, settle NOT routed; part-B run)

Not re-run in the fix waves (settlement untouched; neither wave modified wallet or stats code). The part-B run's evidence stands: exactly one `POST /api/wallet/settle` (response 200), `user.chipBalance` 11330 → 11340, `game_stats` for `fight-the-landlord` +1 handsPlayed, +10 netProfit (rank 1 of 1 before and after). Note for reproduction: the committed journeys never drift D1 — the seed-1 farmer journey routes and intercepts its settlement — the drift comes from the unrouted D1 capture runs (the standalone capture script and measurement helpers let settlement write through), so the live local-D1 rows move past these figures (the header balance shown in the `after2`/`after3` Big Two captures was re-based to the 10,000-chip baseline of `big-two-before/` for the 0-px proofs).

## Regression gates (final review wave, final tree)

Re-run after the final review fixes (slot `role="img"`, bomb-vs-rocket rules wording, result-banner breakdown, lobby-first Farmer journey, minors). Earlier waves recorded `bun test src/` alone (3899 passed, exit 0); the final review wave runs the plan's gate `bun run test` (`bun test --isolate src/ && vitest run`) instead:

| Command | Result |
| --- | --- |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 1) | exit 0 — 8 passed (42.0s) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 2) | exit 0 — 8 passed (47.0s) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts` | exit 0 — 62 passed (1.9m) |
| `bun run test` | exit 0 — bun: 3900 passed / 0 failed (208 files); vitest: 2 files / 4 tests passed |
| `bun run lint` | exit 0 — 0 problems (max-warnings 0) |
| `bun run format:check` | exit 0 — All matched files use Prettier code style! |
| `bunx astro check` | exit 0 — 0 errors, 0 warnings, 110 pre-existing hints |
| `bun run build` | exit 0 — Complete (not deployed) |
| Big Two before ↔ after5 pixel diff ×4 pairs | 0 differing pixels each (`bounding box: n/a`); the local balance had drifted 10,000 → 10,145 after the gate run and was re-based to 10,000 before the capture |

The result-banner breakdown line does not touch the play state (the banner is hidden during play), so the F1 selected-rocket fold assertion in the committed spec still passes unchanged and `parity-desktop-play.png` was not re-shot; the `locale-*-result.png` captures in §3 predate the banner's new breakdown line.

## Regression gates (fix wave 3, tree before the final review wave)

| Command | Result |
| --- | --- |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 1) | exit 0 — 8 passed (53.4s) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 2) | exit 0 — 8 passed (52.0s) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts` | exit 0 — 62 passed (2.3m) |
| `bun test src/` | exit 0 — 3899 passed / 0 failed (208 files) |
| `bun run lint` | exit 0 — 0 problems (max-warnings 0) |
| `bun run format:check` | exit 0 — All matched files use Prettier code style! |
| `bunx astro check` | exit 0 — 0 errors, 0 warnings, 111 pre-existing hints |
| `bun run build` | exit 0 — Complete (not deployed) |
| Big Two before ↔ after4 pixel diff ×4 pairs | 0 differing pixels each (`bounding box: n/a`) |

## Regression gates (fix wave 2, final tree)

| Command | Result |
| --- | --- |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 1) | exit 0 — 7 passed (1.0m) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts` (run 2) | exit 0 — 7 passed (47.3s) |
| `bunx playwright test e2e/fight-the-landlord.spec.ts e2e/big-two.spec.ts e2e/public-single-player-games.spec.ts e2e/profile-statistics.spec.ts` | exit 0 — 61 passed (2.5m) |
| `bun test src/` | exit 0 — 3899 passed / 0 failed (208 files) |
| `bun run lint` | exit 0 — 0 problems (max-warnings 0) |
| `bun run format:check` | exit 0 — All matched files use Prettier code style! |
| `bunx astro check` | exit 0 — 0 errors, 0 warnings, 111 pre-existing hints (fixed the pre-existing `badge.hidden` ts(2339) on `Element` in the helper wave 2 already rewrote) |
| `bun run build` | exit 0 — Completed (output disposable; not deployed) |
| Big Two before ↔ after3 pixel diff ×4 pairs | 0 differing pixels each (`bounding box: n/a`) |

> Evidence retention: screenshot files referenced in this record are preserved in the [pre-cleanup evidence tree](https://github.com/cwchanap/arcturus/tree/9c25d836dcf022d0add89f424f8945adcf1cf31f/docs/superpowers/acceptance/2026-12-19-hpa-1066-fight-the-landlord). Use that pinned revision for historical filenames and comparisons; generated evidence is no longer tracked in the current checkout.
