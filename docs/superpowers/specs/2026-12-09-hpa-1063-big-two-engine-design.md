# HPA-1063 — Big Two rules engine and bots: design

**Linear:** https://linear.app/cwchanap/issue/HPA-1063/big-two-rules-engine-and-bots

**Implementation plan:** [2026-12-09-hpa-1063-big-two-engine.md](../plans/2026-12-09-hpa-1063-big-two-engine.md)

**Baseline:** main `9cd3c4157bb2967d1cfbd11dec6c17b4a936a90c`.

**Delivery:** one PR; documentation first, then implementation and tests on this same branch. HPA-1063 is unblocked and High priority. HPA-1062 is independent asset work; HPA-1064 and HPA-1065 depend on this engine. HPA-1066 depends on both follow-ups and art. No existing feature PR was found at planning time.

## 1. Scope and existing seams

Build the pure four-seat, Hong Kong-style Big Two engine and deterministic bot/Hint policy. No table, lobby registration, chip stakes, wallet, stats, i18n strings, persistence, network, new art/SFX, timing, LLM, or Fight the Landlord rules. HPA-1064 owns the client/table/settlement and HPA-1065 owns Landlord-specific rules/bidding. HPA-1062 owns all new image assets.

- `src/lib/cards.ts` already exports `Card` (numeric ranks 2–14, four suit strings), `createDeck()` and generic nonmutating `shuffleDeck<T>(deck, random)`. Reuse unchanged; do not reorder shared rank/suit constants. `src/lib/pai-gow-poker/cards.ts` demonstrates local joker specialization via the generic shuffle; HPA-1065 will own its distinct jokers.
- `src/lib/three-card-showdown/game.ts` uses injected RNG and defensive state snapshots; `rules.ts`, `types.ts`, `index.ts` and colocated Bun tests are useful patterns. No requirement to copy its class or wagering phases. Use pure transition functions for this game.
- `src/lib/poker/types.ts` has four `AIPersonality` IDs, not rival names. Do not import the Hold'em engine, evaluator, AI, or wallet. Local named profiles map to the three intended rivals; the table can map its existing rival IDs in HPA-1064. No registry refactor.
- `CLAUDE.md` (AGENTS alias) favors focused game modules, existing seams and no generic game framework. There is no shedding or Big Two module on the inspected baseline.

## 2. Big Two rules contract

| Rule | Contract |
| --- | --- |
| Deck and seating | Shuffle standard 52 unique cards with injected RNG, deal 13 each to seats 0–3, clockwise modulo 4. Use four consecutive 13-card slices of the shuffled deck (a uniform deal); seat 0 can be the human in the future client. The holder of 3♦ opens. |
| Order | Rank 3 through A (14), then 2 highest; suit ♦ < ♣ < ♥ < ♠. Card identity is rank + suit, not object identity. |
| Opening | First play of the entire hand must include 3♦. No passing on any fresh lead; later fresh leads need not contain 3♦. |
| Legal counts | 1 single, 2 same-rank pair, 3 same-rank triple, or valid five-card combo. No bare four, mixed pair/triple, two pairs or ordinary five-card high card. |
| Five-card categories | Straight < flush < full house < four-of-kind + kicker < straight flush. Highest matching category wins; straight flush classified before flush/straight. A five-card play can beat only another five-card play, even a straight flush. |
| Single / pair | Rank, then highest suit in the play. |
| Triple / full house / four-of-kind | Rank of matching triple or quad only; kicker/pair never affects comparison. |
| Straight / flush / straight flush | Highest card's Big Two rank, then its suit only. Flush may contain a 2 and its highest rank can be 2. Straight flush must meet the straight restriction. No lower-card lexicographic kicker. |
| Straight ranks | Exactly five distinct consecutive ranks 3–A, e.g. 3-4-5-6-7 and 10-J-Q-K-A. No 2, A-low, wrapping or duplicate ranks. |
| Passes | May pass even if a higher legal play exists, and re-enter the same trick on the next turn. A successful play resets the pass count. Three consecutive passes return the lead to the last successful player; clear the current play and pass count. |
| End | First empty hand immediately ends play; no subsequent turns, placing, or playing out losers. |
| Points | Each loser pays winner 1/card for 1–9 left, 2/card for 10–12, 3/card for 13. Result returns signed point delta for all four seats, zero-sum, winner gains their sum; max one-seat loss 39. No chip multiplier or wallet here. |

These are the Linear rules decided December 8, not an attempt at every regional variant. Explicit interpretations: straight flush uses the same top-card comparison as straight; comparisons returning equality never beat the incumbent; first-play flag never resets between tricks. No special last-card rule or Taiwan suit order.

## 3. Small shared trick core

`src/lib/shedding/trick.ts` is an independent pure state helper, parameterized only by play payload and the caller's beat predicate. It knows seat count (3 or 4 in the two committed games), current seat, current play or null, last player or null, consecutive passes, and first seat to go out (or null). No imports from game rules or Card, no bidding, scoring, rank assumptions, fixed card count, teams, bomb special cases, bot logic or generic lifecycle framework.

Proposed API (names may be adapted consistently during implementation):

- `createTrick<Play>(seatCount, openingSeat)` starts with no lead, zero passes, no out seat.
- `advanceTrick(state, seat, action, beats)` accepts a pass or a play payload with a caller-supplied went-out flag on the play. Enforce current seat, no action after out, no pass on free lead, and a strict game-supplied beat predicate for an existing play. Caller has already validated ownership, combo legality and opening restriction. The core is not an authority for those rules.
- On play, record payload and author; reset passes; mark out and stop immediately if went-out, otherwise advance modulo seat count. On pass, advance modulo seat count, or clear lead after seatCount − 1 consecutive passes and set current seat to last player. Keep last successful author available until next play; current play null indicates a free lead. No inactive-seat skipping (both games end when the first seat empties). Keep state immutable; return a new state or a language-neutral rejection. Test both seat counts, re-entry and a synthetic override predicate that permits a different-size play (future bombs), without implementing Landlord.

