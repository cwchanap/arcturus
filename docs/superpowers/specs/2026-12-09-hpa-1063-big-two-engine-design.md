# HPA-1063 — Big Two rules engine and bots: design

**Linear:** https://linear.app/cwchanap/issue/HPA-1063/big-two-rules-engine-and-bots

**Implementation plan:** [2026-12-09-hpa-1063-big-two-engine.md](../plans/2026-12-09-hpa-1063-big-two-engine.md)

**Baseline:** main `9cd3c4157bb2967d1cfbd11dec6c17b4a936a90c`.

**Delivery:** one PR; documentation first, then implementation and tests on this same branch. HPA-1063 is unblocked and High priority. HPA-1062 is independent asset work; HPA-1064 and HPA-1065 depend on this engine. HPA-1066 depends on both follow-ups and art. No existing feature PR was found at planning time.

## 1. Scope and existing seams

Build the pure four-seat, Hong Kong-style Big Two engine and deterministic bot/Hint policy. No table, lobby registration, chip stakes, wallet, stats, i18n strings, persistence, network, new art/SFX, timing, LLM, or Fight the Landlord rules. HPA-1064 owns the client/table/settlement and HPA-1065 owns Landlord-specific rules/bidding. HPA-1062 owns all new image assets.

- `src/lib/cards.ts` already exports `Card` (numeric ranks 2–14, four suit strings), `createDeck()`, generic nonmutating `shuffleDeck<T>(deck, random)` and `createShuffledDeck(random)` (the existing standard-deck convenience wrapper). Use `createShuffledDeck(random)` for Big Two; reuse all unchanged; do not reorder shared rank/suit constants. `src/lib/pai-gow-poker/cards.ts` demonstrates local joker specialization via the generic shuffle; HPA-1065 will own its distinct jokers.
- `src/lib/three-card-showdown/game.ts` uses injected RNG and defensive state snapshots; `rules.ts`, `types.ts`, `index.ts` and colocated Bun tests are useful patterns. No requirement to copy its class or wagering phases. Use pure transition functions for this game.
- `src/lib/five-card-poker.ts` exports the game-neutral `rankFiveCardHand`; `src/lib/pai-gow-poker/rules.ts` already adapts it locally. Reuse only its five-card category classification; adapt the 2-containing straight cases and compute Big Two comparison keys locally. Do not change the shared classifier or use its poker comparison function.
- Reuse `AIPersonality` through a type-only import from `src/lib/poker/types.ts`. `PokerUIRenderer.ts` maps `tight-aggressive` to Shark, `loose-aggressive` to Maniac, `tight-passive` to Rock and `loose-passive` to Station. Tuning remains Big Two-specific; HPA-1064 uses these IDs directly. No import of the Hold'em engine, `handEvaluator.ts`, AI implementation or wallet, and no registry refactor.
- `CLAUDE.md` (AGENTS alias) favors focused game modules, existing seams and no generic game framework. There is no shedding or Big Two module on the inspected baseline.

## 2. Big Two rules contract

| Rule | Contract |
| --- | --- |
| Deck and seating | Shuffle standard 52 unique cards with injected RNG, deal 13 each to seats 0–3, clockwise modulo 4. Use four consecutive 13-card slices of the shuffled deck (a uniform deal); seat 0 can be the human in the future client. The holder of 3♦ opens. |
| Order | Rank 3 through A (14), then 2 highest; suit ♦ < ♣ < ♥ < ♠. Card identity is rank + suit, not object identity. |
| Opening | First play of the entire hand must include 3♦. No passing on any fresh lead; later fresh leads need not contain 3♦. |
| Legal counts | 1 single, 2 same-rank pair, 3 same-rank triple, or valid five-card combo. No bare four, mixed pair/triple, two pairs or ordinary five-card high card. |
| Five-card categories | Straight < flush < full house < four-of-kind + kicker < straight flush. Highest matching **legal** category wins; an otherwise straight flush containing 2 is an ordinary flush. A five-card play can beat only another five-card play, even a straight flush. |
| Single / pair | Rank, then highest suit in the play. |
| Triple / full house / four-of-kind | Rank of matching triple or quad only; kicker/pair never affects comparison. |
| Straight / flush / straight flush | Highest card's Big Two rank, then its suit only. Flush may contain a 2 and its highest rank can be 2. Straight flush must meet the straight restriction. No lower-card lexicographic kicker. |
| Straight ranks | Exactly five distinct consecutive ranks 3–A, e.g. 3-4-5-6-7 and 10-J-Q-K-A. No 2, A-low, wrapping or duplicate ranks. |
| Passes | May pass even if a higher legal play exists, and re-enter the same trick on the next turn. A successful play resets the pass count. Three consecutive passes return the lead to the last successful player; clear the current play and pass count. |
| End | First empty hand immediately ends play; no subsequent turns, placing, or playing out losers. |
| Points | Each loser pays winner 1/card for 1–9 left, 2/card for 10–12, 3/card for 13. Result returns signed point delta for all four seats, zero-sum, winner gains their sum; max one-seat loss 39. No chip multiplier or wallet here. |

