# HPA-1065 — Fight the Landlord engine design

Date: 2026-12-12  
Linear: [HPA-1065](https://linear.app/cwchanap/issue/HPA-1065/fight-the-landlord-rules-bidding-and-bots)  
Baseline: `main` at `f30c509d7b5788f3c13e3d3301484c2732b3a3d6` ([merged Big Two PR #116](https://github.com/cwchanap/arcturus/pull/116)).  
Companion: [implementation plan](../plans/2026-12-12-hpa-1065-fight-the-landlord-engine.md).

## 1. Goal and scope

Implement a pure three-player, 54-card Fight the Landlord (鬥地主) engine, classic score bidding, deterministic team-aware opponents and Hint, and zero-sum point results. A browser client can consume the domain API in HPA-1066 without reimplementing game rules. HPA-1063 is merged; HPA-1065 does not depend on artwork HPA-1062 or the Big Two table HPA-1064.

One PR contains this design, plan, engine and tests. No table/UI, art, audio, shared hand picker, lobby registration, i18n, wallet settlement, API, database, LLM, multiplayer, timers, or new dependencies. The later HPA-1066 owns all presentation and money conversion. Exclude call-and-rob bidding, doubling rounds, open hands and four-player variants.

## 2. Existing seams and module layout

- `src/lib/cards.ts` already exports `Card`, `createDeck()` and generic `shuffleDeck<T>(deck, random)`. Keep it unchanged. Add jokers locally.
- `src/lib/shedding/trick.ts` provides `createTrick`, `checkTrickTurn`, `checkTrickAction`, `advanceTrick` and a game-supplied beat predicate. It already supports three seats, two-pass reset, terminal lead retention and different-length override plays. Use it as-is; no team/bidding logic in the shared module.
- `src/lib/big-two/{types,rules,game,bots,index}.ts` is the model for the new module's pure API and immutable snapshots. Reuse the idea of its exact minimum-play recurrence, but memoize on local rank-count vectors rather than copying the 13-card physical-subset table to 20-card hands. Do not modify Big Two or import Big Two-specific ranking/scoring.
- Reuse the existing Poker `AIPersonality` type (type-only) for profile IDs, as Big Two does; no Poker runtime dependency.
- No generic game base, registry, rules DSL or shared solver. Only extract a concrete shared helper later if both games actually need it.

New directory `src/lib/fight-the-landlord/`:

| File | Responsibility |
| --- | --- |
| `types.ts` | Card, combo, action, bidding/all-passed/playing/result state and per-seat view contracts |
| `rules.ts` | Deck, identities, rank order, combo classifier/comparison, rank-pattern enumeration, point scoring |
| `game.ts` | Deal, bidding, transitions, public view, validation, analysis, result |
| `bots.ts` | Bid and play suggestions, small policy tuning, exact rank-count minimum-play recurrence |
| `index.ts` | Public entrypoint |
| `*.test.ts`, `game.sim.test.ts` | Rule fixtures, transition/visibility tests, bot policies, full-hand simulations |

## 3. Card rules and enumeration

### 3.1 Cards

Local `LandlordCard = Readonly<Card> | { readonly joker: 'black' | 'red' }`. Ordinary cards retain the existing rank/suit structure. Build a module-local frozen table of 54 canonical card objects from `createDeck()` plus the two jokers; freeze the array and each card. Use one strict `cardId(input: unknown): string | null` (e.g. `14:spades`, `joker:red`), a private `CARD_BY_ID` lookup and a canonical deck-order index. Check actual object shape, integer rank and valid suit or joker color before building an ID; reject mixed standard/joker payloads, primitives and arrays rather than coercing them. Reject unknown IDs, duplicate identities and unowned selections via lookup/sets. Normalize accepted cards to the canonical frozen objects; remove played IDs with a filter. State/views/actions may safely share frozen cards, never caller-owned card objects. Copy mutable containers (hands, kitty/history, trick/lead/combos/result) at snapshot boundaries; do not expose the lookup map. Rank strengths: 3..14 as-is, 2=15, black joker=16, red joker=17. Suits affect only identity and deterministic canonical ordering, not strength. Deal three 17-card hands and three hidden kitty cards using generic shuffle with injected RNG; landlord ultimately owns 20 cards.

### 3.2 Combo grammar

A classified combo includes `category`, `count`, `coreRank` (highest rank of its main group/run), and `runLength` where applicable; wings never influence strength. A play includes the selected cards in canonical order and the evaluated combo.

| Category | Exact shape |
| --- | --- |
| single / pair / triple | 1 / 2 / 3 equal-rank cards (jokers are singles only) |
| triple-single / triple-pair | Three equal-rank cards plus 1 card / a distinct-rank pair |
| straight | At least 5 consecutive ranks, one each |
| pair-run | At least 3 consecutive ranks, two each |
| airplane | At least 2 consecutive triples, no wings |
| airplane-singles | k consecutive triples plus k single cards |
| airplane-pairs | k consecutive triples plus k distinct-rank pairs |
| four-two-singles | Four equal-rank cards plus 2 single cards |
| four-two-pairs | Four equal-rank cards plus 2 distinct-rank pairs |
| bomb | Exactly four equal-rank cards |
| rocket | Exactly the black and red joker together |

Runs use only 3..A. Group/wing cards outside a run may include 2 or jokers subject to multiplicity. A four-of-a-kind cannot masquerade as a triple plus a same-rank single. All selected cards must be consumed by exactly one combo. A mixed four-plus-two is not a bomb.

**Explicit variant decisions** (ticket leaves attachment details open): single wings are counted as cards, not necessarily different ranks (a pair may supply two singles; both jokers may be single wings). Pair wings are distinct ranks with exactly two cards each. Wings may not use any core rank, so a fourth card of a triple's core is not an attachment. Only a standalone rocket has rocket strength. For an ambiguous airplane with multiple valid cores in one selection, choose the highest valid core of that category; classify by the documented shape rather than asking the UI to choose an interpretation. Use a fixed classifier precedence: rocket, bomb, simple groups and triple attachments, straight/pair-run, bare airplane, airplane-pairs, airplane-singles, four-two-pairs, four-two-singles. Test ambiguous cases and confirm they follow this one interpretation; generated candidates must go through the same classifier. These are local house rules; keep them centralized so HPA-1066's rules sheet can reflect them.

### 3.3 Comparison and legal listing

- A free lead accepts any valid combo. Normal follow must match category and count (therefore run length) and strictly exceed the incumbent coreRank. Equal ranks never beat, regardless of suits. Different shapes, even equal card counts, cannot follow.
- Bomb beats every ordinary combo regardless of length; bombs compare by rank. Rocket beats all except itself. No ordinary play beats bomb or rocket; rocket cannot be beaten.
- `evaluateCombo(cards)` rejects malformed/duplicate/non-combo input. `beats(candidate, incumbent)` takes evaluated combos only. Centralize this classification and comparison; never let a bot bypass `checkAction`.
- `listCombos(hand)` returns one deterministic physical-card representative per legal rank multiset, not every interchangeable suit subset. Use rank buckets, enumerate group sizes and consecutive run intervals, then enumerate only feasible wing rank-count selections from the residual buckets. Deduplicate by full rank-count vector and classify using `evaluateCombo`. Take the first n cards of each rank by fixed suit order; stable output sorted by category/count/core and canonical identities. Every strategically distinct rank pattern must appear, even when a rank occurs four times in the hand. `checkAction` still accepts any owned physical cards forming a legal combo, not only the canonical representative.
- Do not scan all 2^20 physical subsets in production. A full-hand rank-submultiset test oracle (not a production algorithm) guards completeness even for large attachments; use focused 20-card wing-heavy and seeded fixtures. Use a simple rank-count key, not a shared bitmask engine.

## 4. Hand state machine and public contract

### 4.1 States and actions

Use a discriminated union, with common three hands, deal number (starts 1), and bid history for the current deal:

- `bidding`: turn, starting seat, current high bid (0..3), high bidder or null, bid history, hidden kitty. No roles/trick/score yet.
- `all-passed`: terminal for this deal, with all three recorded passes, starting seat/deal number and hidden kitty still in authoritative state; no active turn, role, trick, multiplier, result or settlement. The public view exposes own cards, counts and complete bid history, not the hidden kitty.
- `playing`: landlord seat, final bid, kitty revealed (historical public cards), shared `TrickState<LandlordPlay>`, bomb/rocket count, per-side accepted non-pass play counters (landlord vs combined farmers), capped running multiplier.
- `result`: same public play context plus final result; terminal shared trick retains last winning play and out seat.

`LandlordAction` is `{ type: 'bid'; value: 0 | 1 | 2 | 3 }` (0 = pass in bidding), `{type:'pass'}` (only during trick play), or `{type:'play'; cards: readonly LandlordCard[]}`. Every accepted transition returns a new state; rejection carries a stable reason, not a new state. Readonly state/view types, shared frozen canonical cards and independent snapshot containers protect state and views; views expose no rival hands or private kitty. No state in DOM, storage or backend.

### 4.2 Bidding

Random starting seat independently chosen on each deal using the supplied RNG. Each seat acts once clockwise. Pass is always legal on its bidding turn; a positive bid must exceed the high bid. Bid 3 immediately ends bidding; otherwise complete after all three seats act. Highest bidder becomes landlord, kitty moves into their hand and is publicly revealed, other seats become farmers, and landlord leads a fresh three-seat trick. Running multiplier starts at the winning bid. No highest bid at the end of the third pass: return the explicit `all-passed` phase, retain all three passes and the deal number, and expose no legal actions or result. The table can display “all passed” before requesting a fresh deal with `createLandlordHand(random, state.dealNumber + 1)`. The caller owns the timing and RNG stream; the new deal resets history and picks a new starting seat. No score, settlement, forced bidder, recursion or auto-bid. Repeated all-pass deals follow the same explicit transition.

### 4.3 Play and terminal scoring

For play, gate terminal/phase/turn first; validate nonempty array, well-formed unique owned identities, evaluate combo, then use shared trick checks/advance. Pass on a free lead is illegal. Two consecutive passes clear the lead and return turn to its author. A successful play removes selected cards exactly once, increments the appropriate non-pass counter (including final play), increments bomb/rocket count only for standalone bombs/rocket, and doubles multiplier capped at 32. An emptied hand ends the entire game immediately; if either farmer empties their hand both farmers win, regardless of the partner's remaining cards. No inactive-seat skipping. Preserve the winning lead and return the actual out seat.

Spring: landlord wins and total farmer non-pass plays is 0. Anti-spring: farmers win and landlord non-pass plays is exactly 1. Count plays, not cards or turns; passes do not count. Apply the spring double once at termination, after accounting for a final bomb/rocket, cap at 32. Keep raw bomb count, final bid and spring kind (`none | spring | anti-spring`) for the future multiplier breakdown even when capped. No unbounded exponent calculation; cap each doubling.

Result: landlord seat, out seat, winning side, remaining counts, winning bid, bomb/rocket count, spring kind, final multiplier, signed point deltas in seat order. Let m be the capped multiplier at unit base. If landlord wins, landlord +2m, both farmers -m; if farmers win, landlord -2m, both farmers +m. Always zero-sum; max absolute landlord loss 64 points, farmer loss 32. Later table multiplies by base stake exactly once (1/5/10 chips); engine never calls wallet. E.g. bid 3 + two bombs = 12; winning landlord spring => 24, deltas +48/-24/-24 at unit base. At cap +64/-32/-32 or -64/+32/+32.

### 4.4 Public API

Public exports from `index.ts` (module-local names intentionally parallel Big Two):

- `createLandlordHand(random: () => number, dealNumber = 1)`: new bidding state; RNG is explicit and required, including redeals. The only API that consumes RNG.
- `viewFor(state, seat)`: independent seat snapshot of own cards, counts, phase, turn, bidding history/high bid and current deal number; turn is null in `all-passed` and `result`; only after award, landlord/roles, public kitty, trick lead/passes, multiplier and counters; result only in `result` (not `all-passed`). No RNG, other hands, hidden kitty or internal future deck.
- `checkAction(view, action)`: success with evaluated combo for play or null for bid/pass; or discriminated rejection reason. Precedence terminal (`hand-over` for result; `deal-over` for all-passed) → wrong seat → wrong phase/action → invalid bid/selection/combo → shared trick check. No state mutation.
- `analyzeTurn(view)`: bidding legal bid values (ascending, incl. 0); playing legal combo entries and canPass, from the shared legality rules; inactive/terminal views expose no available actions (including all-passed). Keep owned combos available to the bot if active; classify once per generated pattern, no duplicate enumerations.
- `applyAction(state, seat, action)`: same validation/preparation path plus phase transition or shared `advanceTrick`; RNG-free, including the third pass. The caller supplies the same seeded RNG stream to successive `createLandlordHand` calls for deterministic replay.
- `suggestAction(view, profileId)`: legal deterministic bid/play/pass or null for inactive/terminal view. Hint uses the same policy as opponents. `evaluateCombo`, `beats`, `listCombos`, `scoreRound` available as pure helpers for tests and future UI. Return fresh action containers with immutable canonical cards. Do not expose direct mutating shortcuts.

No browser route or settlement adapter in this ticket. HPA-1066 can render bid options, role badges, kitty, multiplier and outcome from these views without duplicating rules.

## 5. Deterministic bots

Use only the active seat's decision view, legal options, known roles, current lead and public counts. No RNG, hidden hands, simulations of hidden opponents, LLM or external services.

### Bids and decomposition

Use an exact local `minPlays(counts)` recurrence over rank-count vectors, adapting Big Two's partition idea without its 2^n physical-subset DP. Base case: empty vector costs 0. For a nonempty vector, find the lowest occupied rank and try every generated pattern containing that rank whose counts fit the residual vector; cost is the minimum of `1 + minPlays(counts - pattern)`. Every partition contains a pattern covering that rank; singles guarantee coverage and every step strictly reduces cards. Generate the complete pattern list once per active hand, index patterns by lowest occupied rank (for a feasible residual pattern containing the residual's lowest rank, its own lowest rank must match), and share a memo by rank-count key across all queries within one suggestion. Compute lazily for play branches needing it; bidding uses the same exact count. No global cache, physical-subset table, opponent search, greedy tie-break policy or candidate shortlist. `isPreserving(entry)` is exactly `1 + minPlays(hand - entry) === minPlays(hand)`. The result is exact for partitioning one's current cards into legal free-lead combos, not a prediction of turns against opponents. Regression: `3 4 5 6 777 888 99` costs 2 (`345678` and `778899`), while largest-combo-first can cost 4 or more.

Initial bid score: red joker +4, black +3, each 2 +2, each ace +1, each four-of-kind +3, rocket synergy +2, exact compactness bonus +3 for <=6 plays, +2 for 7–8, +1 for 9–10, else 0. Apply profile bias; target bid 0 if <5, 1 for 5–8, 2 for 9–12, 3 for >=13. Bid the target when it is legal and exceeds high bid, otherwise pass. Never raise merely to avoid redeals.

### Plays (ordered policy)

1. Finish immediately if a legal move empties own hand (even against a farmer partner or using a bomb).
2. A farmer following the other farmer always passes unless step 1 applied. This overrides threats and aggressive tuning; never overtake a partner merely to improve a hand.
3. If the incumbent lead belongs to an enemy and **any enemy** has <=2 remaining cards, prefer a strong ordinary legal follow; if no ordinary follow exists, allow a bomb/rocket to interrupt the opposing lead (cheapest winning override first), or pass if no legal override exists. The threatened enemy need not be the lead author: a landlord facing a lead from Farmer A with 10 cards may bomb to prevent Farmer B with 1 card from going out. This gate does not apply to a partner's lead (step 2), nor does landlord-pressure alone permit an override when no enemy is threatened. If following a landlord immediately as farmer, choose a strong ordinary beat even without the threat; do not spend a bomb solely for pressure. If leading with a threatened enemy, prefer ordinary plays with count exceeding that enemy's remaining cards, falling back to a strong legal non-bomb. If both enemies threatened use their maximum remaining count among those with <=2. These are public-count heuristics, not a guarantee that opponents lack a beat.
4. Ordinary free lead: among all non-bomb/non-rocket legal entries, choose an exact partition-preserving move when available. If none preserves (e.g. optimal partition consists solely of multiple bombs/rocket), minimize exact residual cost within the ordinary pool rather than spending a standalone bomb/rocket gratuitously. Within the best-cost pool, preserve 2s/jokers and intact bombs where possible, then larger count / weaker core / canonical order. Singles guarantee a non-bomb lead; never pass.
5. Ordinary follow: among ordinary legal candidates within the profile ceiling, require exact partition-preserving moves (`isPreserving(entry)`), preserving control cards if possible, then cheapest core and canonical order. Pass if none qualifies. Control includes 2, jokers and breaking a held bomb. Never use a standalone bomb/rocket except finish or step 3.

Consider every legal rank-pattern candidate for the relevant policy; the per-suggestion rank-count memo shares residual work across candidates. No truncation or shortlist. Log representative full-hand and worst observed decision timings in tests; optimize rank-key work only if measured latency warrants it. Use existing IDs: Shark `tight-aggressive`, Maniac `loose-aggressive`, Rock `tight-passive`, Station `loose-passive`, Hint `hint`. Initial (bidBias, followCeiling) = Shark (0,15), Maniac (+1,17), Rock (-1,12), Station (-1,14), Hint (0,15). Ceiling applies only to ordinary follow core rank; finish/team/threat/landlord-pressure decisions override it. Test both knobs independently.

## 6. Verification and acceptance

- All combo categories, ambiguous wings, joker/2 exclusions in runs, tie comparisons, mismatched shape/length, bomb/rocket overrides, alternative suits and rejection paths covered by focused Bun tests. Verify generator completeness with a test-only independent enumeration of all rank-count sub-multisets (each count 0..held count) for targeted 20-card wing-heavy fixtures and 20 seeded full hands. Apply the tested classifier to each nonempty sub-multiset and compare exact accepted rank-pattern key sets; hand-authored rule fixtures independently verify the classifier. Include k=4/5 single-wing and k=3/4 pair-wing airplanes, and a high-submultiset-count fixture. This enumeration is not used at runtime.
- Bidding cases: 3 immediate, once per seat, wrap, visible all-passed phase, explicit redeal, invalid bid, role/kitty visibility, deterministic deals, no scoring before result; public views, turn/phase guards, pass reset, immutable snapshots, win for either farmer, spring/anti-spring and cap including final bomb.
- Bots: exact `minPlays` against an independent small-hand partition oracle and the greedy counterexample, legal decisions and deterministic tie breaks; bid strengths, tuning, finishing, farmer partner pass exception only for going out, landlord pressure, threat override gated by any enemy's remaining count (including a non-lead enemy), ordinary pass, bomb conservation; inactive and both terminal phases return null. Visibility tests ensure no private information leaks into the bot's input.
- End-to-end domain simulation: 300 seeded full games through public API with Shark/Maniac/Hint and rotating additional profiles; separate scripted redeal, landlord and farmer win paths. Verify each suggestion is accepted, deal/kitty/card conservation using an external ledger, no duplicate cards, exactly one terminal result, winning side and independent zero-sum recomputation, |landlord delta| <=64, |farmer delta| <=32. Explicitly observe and assert the complete all-passed state before creating the next deal; assert no legal actions, result or settlement. Log maximum elapsed time per `suggestAction` (including bids; separate worst 20-card fixture) and total simulation time. Count at most 162 play actions per awarded deal (54 plays with <=2 passes between), at most 3 bid actions per deal and fail test after 20 redeals per seed, never alter runtime rules to satisfy this guard. Replay representative seeds with the same RNG stream used only for creation/redeal and profile rotation; include seed and action trace on failure.
- Run focused suite, full unit/integration, lint, format, Astro typecheck and production build using commands in plan.
- MCP end-to-end acceptance: run the full-hand domain simulation via execution MCP and record its results. One desktop guest-lobby browser MCP smoke screenshot confirms the existing layout, tiles and absence of a new game entry or console errors; no separate baseline screenshot run is required because this engine has no production imports. Keep this lightweight visual check and scope diff review; no new UI automation suite. There is no UI mockup for this engine-only ticket; visual parity with HPA-1066's mockups and guest/authed chip settlement belongs to HPA-1066, not here. Do not add a temporary user-visible game route just to test this domain. No human acceptance criterion.
