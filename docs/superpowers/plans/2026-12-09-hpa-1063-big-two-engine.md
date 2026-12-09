# HPA-1063 — Big Two rules engine and bots: implementation plan

**Linear:** https://linear.app/cwchanap/issue/HPA-1063/big-two-rules-engine-and-bots

**Design:** [2026-12-09-hpa-1063-big-two-engine-design.md](../specs/2026-12-09-hpa-1063-big-two-engine-design.md)

**Baseline:** main `9cd3c4157bb2967d1cfbd11dec6c17b4a936a90c`.

**PR discipline:** one PR for HPA-1063; this draft is documentation only. Add implementation/tests in the same PR, with reviewable commits. Follow AGENTS.md/CLAUDE.md; no code outside the two new domain modules unless needed to fix a demonstrated test issue. Art HPA-1062, table HPA-1064, and Landlord engine HPA-1065 remain separate tickets.

## Task 1 — Shared trick transition

- [ ] Install frozen dependencies (`bun install --frozen-lockfile`), reconcile current main and reread Linear. Confirm no concurrent implementation. Use existing Bun setup; no new dependency or test runner.
- [ ] Create `src/lib/shedding/trick.ts` and `trick.test.ts`. Implement the small generic state and pure transition from design §3, with caller-owned comparison predicate and out flag. Validate turn, active hand, no lead pass and strict beat. Do not encode card count, rank, Big Two opening rule or Landlord bidding.
- [ ] Test four seats and three seats, clockwise wrap, successful beat resetting passes, pass then re-entry, exact seatCount − 1 reset returning to author, no pass on free lead, wrong actor, non-beating play, immediate out and terminal rejection. Test a synthetic predicate allowing different-length override to prevent premature same-count assumption. Verify rejected state is unchanged.
- [ ] Run `bun test src/lib/shedding`.

## Task 2 — Big Two combo rules and point scoring

- [ ] Create `src/lib/big-two/types.ts`, `rules.ts`, `rules.test.ts`. Reuse existing `Card`, do not alter `src/lib/cards.ts`. Local rank 3–A then 2, local suit diamonds/clubs/hearts/spades and stable value-based card identity. Implement classifier and strict comparator, including same-size guard in Big Two only.
- [ ] Cover all supported categories with fixtures, rejected counts/types, duplicate physical card represented by distinct objects, all suit order boundaries, A vs 2, every category ordering, triple/quad comparison ignoring kickers, full-house comparison ignoring pair rank, flush highest card including a 2, flush with equal top rank different suit, straight and straight flush highest-card suit and equality, both legal straight boundaries, invalid A-low/wrap/2/duplicate-rank straights. Verify classifier independent of selection order and no mutation of input.
- [ ] Enumerate all valid 1/2/3/5-card subsets of up to 13 cards exactly once; canonical output. For several fixed hands compare with a simple independent exhaustive subset oracle filtered by evaluator (including all five-card categories). Test no duplicates, no missing valid plays, input permutation stability.
- [ ] Score losers at 1, 9, 10, 12, 13 remaining cards; verify winner total and signed four-seat deltas, zero-sum, maximum single-seat loss 39; example 9/10/13 → +68 winner, −9/−20/−39. Validate complete-hand fixture rather than adding currency/settlement APIs.
- [ ] Run `bun test src/lib/big-two/rules.test.ts`.

## Task 3 — Game state and legal actions

- [ ] Add `game.ts`, `game.test.ts`, initial domain-only `index.ts`. Use `shuffleDeck(createDeck(), random)` and four 13-card slices, canonical hands, identify 3♦ holder. Keep the one-time opening flag outside trick helper. Pure transition checks active turn, ownership by rank/suit, duplicate or invalid selections, combo, opening and beat; pass distinct from play. Stable error codes; no chip balance or UI.
- [ ] Use shared trick core to update current play/actor/passes; drop played cards exactly once and produce result immediately on empty hand. Clear trick lead on three passes, not the opening restriction again. Separate domain view for current seat (only own cards, public counts/lead, first-play/turn) so bots cannot see opponents. Use common legal move/validation helpers for domain actions, bot candidates and later UI. No second rules path; no mutable caller data retained.
- [ ] Test seeded deal reproducibility, all 52 unique and 13 per seat, opener may be any seat, valid/invalid opening selection, 3♦ as a legal pair/triple/five-card opening, no opening/free-lead pass, wrong turn, forged/unowned/duplicate cards, wrong count/weaker/equal plays, pass even if legal moves, re-enter after pass, pass reset, lead cleared, later lead without 3♦, rejected command atomicity, input and returned snapshot independence. Verify listLegalPlays matches validator for all enumerated combos on representative active states. Test terminal state with exact result and repeat play/pass rejection. No extra finish order.
- [ ] Run `bun test src/lib/shedding src/lib/big-two`.

