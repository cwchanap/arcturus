# HPA-1063 — Big Two rules engine and bots: implementation plan

**Linear:** https://linear.app/cwchanap/issue/HPA-1063/big-two-rules-engine-and-bots

**Design:** [2026-12-09-hpa-1063-big-two-engine-design.md](../specs/2026-12-09-hpa-1063-big-two-engine-design.md)

**Baseline:** main `9cd3c4157bb2967d1cfbd11dec6c17b4a936a90c`.

**PR discipline:** one PR for HPA-1063; this draft is documentation only. Add implementation/tests in the same PR. Follow AGENTS.md/CLAUDE.md. Art HPA-1062, table HPA-1064, and Landlord engine HPA-1065 remain separate.

## Task 1 — Shared trick transition

- [ ] Install frozen dependencies (`bun install --frozen-lockfile`), reconcile current main and reread Linear. Use existing Bun setup; no dependency or test runner.
- [ ] Create `src/lib/shedding/trick.ts` and `trick.test.ts`. Implement the small generic state, rejection union, `checkTrickAction` and `advanceTrick` from design §3. Advance delegates to the same check used by read-only callers, exactly once. Core owns game over, actor, free-lead pass and beat; predicate is caller-owned. No Card import or card count/rank/bidding rules.
- [ ] Test three/four seats, wrap, beat resetting passes, pass/re-entry, seatCount − 1 reset returning to author, no pass on free lead, wrong actor, non-beating play, immediate out/terminal rejection. Test different-length override via synthetic predicate; verify check and advance agree and rejection leaves state unchanged.
- [ ] Run `bun test src/lib/shedding`.

## Task 2 — Big Two combo rules and scoring

- [ ] Create `src/lib/big-two/types.ts`, `rules.ts`, `rules.test.ts`. Reuse `Card` and game-neutral `rankFiveCardHand` for five-card category only, both unchanged. Implement local identity/order, 1/2/3-card classification, five-card category adaptation and comparison keys. Rejection union extends TrickRejection; strict same-count guard in Big Two only.
- [ ] Test all supported categories, invalid counts/types, duplicates by value, all suit boundaries, A vs 2, all category ordering, triple/quad/full-house matching-rank comparisons ignoring kickers/pair, flush top-card including 2 and equal-rank suit, straight/straight-flush top-card suit and equality, both legal straight boundaries. Explicit mixed-suit A-2-3-4-5 / 2-3-4-5-6 reject and their suited versions are flushes (2 is highest), Q-K-A-2-3 mixed-suit invalid / suited flush, duplicate-rank non-straight, invalid five-card high-card/pair/two-pair/triple. Verify permutation independence and no input mutation; do not reuse shared poker tieBreakers.
- [ ] Enumerate canonical masks of popcount 1/2/3/5 in `listCombos(hand)` once, returning `{ mask, cards, combo }` with consistent bit indices. Use exact hand-counted fixtures instead of another subset-filter oracle: four 7s plus 9♦ and J♣ gives six singles, six pairs, four triples, two quad+kicker plays and no other combos; a 3–7 mixed-suit run yields five singles and one straight. Add hand-counted fixtures for full house, flush and straight flush. Assert exact card sets, category counts, mask-to-card correspondence, no duplicate masks, and stable output under hand permutations.
- [ ] Score 1, 9, 10, 12, 13 remaining cards; verify signed deltas and zero sum, max loss 39; example 9/10/13 → +68 winner, −9/−20/−39. No currency or settlement.
- [ ] Run `bun test src/lib/big-two/rules.test.ts`.

## Task 3 — Game state and one legality path

- [ ] Add `game.ts`, `game.test.ts`, domain-only `index.ts`. Deal using `shuffleDeck(createDeck(), random)` and four 13-card slices; canonical hands, 3♦ holder. Track one-time opening and result outside trick helper. Expose `viewFor(state, seat)` with only own cards, public counts and public trick/first-play state.
- [ ] Implement preparation of submitted action (ownership/duplicates, classifier, shared opening predicate, derived goesOut) and `checkAction(view, action)`. `applyAction` uses same preparation + advanceTrick, not a separate full-state validator; advance delegates to checkTrickAction. Only successful transition removes played cards and sets terminal result. Pass distinct from empty selection. Return core rejections directly, no duplicate checks or mapping.
- [ ] Implement `analyzeTurn(view)`: one listCombos call; return all mask entries, legal subset filtered by shared opening predicate and checkTrickAction on evaluated owned entries, plus canPass. Do not re-evaluate every entry, re-enumerate in bots or export separate full-state enumerator. Reject wrong-turn/ended actions consistently. Preserve read-only snapshots and no retained mutable caller data.
- [ ] Test seeded deal, 52 unique and 13/seat, opener any seat, opening 3♦ as single/pair/triple/five-card, first restriction not reset, no pass on free lead, ownership by value including duplicate/forged card, wrong count/weaker/equal, pass when beat exists, re-entry, lead reset, later unrestricted lead, input unchanged on rejection, snapshot independence, scoring and terminal rejection. On representative states smoke-check every exposed legal action/pass is accepted by applyAction and checkAction returns the same rejection for direct invalid commands; no duplicate exhaustive oracle. Check decision view cannot expose other hands.
- [ ] Run `bun test src/lib/shedding src/lib/big-two`.

