# HPA-1065 — Fight the Landlord implementation plan

Date: 2026-12-12  
Linear: [HPA-1065](https://linear.app/cwchanap/issue/HPA-1065/fight-the-landlord-rules-bidding-and-bots)  
Design: [Fight the Landlord engine](../specs/2026-12-12-hpa-1065-fight-the-landlord-engine-design.md)  
Baseline: `f30c509d7b5788f3c13e3d3301484c2732b3a3d6` (Big Two PR #116 merged into main).

**Execution model:** one draft PR for HPA-1065; implement on this branch after planning review. Each section below is a commit-sized checklist, not a separate PR. Keep the design and implementation together. No art, UI or asset work, and no unrelated refactoring. Review current main before implementing; HPA-1064 can proceed independently after its art prerequisite.

## Task 1 — Local card and rule types

Files: `src/lib/fight-the-landlord/types.ts`, `rules.ts`, `rules.test.ts`.

- [ ] Start with local card, seat (0|1|2), combo categories, play, rank-pattern entry, result, phase/action/view and rejection types. Model phase-specific data with discriminated unions, readonly snapshots, and strict physical card identity.
- [ ] Build the frozen 54-card canonical table from `createDeck()` plus two local jokers, with deterministic canonical order and rank strengths. Implement one strict `cardId(input: unknown)` and private lookup/index, normalize accepted cards to frozen canonical instances, validate duplicates and ownership by ID sets, remove played cards by filter. Use `shuffleDeck<LandlordCard>` with injected random. No modifications to `src/lib/cards.ts`.
- [ ] Test unique 54-card identities, all rank comparisons (including 2 and jokers), equal-strength different-suit cards and deterministic deal ordering. Test the canonical table is frozen; malformed ranks/suits, invalid/mixed jokers, non-objects and duplicate IDs reject at rule/selection boundaries without retaining caller objects.
- [ ] Write classification fixtures first for every shape in design §3.2. Implement rank-count classification and exact attachment consumption, including core-rank exclusion and highest-core resolution. Do not implement a different classifier in the bot.
- [ ] Write comparison tests and implement `beats`: strict same category/length/core strength for ordinary plays, bomb override across lengths, rocket override, equality never beats.
- [ ] Add pure unit-base scoring `scoreRound(landlordSeat, winningSide, finalMultiplier)` (name/signature can be equivalent if the public semantics are unchanged); return signed seat-order deltas. Test each landlord seat, both winning sides, bid 1/2/3, cap 32, zero-sum and loss bounds. Validate multiplier domain 1..32 integer or keep the helper private to valid terminal state.
- [ ] Run `bun test src/lib/fight-the-landlord/rules.test.ts`.

Representative hand-written fixture matrix:

| Selection / matchup | Expected |
| --- | --- |
| 3,4,5,6,7; 10,J,Q,K,A | Valid straights |
| J,Q,K,A,2; 3,4,5,6,joker | Invalid runs |
| 33 44 55; 333 444 | Pair run; bare airplane |
| 333444 + 55 (two single wings) | Airplane-singles |
| 333444 + 55 + 66 | Airplane-pairs |
| 333444 + 3 + 5 | Invalid core-rank wing |
| 3334445556667778 | Ambiguous four-triple airplane with single wings; choose highest core 4..7 |
| 3333 + 44; 3333 + 44 + 55 | Four-two-singles; four-two-pairs, neither bomb |
| 3333 + both jokers | Four-two-singles, not rocket |
| Two equal-rank plays with different suits | Neither beats the other |
| Pair of 2s vs single ace | Does not beat (shape mismatch) |
| 3333 vs a longer straight/airplane | Bomb wins; higher bomb beats lower |
| Both jokers vs any bomb; rocket vs rocket | Rocket wins first; tie rejected |

Use actual distinct physical suits when building group fixtures; do not construct invalid card identities.

## Task 2 — Complete rank-pattern move enumeration

Files: `rules.ts`, `rules.test.ts`.

- [ ] Add canonical rank buckets and a vector of rank counts. Generate singles, pairs, triples, four-of-kind and rocket directly; generate consecutive run cores, then enumerate feasible residual wing allocations for each attachment category. Allow held quads to provide smaller groups. Never enumerate every physical subset of a full 20-card hand.
- [ ] Classify generated candidate cards using the single classifier, deduplicate by full rank-count key, and return one stable canonical representative per legal rank pattern.
- [ ] Build a test-only independent enumerator of rank-count sub-multisets (choose 0..held count at each rank, skip the empty vector); reconstruct one canonical physical selection and pass it to the tested classifier. Compare its exact accepted key set with the constructive generator on targeted full 20-card fixtures and 20 seeded 20-card deals. The oracle must not call the production generator or its wing allocator. Hand-authored rule fixtures independently establish classifier correctness. Verify no duplicate vectors, every candidate is owned/valid, canonicalization is invariant under hand permutation.
- [ ] Include 20-card wing-heavy fixtures: `333444555666777` + `8 9 10` + both jokers (k=5 single wings and ambiguous cores), `333444555666` + `77 88 99 TT` (k=4 pair wings, also k=3 pair wings), and a high-submultiset-count hand (5 doubled ranks and 10 single ranks, including both jokers). Include k=4 single wings, four-with-two forms and core-wing exclusion. Assert exact key-set equality; keep exhaustive rank-submultiset enumeration test-only, with separate bounded test blocks. Log constructive enumeration and oracle runtimes without a fragile machine-dependent threshold.
- [ ] Run focused rule tests and inspect algorithm for accidental full-subset enumeration or unnecessary repeated classification.

## Task 3 — Bidding and game lifecycle

Files: `game.ts`, `game.test.ts`, `types.ts`, `index.ts`.

- [ ] Build `createLandlordHand(random, dealNumber = 1)` with required RNG, using the same stream for shuffle and starting seat. Test 17+17+17+3 distinct cards, deterministic deals/starting seat, frozen canonical cards and independent snapshot containers. `applyAction(state, seat, action)` is RNG-free.
- [ ] Add the bidding branch of `checkAction` / `analyzeTurn` / `applyAction`: legal bid 0 or strictly greater than current high, once per seat; check phase and turn; finish immediately on 3 or after third action; high bidder receives kitty, reveals it publicly and leads.
- [ ] Cover all-pass: third pass returns `all-passed` with all three bids retained, same deal number, no active turn/role, no result/score and no legal actions. Reject further actions with `deal-over`. Test that a caller explicitly invokes `createLandlordHand(random, dealNumber + 1)` with the same seeded stream; the fresh deal resets history and picks its own starting seat. Cover all-pass followed by a successful deal and repeated all-pass deals without forced bidding or recursion. Reject invalid bids (negative, fractional, >3, non-increasing), non-bid actions in bidding, wrong-turn and terminal actions; rejections leave state unchanged.
- [ ] Add playing/result branches with `createTrick(3, landlordSeat)`, shared turn/action checks, owned-card validation, local combo comparison and `advanceTrick`. Reuse shared trick logic without forking it. Keep one preparation path for check and apply; analysis filters enumerated patterns using the same trick checks. Accept alternate owned suits even if not the canonical suggested representative.
- [ ] Test free lead pass rejection; two-pass reset, return to last author, cross-length bomb follow, strict comparison, invalid/duplicate/forged/unowned selection, wrong phase/turn and post-result action. Compare `checkAction` with `applyAction` on accepted/rejected actions. Assert inactive/all-passed/result analysis gives no actions. Preserve winning lead and out seat.
- [ ] Add counters for accepted landlord/farmer plays and bomb/rocket count. Start multiplier at winning bid, cap each doubling; compute spring/anti-spring on terminal action exactly once. Test landlord win with/without spring; each farmer winning with/without anti-spring; passes not counted, final bomb/rocket doubles first, cap at 32, both farmers paid even when partner has cards. Four-plus-two and joker wings do not double. Use independent expected deltas and explicit fixtures including bid 3 + bomb + rocket = 12 and spring => 24.
- [ ] Expose phase-specific public view with own cards and public counts only, legal bids/history/deal number, role assignment, public kitty, incumbent and last actor, multiplier/counters and terminal result. Before award (including all-passed) no hidden kitty or role leak; retain all three passes in the terminal all-passed view. After award kitty remains a historical public reveal but not an extra pile of cards. Terminal views have null active turn. Verify mutable snapshot containers (including trick lead/combo, history, hand arrays and result) cannot rewrite authoritative state; normalized cards are frozen and never reference caller-owned objects.
- [ ] Export public functions/types via `index.ts` consistent with design §4.4; do not expose mutable authoritative internals through views. No game route or UI.
- [ ] Run `bun test src/lib/shedding src/lib/big-two src/lib/fight-the-landlord`. Existing Big Two/shared trick suites remain green.

## Task 4 — Deterministic bots and Hint

Files: `bots.ts`, `bots.test.ts`, `index.ts`.

- [ ] Implement exact `minPlays(counts)` over rank-count vectors, following design §5: empty = 0; choose lowest occupied rank, try each feasible pattern covering that rank, minimize `1 + minPlays(remaining)`. Index generated patterns by lowest occupied rank and memoize per suggestion, lazily for play and shared across every candidate. Singles guarantee termination. Test against an independently brute-forced small-hand partition oracle; pin `3 4 5 6 777 888 99` to 2 plays, plus empty hand, bombs-only partition and wing-heavy cases. No physical-subset DP, greedy heuristic, shortlist, global cache or opponent search.
- [ ] Add deterministic bid score and target thresholds from design §5 using exact minPlays for compactness. Exercise weak/strong hands, each threshold, insufficient raise, all-pass and bid 3. Profile bias must affect a fixture independently of follow ceiling.
- [ ] Implement ordered play policy: immediate finish; farmer partner pass (except immediate finish); enemy threat / pressure after landlord; ordinary lead/follow; conserve bombs/rocket. Threat follow permits an override only when the lead author is an enemy, any enemy has <=2 remaining cards (not necessarily the lead author), and no ordinary response is available; otherwise conserve bombs/rocket except to finish. Partner-pass precedence is unchanged; ordinary lead never spends bomb/rocket unless finishing. Prefer exact partition-preserving ordinary leads, falling back to minimum residual cost among ordinary leads if the optimal partition contains only overrides; ordinary follow requires `1 + minPlays(residual) === minPlays(hand)` and the profile ceiling. Evaluate the full legal candidate pool. For a threat free lead prefer count exceeding enemy remaining count. Farmer after landlord prioritizes strong ordinary beats. Stable canonical tie-breaks throughout.
- [ ] Use tests for both farmer positions: partner pass even if an enemy is near empty, even if bomb/rocket is available; immediate finish overrides partner rule; no legal pass on lead; weak ordinary follow passes; cheapest ordinary beat, higher landlord-pressure beat, no gratuitous bombs/rockets, threat override when only bomb/rocket beats. Pin the non-lead threat predicate: landlord holds four 3s plus a single 4, Farmer A leads a pair of aces and has 10 cards left, Farmer B has 1 card left; expect the bomb of 3s (not a finishing play). With the same view except Farmer B has 3 cards left, expect pass. Include exact partition-preserving follow vs a tempting non-preserving follow, the no-preserving-ordinary-lead fallback (multiple bombs/rocket), intact-bomb preservation and deterministic repeated Hint for identical view.
- [ ] Assert all profiles produce legal actions for scripted views, no action on inactive/all-passed/result views, and no view mutation. The visibility tests in Task 3 cover absence of private rival cards/hidden kitty; bot accepts only the public view. Freeze or otherwise protect static tuning from accidental mutation.
- [ ] Run focused bot tests; log elapsed ms for the representative wing-heavy 20-card decision and worst observed per-decision time in Task 5 (including bidding), plus full-hand suite runtime. Review measured latency for browser usability; optimize repeated rank-key work first if needed, not new caches/workers or a generic solver. No shortlist tuning; retain ordered policy and document any tuning changes with evidence.

## Task 5 — Full-hand integration and domain end-to-end simulation

Files: `game.sim.test.ts` and focused fixtures.

- [ ] Mirror Big Two's test-local seeded RNG and diagnostic trace style. Drive 300 full games (seeds 1–300) using only the public entrypoint: create → bid → all-passed (if applicable) → explicit create/redeal → landlord leads → play/pass → result. Use the same RNG stream only for `createLandlordHand(random, dealNumber)`, rotate Shark/Maniac/Hint plus Rock/Station across seats, use `viewFor` only for suggestions.
- [ ] Assert every suggestion exists on the active seat and is accepted by check and apply. Nonterminal phases have exactly one active seat; both terminal phases have none and return no suggestion. Observe and assert all three passes, hidden kitty, no result and unchanged deal number before explicit redeal; reset action counters on new deal. Guard 3 bidding actions per deal, at most 20 redeals per seed, at most 162 play-phase actions per awarded deal. Fail with seed, phase, actor and trace instead of silently retrying/forcing a bid.
- [ ] Independently reconstruct physical card conservation after each action: in bidding and all-passed hands+kitty exactly 54; after kitty award hands+accepted plays exactly 54 (public kitty is only a historical view; do not double-count it). Reset ledger on redeal. Assert exact identity set, no duplicates, proper 20/17/17 award, no play in bidding, no result on redeal.
- [ ] Recompute bid, landlord, raw bomb/rocket count and spring condition from accepted action trace using independent expected arithmetic, then check signed zero-sum score, 32 multiplier cap, correct actual out seat and winning side, exactly one empty hand, max landlord loss 64 and farmer loss 32. Ensure final action counted and both farmers share result regardless of the partner hand.
- [ ] Replay representative seeds (1, 42, 77, 128, 300) with same deal RNG stream and profiles and compare complete trace/result, including all-passed markers and deal numbers. Measure elapsed ms for each suggestion (bid and play), aggregate maximum with seed/phase/hand-size context, and report total simulation runtime. Include scripted all-pass→redeal and both winning sides if seeded distribution does not exercise them; dedicated tests cover spring/anti-spring/cap regardless of random frequency. Run seeds in small test blocks to avoid Bun per-test timeout; do not reduce seed count to hide slow code.
- [ ] Run the following on final branch; record actual counts/timings and failures in the PR body, not just a checklist.

```bash
bun install --frozen-lockfile
bun test src/lib/shedding src/lib/big-two src/lib/fight-the-landlord
bun run test:unit
bun run test:integration
bun run lint
bun run format:check
bunx astro check
bun run build
```

## Task 6 — MCP acceptance and scope review

- [ ] Run the Task 5 public-API domain E2E through execution MCP and record its actual test summary, replay evidence, decision timings and diff stat in the PR. This is the full feature journey; reuse the same test run rather than duplicating it in a separate acceptance suite. Do not substitute an unexecuted checklist.
- [ ] One desktop guest-lobby screenshot via browser MCP (Chrome DevTools / Playwright MCP, e.g. 1280x800): visually check existing layout/tiles, no Fight the Landlord entry, and no new console errors or failed assets. No separate baseline run or extra game-route screenshot is needed: confirm the module has no production imports and lobby/routes are unchanged using the diff. Keep the screenshot outside the source tree or link an artifact; no human acceptance. This ticket has no UI mockup; HPA-1066 owns mockup parity and guest/signed-in table E2E.
- [ ] Verify final diff is only `src/lib/fight-the-landlord/**` plus the two planning documents. No edits to Big Two, shared trick, shared Card, routes, wallet, DB, registration, art, audio, dependencies or CI. If a genuine bug in the reused core is proven, explain it and add focused regression tests within the same PR rather than a speculative abstraction. No platform-specific acceptance.
- [ ] Self-review against every rule, bottleneck and acceptance criterion. Keep one PR and leave draft status until implementation/review workflow is ready. Do not mark Linear Done from a plan-only commit.

## Definition of done (implementation)

- [ ] All classic rules, legal move generation, bidding/redeal, multiplier/cap, spring/anti-spring, score and visibility are tested and implemented.
- [ ] Deterministic opponents and Hint always act legally; farmer never overtakes partner unless immediately going out. Both tuning knobs and threat/bomb behavior covered.
- [ ] 300 seeded full domain journeys, scripted all-passed/explicit redeal and deterministic replay pass, with independently checked 54-card conservation and exact result/deltas. Full-hand enumeration oracle and exact partition regression fixtures pass; log max decision time.
- [ ] Focused and full repo quality gates pass; recorded MCP E2E and existing-screen screenshot regression check pass.
- [ ] Public phase/role/kitty/bid/multiplier/result contract is ready for HPA-1066, with no table or wallet implementation mixed into this PR.