## 4. Big Two domain API

Under `src/lib/big-two/`:

- `types.ts`: readonly state, discriminated actions (play cards / pass), evaluated combo (category, count and comparison key), stable rejection codes and result. Store remaining hands, trick state, first-play flag, and result. A simple played-card list may be kept by tests rather than stored in production; current lead is the only required play history. A completed state has a non-null result and no actionable turn.
- `rules.ts`: local rank/suit comparison, canonical card identity, `evaluateCombo(cards)` (null for invalid including duplicate cards), `beats(candidate, lead)`, `listCombos(hand)`, and score calculation. Enumerate combinations of size 1, 2, 3, 5 once per requested hand and filter using the evaluator. At 13 cards there are at most 1,664 subsets to inspect; no permutations. Sort outputs canonically by comparison key and stable card-ID order independent of input ordering. Input is at most 13 distinct owned cards; reject invalid selections instead of silently removing duplicates.
- `game.ts`: `createBigTwoHand(random = Math.random)`, `validateAction(state, seat, action)`, `applyAction(state, seat, action)`, `listLegalPlays(state, seat)`. Deal, sort/clone hands, derive opener, validate phase/seat, card ownership and uniqueness by value, combo, first-play and beat constraints; invoke shared trick transition with evaluated combo + canonical cards; remove played cards only from acting seat; calculate result once at empty hand. Rejected actions leave input state unchanged. Keep validation and legal-play filtering on one rule path; a legal pass is represented separately, not as empty cards. Return actionable rejection codes such as not-your-turn, hand-complete, invalid-selection, invalid-combo, opening-card-required, does-not-beat, cannot-pass-on-lead. No DOM or client translation. Use immutable/readonly outputs and copy inputs where retaining caller-owned arrays/cards; avoid exposing mutable internal state.
- `bots.ts`: `suggestAction(view, profile)` receives only current seat's hand, current lead/author, first-play flag, public counts and turn info; never opponents' actual cards or RNG, even though the local game state has them. Use the same evaluator/legality predicate as engine, no second rules implementation. A small adapter from state to decision view and a legal-action enumerator using that view can support the table and Hint without exposing hidden cards. `index.ts` exports the supported domain surface only.

## 5. Bot policy (deterministic, no search across opponent turns)

Compute exact minimum number of disjoint legal combos for the current hand with a local memoized subset recurrence: assign canonical indices to at most 13 cards, map valid combos to bitmasks once, then for each nonempty remaining mask try only contained combos that include its lowest set bit; minimize 1 + cost(remaining minus combo), cost(0)=0. Singles guarantee coverage; at most 8,192 subset states, no persistent cache or external solver. Tie-break equal-cost partitions by longer combos, then stable weakest/canonical IDs. Reuse the memo per decision for remaining-hand costs; do not generate all partitions. This is an exact hand decomposition, not an omniscient game solver.

Priorities:

1. Any legal play that empties the hand wins immediately. On the first lead otherwise choose the largest legal play containing 3♦, then weakest equivalent by rank/category and canonical ID.
2. On a free lead choose among minimum-play partition-preserving moves; prefer longer combos on equal partition cost and spend the weakest non-control move first. Preserve 2s and strong five-card hands when practical. A lead must always be made.
3. When following, choose the cheapest higher legal play that preserves a minimum-play decomposition (1 + residual cost == current cost). If none exists, pass unless an opponent is near out. No eligible play means pass. Passing is always allowed when following.
4. With any rival at 1–2 cards, prefer a lead with more cards than the threatened hand (especially all threatened rivals if possible), otherwise use a strong control play; when following, allow breaking a partition and spending control to stop a likely finish. Use only public counts, never inspect hidden cards. Do not promise perfect blocking.
5. Use two local integer tuning values (control preservation and willingness to follow with a control card) for Shark, Maniac, Rock and a balanced Hint default. Shark retains 2s/strong plays, Maniac spends them earlier, Rock passes on marginal expensive following plays. Hard constraints (legal move, go out, opening rule, required lead, threat priority) outrank tuning. Pin behavior with fixtures; no stochastic personality, no provider.

Define control cards as 2s and five-card categories full house or stronger; use explicit rank/category order for cheapest comparisons. Personality can adjust within legal candidates without overriding minimum-decomposition preference except the explicit threat or finish cases. On identical inputs use stable keys, no reliance on sort/insertion accident or random tie-break.

## 6. Verification and handoff

Colocated Bun tests pin all comparisons, full-hand state, shared trick semantics, scoring, bot decisions and determinism. Run at least 300 fixed-seed full hands using only public game entry points and bot views; verify every action against the domain and card conservation by value after every transition, max 208 actions (each successful play removes ≥1 card, at most 52 plays, at most 3 passes between plays), one terminal winner, zero-sum scores, no negative/duplicate cards, no terminal action accepted. Replay identical seed/profiles and compare traces. A bounded run is an assertion, not a fallback that silently declares victory. Include explicit human-command + bot/Hint seeded journey and invalid-action regression. No real browser UI is added here; the browser MCP visual smoke checks unchanged lobby, not a fake table. HPA-1064 will own actual table journey and its mockup parity.

See the implementation plan for commands and acceptance evidence. No new scripts/dependencies, no settlement or DB changes.