## Task 4 — Deterministic bots, Hint and full-hand simulation

- [ ] Add `bots.ts`, `bots.test.ts` and export suggestion from `index.ts`. Call analyzeTurn once; reuse its full masks and legal subset. Implement minimum-play cost via lowest-bit memo recurrence (≤2^13 states); no second enumeration, solver or hidden hand lookahead. Test against independent brute-force small-hand partition oracle including a greedy-suboptimal fixture; canonical ties and permutation independence.
- [ ] Implement exact priorities in design §5 (finish, mandatory largest 3♦ opener, threat, normal lead/follow). Reuse type-only `AIPersonality` and exhaustive tuning record including Station and Hint. Two numeric knobs with pinned initial values: holdControl controls control candidate preference/eligibility; followCeiling filters high non-control follows only. Test each knob by flipping only that knob on a fixed view. Test distinct rival behavior, legal pass, cheapest normal beat, no ordinary partition breaks, forced lead with only control moves, immediate win and 1/2-card threat overriding both knobs; no action for inactive view. Test same Hint on same view, no opponent private data/RNG/provider.
- [ ] Add `game.sim.test.ts` in the domain module (Bun test glob; Playwright `e2e/**` remains separate). Use test-local mulberry32 pattern from `src/lib/slots/ReelManager.test.ts`, not LCG (payoutCalculator tests document skew). Run at least 300 seeded full hands through public engine, cycling intended rivals/seat assignments and Hint. Each suggestion must be accepted by the real transition. After each action assert conservation by identity (remaining hands plus externally tracked played cards equals original deck); exactly one winner, exact score independently computed from remaining counts, zero sum, no duplicate/lost cards or deadlock, ≤208 actions. Replay several seeds and compare trace/results; on failure report seed and trace. Direct invalid/terminal command tests already in Task 3; no separate human-command simulation.
- [ ] Run focused tests with `bun test src/lib/shedding src/lib/big-two` via MCP for acceptance. Run `bun run test:unit`, `bun run test:integration`, `bun run lint`, `bun run format:check`, `bunx astro check` and `bun run build`. Report failed checks accurately; reproduce suspected baseline failures on base. Unit CI skips draft PRs, so do not rely on draft status as verification.

## End-to-end acceptance (automated/MCP)

- [ ] All Linear rules covered; shared helper game-neutral. Focused suite executed via MCP on implementation checkout, including the real public-API simulation: at least 300/300 hands terminate, legal actions including Hint, conserved deck, exact zero-sum scoring and deterministic replay, ≤208 actions. Record test summary in PR (no second execution or timing-report ceremony). If execution MCP unavailable, report acceptance not verified.
- [ ] No UI/route changes or HPA-1063 mockup. Confirm final diff limited to two pure modules/tests plus docs. Via browser MCP capture one desktop lobby screenshot on implementation checkout and check existing tiles/layout remain intact, no unexpected new game tile or browser errors; no baseline capture matrix, new route or native acceptance. Actual table parity belongs to HPA-1064/HPA-1066. No backend/API changes; domain full-hand simulation is the E2E journey.
- [ ] Record command results and MCP smoke evidence in PR; do not commit generated screenshots, logs, storage state, coverage or build output. No shared deck/classifier/AI/wallet/registry edits, assets, routes, migrations or translations. Keep implementation in same draft PR until complete.

## Risks and decisions

- Hint/engine divergence: one view-based preparation and trick check, one analyzed combo list, shared rejection codes; test real suggestions through applyAction. HPA-1065 mirrors this module shape; only trick helper is shared, do not copy Big Two ranks/count guards or bot policy into Landlord.
- Shared five-card classification must not leak poker A-low/2-low ordering. Adapt 2-containing straights locally and recompute comparison keys; explicitly test suited disallowed straights as ordinary flushes. Shared classifier and deck stay unchanged.
- Exact decomposition is bounded at 13 cards; if the seeded suite is slow, optimize the same memo/combination enumeration rather than weaken policy or add a solver. Landlord's larger hands require its own algorithm choice in HPA-1065.
- Rival IDs are reused; numeric tuning and public-count threat rules are explicit initial choices, not claims of perfect defense. No hidden-card access.
- UI, chip stakes, locale, settlement and table mockup parity remain downstream. No new art or SFX here.