These are the Linear rules decided December 8, not an attempt at every regional variant. Explicit interpretations: straight flush uses the same top-card comparison as straight; comparisons returning equality never beat the incumbent; first-play flag never resets between tricks. No special last-card rule or Taiwan suit order.

## 3. Small shared trick core

`src/lib/shedding/trick.ts` is an independent pure helper parameterized by the play payload and caller's beat predicate. Keep only `TrickState<Play> { seatCount, turn, lead: { play, seat } | null, passes, outSeat: number | null }`. The lead contains its author; after reset the former author is the next actor and no prior lead is needed. No Card import, game rules, bidding, scoring, teams, bomb logic, inactive-seat skipping or lifecycle framework.

- `createTrick<Play>(seatCount, openingSeat)` starts with null lead, zero passes, null outSeat.
- `TrickAction<Play>` is pass or play with evaluated payload and caller-supplied `goesOut`. `TrickRejection` is `'not-your-turn' | 'hand-over' | 'cannot-pass-on-lead' | 'does-not-beat'`.
- `checkTrickTurn(state, seat)` returns `'hand-over'` if outSeat is set, otherwise `'not-your-turn'` if seat is not turn, otherwise null. This is the sole implementation of those two checks; Big Two calls it before inspecting any submitted payload.
- `checkTrickAction(state, seat, action, beats)` first calls `checkTrickTurn`, then checks free-lead pass and incumbent beat, returning a rejection or null. No state mutation. The caller owns card ownership, combo validity and opening restrictions. The caller-supplied predicate determines whether a play beats an incumbent; the shared helper does not impose equal card counts.
- `advanceTrick(state, seat, action, beats)` calls `checkTrickAction` once, returns a discriminated success with new state or the unchanged rejection. **Every** successful play, including the winning play, sets `lead: { play, seat }` and `passes: 0`. If goesOut, set outSeat to seat and leave turn at that winning seat (no further action is legal); otherwise advance modulo seatCount. A pass advances the actor, or after seatCount − 1 consecutive passes clears lead and passes and returns turn to the former lead author. Both planned games end when the first hand empties; preserve the winning lead for the result screen.
- Test both seat counts, re-entry and a synthetic override predicate that permits a different-size play (future bombs). No Landlord-specific rules here.

## 4. Big Two domain API

Under `src/lib/big-two/`:

- `types.ts`: `SeatIndex = 0 | 1 | 2 | 3` at Big Two's public seat-taking API boundary (shared trick stays numeric and supports three or four seats). Define readonly hand state (remaining hands, `TrickState<BigTwoPlay>`, first-play flag, result), play/pass actions, `BigTwoCombo` (category, count, comparison key), `BigTwoPlay = { cards: readonly Card[]; combo: BigTwoCombo }`, and result. Public view lead carries the actual cards and evaluated combo, including on the winning play. `BigTwoRejection = TrickRejection | 'invalid-selection' | 'invalid-combo' | 'opening-card-required'`. Do not remap the shared rejections. Store no play history beyond current lead; tests track accepted cards independently. A completed state has a non-null result and outSeat.
- `rules.ts`: local rank/suit strength, value-based card identity, `evaluateCombo(cards)`, `beats(candidate, lead)`, `listCombos(hand)`, and scoring. Reject duplicates and invalid counts before invoking the classifier. Classify 1/2/3 locally; classify five cards with existing `rankFiveCardHand(cards).category`. Convert a straight flush with any 2 to flush; reject a plain straight containing 2. Reject five-card three-of-kind, two-pair, pair and high-card. A mixed-suit wrap is already high-card, and a suited wrap is a flush. Compute comparison keys only from the local contract in §2, including group rank and top-card suit (never use the shared poker tieBreakers/compare function). Do not modify the shared classifier.
- `listCombos(hand)` throws on duplicate card identity (including distinct objects with the same rank/suit); do not silently deduplicate or change the mask width. Sort the valid distinct owned cards canonically once (rank 3–A then 2, suit order). Enumerate masks 1 through 2^n − 1 whose popcount is 1, 2, 3 or 5, evaluate each subset once, and return valid `{ mask, cards, combo }` entries. At 13 cards at most 8,191 masks are scanned and 1,664 subsets evaluated; masks always refer to this canonical hand order. Use stable count/strength/card-ID ordering for entries, not enumeration accidents. No second subset enumeration or global cache.
- `game.ts`: `createBigTwoHand(random = Math.random)` uses `createShuffledDeck(random)`, then deals four 13-card slices. `viewFor(state, seat: SeatIndex)`, `checkAction(view, action)`, `analyzeTurn(view)`, `applyAction(state, seat: SeatIndex, action)`. `checkAction` returns `{ ok: true; combo: BigTwoCombo | null } | { ok: false; reason: BigTwoRejection }` (combo null for a legal pass; evaluated combo for a legal play). This supplies the future selection readout without reclassifying the cards. The view contains seat, its own cards, public counts, first-play flag and public trick state (including turn/outSeat and lead cards); no other private hand. `analyzeTurn` returns all combo entries and their legal subset plus `canPass`, using **one** call to `listCombos(view.hand)`. Both Hint/bots and the future table consume this result; there is no full-state legal-move enumerator. The all-combo list is necessary for decomposition even when some combos cannot beat the current lead.
- One preparation/legality path: private `prepareAction(view, action)` begins with `checkTrickTurn`, for both pass and play. Terminal/turn rejection always precedes payload errors, even malformed or empty plays. On the active turn, an empty play, duplicate or unowned card is `'invalid-selection'`; an owned distinct nonempty selection with an unsupported count/type is `'invalid-combo'`; next check the one-time 3♦ condition via a shared opening predicate. Evaluate the selection once and construct a trick action containing `BigTwoPlay`, with goesOut derived from the owned-card count. Pass needs no card preparation. `checkAction` calls preparation then `checkTrickAction`, returning the prepared combo on success; `applyAction` calls preparation then `advanceTrick` (which calls `checkTrickAction`). The repeated two-field turn guard intentionally delegates to the same helper; no independently implemented rules or repeated classification. Do not call checkAction again inside applyAction. `analyzeTurn` returns no legal plays and canPass false for inactive views; for active views it uses the same opening predicate and trick check on already evaluated distinct owned entries, not a second classifier or ownership pass. A legal pass is distinct from an empty play. Both read-only and mutating paths use the same rejection precedence and union.
- Only after successful advance, remove played cards from the acting seat by value, clear the first-play flag on the first successful play, and score once if outSeat is set. Reject without altering input. Keep immutable/readonly outputs and copy caller-owned cards/arrays retained in a new state; no mutable internal state exposed.
- `bots.ts`: `suggestAction(view, profileId)` consumes `analyzeTurn(view)` exactly once, using all combo masks for decomposition and its legal subset for choice. No enumeration from scratch, no hidden cards, no RNG. Return null when the view is not actionable (wrong turn or ended), otherwise a legal play or pass. `index.ts` exports the supported domain API only.

## 5. Bot policy (deterministic, no search across opponent turns)

Compute exact minimum remaining plays with a memoized subset recurrence over the **same** canonical masks returned by analyzeTurn: for each nonempty remaining mask, try contained combos including its lowest set bit and minimize 1 + cost(remaining minus combo); cost(0)=0. Singles guarantee coverage; at most 8,192 subset states. Reuse the memo across candidate residual costs. A partition-preserving move satisfies 1 + cost(residual) == cost(current). No persistent cache, external solver, separate enumeration or all-partitions materialization.

Use the game's strict comparison key for same-count strength; when comparing different counts prefer larger count, then weaker key for ordinary leads. End ties with canonical card IDs. Define a control combo as any combo containing a 2 or any five-card category full house or stronger. For the non-control follow threshold use the highest card rank in a 1–3-card combo (3–14, 2 represented as 15). A strong five-card incumbent means full house, quad+kicker or straight flush, not a flush that merely contains a 2. Two numeric knobs, consumed only in normal play:

- `holdControl: 0 | 1`: on an ordinary lead, 1 prefers non-control candidates if any exist; 0 prefers control candidates if any exist (aggressive spending). On an ordinary follow, 1 excludes control candidates **except** partition-preserving five-card control beats of a strong five-card incumbent (full house or stronger); 0 allows control candidates. Thus rivals can answer a strong five-card hand without wasting a full house against a straight or flush. A flush containing a 2 is still a control candidate, but does not itself trigger the strong-incumbent exception. Forced lead falls back to all partition-preserving candidates, never pass.
- `followCeiling: number`: exclude non-control 1-, 2- or 3-card following candidates with highest rank above this ceiling. Never apply the ceiling to five-card follows, or control candidates permitted by holdControl. This is not a lead threshold and does not change legality.

Use a type-only import and `TUNING satisfies Record<AIPersonality | 'hint', BigTwoTuning>`. Initial values:

| Existing ID | Label | holdControl | followCeiling |
| --- | --- | ---: | ---: |
| tight-aggressive | Shark | 1 | 14 |
| loose-aggressive | Maniac | 0 | 14 |
| tight-passive | Rock | 1 | 10 |
| loose-passive | Station (not seated by default) | 1 | 12 |
| hint | Hint | 1 | 14 |

One priority order, applied to legal candidates only:

1. **Finish:** a legal play that empties the hand wins immediately, independent of all other policy.
2. **First lead:** choose the largest legal combo containing 3♦, then weakest equivalent by key and canonical ID. Ignore tuning/decomposition for this mandated opener.
3. **Threat:** if any opponent has 1 or 2 cards, ignore tuning and allow breaking a decomposition. On a free lead, prefer candidates whose card count exceeds the largest threatened hand; among them minimize residual play count, then prefer larger count and weaker key. If none exist, prefer the largest count then strongest key (including control plays). When following, choose the strongest legal beat (same count), or pass if none. This uses public counts only and does not guarantee blocking.
4. **Ordinary free lead:** keep only partition-preserving legal moves; prefer the holdControl-defined subset if nonempty, otherwise all preserving moves. Choose largest count, then weakest key. No pass; at least one partition-preserving move exists because any combo of an optimal partition is playable on a free lead.
5. **Ordinary follow:** keep only partition-preserving legal moves; apply holdControl and followCeiling filters; choose the weakest remaining legal beat or pass if none. Never break a combo outside threat/finish/mandated opening.

Pin each knob with an otherwise identical view and tuning differing in only that knob: a lead with both control and non-control preserving options changes choice when holdControl flips; a legal preserving non-control single J passes at ceiling 10 and plays at 14. In non-threat, non-finishing fixtures, Rock must play a preserving J–A-high non-control straight/flush despite ceiling 10; Hint accepts preserving Ace singles/pairs/triples; Shark/Rock/Station/Hint can beat full house-or-stronger leads with preserving five-card control plays. Conversely, they still hold a full house versus a straight/flush and hold a 2 on an ordinary single/pair/triple follow. Include a flush containing 2 as control and not a strong incumbent, forced lead with only control options, immediate win overriding filters, threat overcoming both filters, and stable tie breaks. No separate rival AI or stochastic decision. Numeric values and threat tie-breaks are initial product choices for review, not additional regional rules.

## 6. Verification and handoff

Colocated Bun tests pin comparisons, state, trick semantics, scoring, deterministic tuning, invalid commands and terminal rejection. Use hand-counted combination fixtures and an independent small-hand brute-force partition oracle. Run at least 300 fixed-seed complete hands in `game.sim.test.ts` with test-local mulberry32 from `src/lib/slots/ReelManager.test.ts`. Drive the public engine and decision views, including the Hint profile; assert every suggested action is accepted, card conservation by value after every transition, max 208 actions (at most 52 successful plays with at most 3 passes between plays), one terminal winner and independently computed zero-sum points. Replay selected seeds and compare traces. The bound is an assertion, not a fallback that silently declares victory. No redundant human-command journey: game tests cover direct commands and the simulation exercises Hint through the same API. Run the focused suite via execution MCP; one browser MCP lobby screenshot smoke plus scope diff suffices, not a baseline screenshot matrix. Actual table journey and mockup parity belong to HPA-1064.

See the implementation plan for commands and acceptance evidence. No new scripts/dependencies, no settlement or DB changes.