## Task 4 — Bots, Hint and full-hand acceptance

- [ ] Add `bots.ts`, `bots.test.ts`; expose deterministic recommendation from public decision view in `index.ts`. Build canonical bitmask combo list and per-decision memoized min decomposition (≤2^13 masks, lowest-bit recurrence). Test known optimal decompositions including a hand where greedy longest first is suboptimal (derive fixture using independent brute-force small-hand partition oracle). Assert stable tie-break and permutation independence; do not add external solver or lookahead into opponent hands.
- [ ] Implement and test priorities in design §5: finish immediately, largest valid 3♦ opener, weakest suitable partition-preserving lead, cheapest beating continuation, optional pass when no suitable move, forced lead, public-count threat protection at 1/2 remaining, control retention, and three local rival profiles plus balanced Hint. Provide fixed hands that exhibit different Shark/Maniac/Rock choices on the same legal view; ensure tuning cannot make an illegal action, skip forced lead, or miss immediate win. No RNG/provider, no hidden hand reads. Test same hint on the same state, including valid pass recommendation.
- [ ] Add `hand.e2e.test.ts` under `src/lib/big-two/` (runs under the existing Bun test glob, not a new framework). Drive the exported public API from seeded deal through actual bot turns and a terminal scored result. Run at least 300 deterministic seeds, cycling all intended rival profiles/seats; assert each returned action passes validation before application, card conservation after every play/pass (remaining hands plus externally tracked accepted cards == original deck, no duplicates), no turn deadlock, exactly one winner, correct terminal scores, zero sum, and at most 208 actions. Compare replay action/result traces for several same seeds. Include one seeded human-seat command journey using legal selections/Hint plus rival bots, explicit invalid submission rejected then valid action, and terminal rejection. Failure reports seed and actionable trace. No fixture that bypasses actual transitions for the journey.
- [ ] Run focused tests with `bun test src/lib/shedding src/lib/big-two`. Run `bun run test:unit`, `bun run test:integration`, `bun run lint`, `bun run format:check`, `bunx astro check` and `bun run build`; check no unrelated files changed. If baseline issues exist, report exact command and reproduce on base before distinguishing from a regression; do not mark failed checks as passed. CI unit workflow explicitly skips draft PRs, so run checks on implementation branch rather than relying on draft status.

## End-to-end acceptance (automated/MCP)

- [ ] All ticket rules pinned by unit tests, including first-play, strict same-count beating, pass/re-entry, simplified straights, all rank/suit and scoring boundaries. Shared helper has no Big Two-specific rule or Card imports.
- [ ] Using an MCP-connected terminal/execution tool on the implementation checkout, run `bun test src/lib/big-two/hand.e2e.test.ts`. Record exit code, test summary, seed count and observed duration; the full-hand test must exercise real engine and bot APIs without mocked transitions. At least 300/300 hands terminate with valid actions, all 52 cards accounted for at every step, exact points, one winner and no bound breach; explicit human-command/Hint journey passes. No human approval or manual play as acceptance. If execution MCP is unavailable, report the blocker; do not claim acceptance from static inspection.
- [ ] Visual scope: HPA-1063 has no mockup, route or UI change. Using browser MCP on one desktop web viewport (e.g. 1280×800), capture current lobby before/after on baseline and implementation, same locale/session; compare existing game tiles and verify no new Big Two or Landlord card, no layout/regression attributable to this change, and no new browser errors. This is a narrow non-regression screenshot check, not table mockup parity (owned by HPA-1064/HPA-1066). No native platform testing or artificial demo route. No backend/API/wallet changes requiring backend journey; the domain E2E is mandatory.
- [ ] Record focused/full commands and results, MCP full-hand evidence and visual smoke screenshot evidence in PR; do not commit generated screenshots, logs, storage state, coverage or build output. Inspect final diff: only planned pure modules, tests and documentation, no card/AI/wallet/game registry edits, no assets, route, translation, migration, or settlement. Keep draft until implementation is complete; do not create another PR for the ticket.

## Risks and decisions

- Rules are deliberately local; do not import poker's evaluator or change the shared deck (2 is highest only here). The straight-flush top-card tiebreak and first-empty terminal behavior are documented explicitly.
- Exact small-hand decomposition is feasible at 13 cards, but validate the actual seeded workload duration. If slow, optimize the same bounded memo/combination enumeration, not an external solver or a weaker unreported policy. Landlord has larger hands and should make its own bot algorithm decision in HPA-1065.
- Bots cannot guarantee blocking without hidden knowledge; use public counts, deterministic heuristics and tests. Three named profiles use local tunings; the later UI maps rivals.
- No UI/settlement acceptance for the new game in this ticket; wallet/chip stakes, locale and mockup parity are downstream. No art generation in engineering PR.
