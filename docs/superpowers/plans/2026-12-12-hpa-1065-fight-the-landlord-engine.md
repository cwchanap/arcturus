# HPA-1065 — Fight the Landlord implementation plan

Date: 2026-12-12  
Linear: [HPA-1065](https://linear.app/cwchanap/issue/HPA-1065/fight-the-landlord-rules-bidding-and-bots)  
Design: [Fight the Landlord engine](../specs/2026-12-12-hpa-1065-fight-the-landlord-engine-design.md)  
Baseline: `f30c509d7b5788f3c13e3d3301484c2732b3a3d6` (Big Two PR #116 merged into main).

**Execution model:** one draft PR for HPA-1065; implement on this branch after planning review. Each section below is a commit-sized checklist, not a separate PR. Keep the design and implementation together. No art, UI or asset work, and no unrelated refactoring. Review current main before implementing; HPA-1064 can proceed independently after its art prerequisite.

## Task 1 — Local card and rule types

Files: `src/lib/fight-the-landlord/types.ts`, `rules.ts`, `rules.test.ts`.

- [ ] Start with local card, seat (0|1|2), combo categories, play, rank-pattern entry, result, phase/action/view and rejection types. Model phase-specific data with discriminated unions, readonly snapshots, and strict physical card identity.
- [ ] Add 52 standard cards via `createDeck()`, two local jokers, deterministic canonical ordering and rank strengths; use `shuffleDeck<LandlordCard>` with injected random. No modifications to `src/lib/cards.ts`.
- [ ] Test unique 54-card identities, all rank comparisons (including 2 and jokers), equal-strength different-suit cards and deterministic deal ordering; malformed/duplicate cards are rejected by rule/selection boundary.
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
- [ ] Independently brute-force physical subsets of small fixed/seeded hands (e.g. 6–12 cards), collapsing by rank pattern. Compare the generator's full key set against the independently expected classification oracle; hand-coded classifier fixtures ensure that sharing the same classifier alone cannot hide a rules error. Verify no duplicate vectors, every candidate is owned/valid, canonicalization is invariant under hand permutation.
- [ ] Include a 20-card wing-heavy fixture (e.g. consecutive triples, pairs, high cards and jokers) exercising all feasible airplane/four attachment forms; include an ambiguity fixture. Verify legal enumeration completes within the normal focused-test budget. Log measured runtime for this fixture without imposing a fragile machine-dependent microbenchmark threshold.
- [ ] Run focused rule tests and inspect algorithm for accidental full-subset enumeration or unnecessary repeated classification.

## Task 3 — Bidding and game lifecycle

Files: `game.ts`, `game.test.ts`, `types.ts`, `index.ts`.

- [ ] Build deal/phase state, using the same RNG stream for shuffle and starting seat. Tests assert 17+17+17+3 distinct cards, random seat determinism, and independently cloned views.
- [ ] Add the bidding branch of `checkAction` / `analyzeTurn` / `applyAction`: legal bid 0 or strictly greater than current high, once per seat; check phase and turn; finish immediately on 3 or after third action; high bidder receives kitty, reveals it publicly and leads.
- [ ] Cover all-pass: return a single fresh deal with incremented deal number and cleared history, no result/score, no recursion/forced winner. Use deterministic RNG sequence and test both all-pass followed by a successful deal and repeated all-pass deals. Reject invalid bids (negative, fractional, >3, non-increasing), non-bid actions in bidding, wrong-turn and terminal actions. Rejected actions must not consume RNG or alter state; normal bids/plays must not consume RNG.
- [ ] Add playing/result branches with `createTrick(3, landlordSeat)`, shared turn/action checks, owned-card validation, local combo comparison and `advanceTrick`. Reuse shared trick logic without forking it. Keep one preparation path for check and apply; analysis filters enumerated patterns using the same trick checks. Accept alternate owned suits even if not the canonical suggested representative.
- [ ] Test free lead pass rejection; two-pass reset, return to last author, cross-length bomb follow, strict comparison, invalid/duplicate/forged/unowned selection, wrong phase/turn and post-result action. Compare `checkAction` with `applyAction` on accepted/rejected actions. Assert inactive/result analysis gives no actions. Preserve winning lead and out seat.
- [ ] Add counters for accepted landlord/farmer plays and bomb/rocket count. Start multiplier at winning bid, cap each doubling; compute spring/anti-spring on terminal action exactly once. Test landlord win with/without spring; each farmer winning with/without anti-spring; passes not counted, final bomb/rocket doubles first, cap at 32, both farmers paid even when partner has cards. Four-plus-two and joker wings do not double. Use independent expected deltas and explicit fixtures including bid 3 + bomb + rocket = 12 and spring => 24.
- [ ] Expose phase-specific public view with own cards and public counts only, legal bids/history/deal number, role assignment, public kitty, incumbent and last actor, multiplier/counters and terminal result. Before award no hidden kitty or role leak; after award kitty remains a historical public reveal but not an extra pile of cards. Verify result and view/action/input mutations cannot rewrite earlier authoritative snapshots.
- [ ] Export public functions/types via `index.ts` consistent with design §4.4; do not expose mutable authoritative internals through views. No game route or UI.
- [ ] Run `bun test src/lib/shedding src/lib/big-two src/lib/fight-the-landlord`. Existing Big Two/shared trick suites remain green.

## Task 4 — Deterministic bots and Hint

Files: `bots.ts`, `bots.test.ts`, `index.ts`.

- [ ] Implement one local greedy residual hand estimator over rank patterns. Reuse generated rank patterns for residual feasibility and memoize only within a suggestion. Singles guarantee termination. Rank candidates deterministically; limit ordinary scoring to the 32-candidate shortlist, never truncate the legal list, finish or threat search. Do not copy the exact 13-card Big Two subset DP or use opponent search.
- [ ] Add deterministic bid score and target thresholds from design §5. Exercise weak/strong hands, each threshold, insufficient raise, all-pass and bid 3. Profile bias must affect a fixture independently of follow ceiling.
- [ ] Implement ordered play policy: immediate finish; farmer partner pass (except immediate finish); enemy threat / pressure after landlord; ordinary lead/follow; conserve bombs/rocket. Threat follow permits an override only to interrupt an opposing lead when an enemy is near going out and no ordinary response is available; ordinary lead never spends bomb/rocket unless finishing. For a threat free lead prefer count exceeding enemy remaining count. Farmer after landlord prioritizes strong ordinary beats. Stable canonical tie-breaks throughout.
- [ ] Use tests for both farmer positions: partner pass even if an enemy is near empty, even if bomb/rocket is available; immediate finish overrides partner rule; no legal pass on lead; weak ordinary follow passes; cheapest ordinary beat, higher landlord-pressure beat, no gratuitous bombs/rockets, threat override when only bomb/rocket beats. Include intact-bomb preservation and deterministic repeated Hint for identical view.
- [ ] Assert all profiles produce legal actions for scripted views, no action on inactive/result views, and no mutation or private-hand dependence. Construct two authoritative states with same public view but different rival cards and assert same suggestion. Freeze or otherwise protect static tuning from accidental mutation.
- [ ] Run focused bot tests; measure representative 20-card decision and full-hand suite timings. Keep actual runtime practical on the browser main thread; optimize repeated rank-key work first if needed, not new caches/workers or a generic solver. Document any changes to initial tuning/shortlist with evidence and retain the policy order.

## Task 5 — Full-hand integration and domain end-to-end simulation

Files: `game.sim.test.ts` and focused fixtures.

- [ ] Mirror Big Two's test-local seeded RNG and diagnostic trace style. Drive 300 full games (seeds 1–300) using only the public entrypoint: create → bid/redeal → landlord leads → play/pass → result. Pass the same RNG to all transitions, rotate Shark/Maniac/Hint plus Rock/Station across seats, use `viewFor` only for suggestions.
- [ ] Assert every suggestion exists on the active seat, is accepted by check and apply, and leaves exactly one current actor before result. Guard 3 bidding actions per deal, at most 20 redeals per seed, at most 162 play-phase actions per awarded deal. Fail with seed, phase, actor and trace instead of silently retrying/forcing a bid.
- [ ] Independently reconstruct physical card conservation after each action: in bidding hands+kitty exactly 54; after kitty award hands+accepted plays exactly 54 (public kitty is only a historical view; do not double-count it). Reset ledger on redeal. Assert exact identity set, no duplicates, proper 20/17/17 award, no play in bidding, no result on redeal.
- [ ] Recompute bid, landlord, raw bomb/rocket count and spring condition from accepted action trace using independent expected arithmetic, then check signed zero-sum score, 32 multiplier cap, correct actual out seat and winning side, exactly one empty hand, max landlord loss 64 and farmer loss 32. Ensure final action counted and both farmers share result regardless of the partner hand.
- [ ] Replay representative seeds (1, 42, 77, 128, 300) with same RNG and profiles and compare complete trace/result. Include scripted all-pass→redeal and both winning sides if seeded distribution does not exercise them; dedicated tests cover spring/anti-spring/cap regardless of random frequency. Run seeds in small test blocks to avoid Bun per-test timeout; do not reduce seed count to hide slow code.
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

- [ ] Use the coding agent's execution tools to execute the full public-API domain E2E simulation; attach test counts, replay evidence, and trace on failures. This is the complete feature's E2E journey because no UI or backend is being introduced. Use terminal/execution MCP if available; do not substitute an unexecuted checklist. Run browser MCP smoke on the local existing UI as a complementary no-regression check.
- [ ] Baseline vs feature screenshot of desktop guest lobby at identical viewport (e.g. 1280x800), and an existing Poker or Big Two-independent game route if needed; confirm tiles, navigation, cards and layout unchanged, no Fight the Landlord entry/route, no new console errors or failed asset requests. Use browser MCP (Chrome DevTools / Playwright MCP), not manual/human acceptance. Capture screenshots outside source tree or link CI artifacts; do not commit incidental screenshots. This ticket has no mockup or new UI; HPA-1066 owns its Linear mockup parity and guest/signed-in table E2E.
- [ ] Verify final diff is only `src/lib/fight-the-landlord/**` plus the two planning documents. No edits to Big Two, shared trick, shared Card, routes, wallet, DB, registration, art, audio, dependencies or CI. If a genuine bug in the reused core is proven, explain it and add focused regression tests within the same PR rather than a speculative abstraction. No platform-specific acceptance.
- [ ] Self-review against every rule, bottleneck and acceptance criterion. Keep one PR and leave draft status until implementation/review workflow is ready. Do not mark Linear Done from a plan-only commit.

## Definition of done (implementation)

- [ ] All classic rules, legal move generation, bidding/redeal, multiplier/cap, spring/anti-spring, score and visibility are tested and implemented.
- [ ] Deterministic opponents and Hint always act legally; farmer never overtakes partner unless immediately going out. Both tuning knobs and threat/bomb behavior covered.
- [ ] 300 seeded full domain journeys, scripted edge paths and deterministic replay pass, with independently checked 54-card conservation and exact result/deltas.
- [ ] Focused and full repo quality gates pass; recorded MCP E2E and existing-screen screenshot regression check pass.
- [ ] Public phase/role/kitty/bid/multiplier/result contract is ready for HPA-1066, with no table or wallet implementation mixed into this PR.
