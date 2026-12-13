/**
 * Deterministic Fight the Landlord bots: exact minimum-play decomposition,
 * score-based bidding and the ordered play policy (finish, farmer partner
 * pass, enemy threat/pressure, ordinary lead/follow). Pure and RNG-free: only
 * the acting seat's public decision view is consumed, every suggestion is a
 * fresh container over immutable canonical cards, and nothing here mutates
 * the view.
 */

import type { AIPersonality } from '../poker/types';
import { analyzeTurn } from './game';
import { LANDLORD_DECK, cardStrength, listCombos, rankCountsOf } from './rules';
import type {
	LandlordAction,
	LandlordBiddingView,
	LandlordCard,
	LandlordComboEntry,
	LandlordPlayingView,
	LandlordSeat,
	LandlordTurnAnalysis,
	LandlordTurnView,
} from './types';

type PlayingAnalysis = Extract<LandlordTurnAnalysis, { phase: 'playing' }>;

/** Bot profiles reuse the Hold'em personality ids plus the hint pseudo-profile. */
export type LandlordProfileId = AIPersonality | 'hint';

/** The two deterministic policy knobs; both are consumed only in ordinary play. */
export interface LandlordTuning {
	/** Added to the bid score before thresholding (-1 deflates, +1 inflates). */
	readonly bidBias: -1 | 0 | 1;
	/** Ordinary follows need a core rank at or below this ceiling. */
	readonly followCeiling: number;
}

/** Runtime-freeze TUNING (and each profile record) so no consumer can retune a bot. */
function deepFreeze<T>(value: T): T {
	for (const nested of Object.values(value as Record<string, unknown>)) {
		if (nested && typeof nested === 'object') deepFreeze(nested);
	}
	return Object.freeze(value);
}

/** Pinned initial knobs: Shark, Maniac, Rock, Station and the Hint helper. */
export const TUNING: Readonly<Record<LandlordProfileId, LandlordTuning>> = deepFreeze({
	'tight-aggressive': { bidBias: 0, followCeiling: 15 },
	'loose-aggressive': { bidBias: 1, followCeiling: 17 },
	'tight-passive': { bidBias: -1, followCeiling: 12 },
	'loose-passive': { bidBias: -1, followCeiling: 14 },
	hint: { bidBias: 0, followCeiling: 15 },
} satisfies Record<LandlordProfileId, LandlordTuning>);

/** 15 rank buckets indexed by strength - 3 (mirrors rules.ts). */
const COUNT_SLOTS = 15;

/** 5^i powers: 5^15 ≈ 3.05e10 < 2^53, so base-5 keys fit a plain number. */
const POW5: readonly number[] = Array.from({ length: COUNT_SLOTS }, (_, i) => 5 ** i);

/** Collision-free base-5 numeric rank-count key (every bucket holds 0..4). */
function stateKey(counts: readonly number[]): number {
	let key = 0;
	for (let i = 0; i < COUNT_SLOTS; i += 1) key += counts[i] * POW5[i];
	return key;
}

/** Lowest occupied rank index, or -1 for the empty vector. */
function lowestOccupied(counts: readonly number[]): number {
	for (let i = 0; i < COUNT_SLOTS; i += 1) if (counts[i] > 0) return i;
	return -1;
}

/** One partition step: a legal combo's rank-count pattern. */
interface Pattern {
	readonly counts: readonly number[];
	/** stateKey(pattern.counts), precomputed so child keys cost one subtraction. */
	readonly key: number;
}

/**
 * Patterns grouped by their lowest occupied rank. Any feasible pattern
 * covering a residual's lowest rank has that same rank as its own lowest
 * (it is zero wherever the residual is zero), so bucket lookup alone
 * enumerates every possible next play of a partition.
 */
function patternIndex(entries: readonly LandlordComboEntry[]): readonly Pattern[][] {
	const byLow: Pattern[][] = Array.from({ length: COUNT_SLOTS }, () => []);
	for (const entry of entries) {
		byLow[lowestOccupied(entry.counts)].push({
			counts: entry.counts,
			key: stateKey(entry.counts),
		});
	}
	return byLow;
}

function fitsPattern(pattern: readonly number[], counts: readonly number[]): boolean {
	for (let i = 0; i < COUNT_SLOTS; i += 1) if (pattern[i] > counts[i]) return false;
	return true;
}

function subtractPattern(counts: readonly number[], patternCounts: readonly number[]): number[] {
	const residual = new Array<number>(COUNT_SLOTS);
	for (let i = 0; i < COUNT_SLOTS; i += 1) residual[i] = counts[i] - patternCounts[i];
	return residual;
}

/**
 * Exact `minPlays` recurrence: the empty vector costs 0; otherwise every
 * pattern covering the lowest occupied rank is tried and the minimum of
 * 1 + residual cost wins. A single always exists for an occupied rank, so
 * the recursion terminates and the result is exact — never greedy. The memo
 * is shared across all queries of one suggestion.
 */
function solve(
	counts: readonly number[],
	key: number,
	byLow: readonly Pattern[][],
	memo: Map<number, number>,
): number {
	if (key === 0) return 0; // empty vector
	const cached = memo.get(key);
	if (cached !== undefined) return cached;
	const low = lowestOccupied(counts);
	let best = COUNT_SLOTS + 1; // larger than any possible cost (at most 15 occupied ranks, <= 15 plays)
	for (const pattern of byLow[low]) {
		if (!fitsPattern(pattern.counts, counts)) continue;
		// Residual keys are exact by linearity: key(counts - p) = key - key(p).
		const cost = 1 + solve(subtractPattern(counts, pattern.counts), key - pattern.key, byLow, memo);
		if (cost < best) {
			best = cost;
			if (best === 1) break; // a whole-hand combo cannot be beaten
		}
	}
	memo.set(key, best);
	return best;
}

/** Synthetic canonical hand holding exactly `counts[i]` cards of rank i + 3. */
function handForCounts(counts: readonly number[]): readonly LandlordCard[] {
	if (counts.length !== COUNT_SLOTS) {
		throw new RangeError(`counts must have ${COUNT_SLOTS} rank buckets`);
	}
	const hand: LandlordCard[] = [];
	for (let i = 0; i < COUNT_SLOTS; i += 1) {
		const need = counts[i];
		if (!Number.isInteger(need) || need < 0 || need > 4) {
			throw new RangeError('rank counts must be integers from 0 to 4');
		}
		let taken = 0;
		for (const card of LANDLORD_DECK) {
			if (taken === need) break;
			if (cardStrength(card) === i + 3) {
				hand.push(card);
				taken += 1;
			}
		}
		if (taken < need) throw new RangeError(`rank ${i + 3} does not hold ${need} physical cards`);
	}
	return hand;
}

/**
 * Exact minimum number of legal lead combos that partition a rank-count
 * vector (design §5). Standalone helper over any vector; `suggestAction`
 * shares one memo per active hand instead.
 */
export function minPlays(counts: readonly number[]): number {
	const byLow = patternIndex(listCombos(handForCounts(counts)));
	return solve(counts, stateKey(counts), byLow, new Map());
}

const isOverride = (entry: LandlordComboEntry): boolean =>
	entry.combo.category === 'bomb' || entry.combo.category === 'rocket';

/**
 * True when the hand holds exactly both jokers (an intact rocket) and the
 * play would consume one or both of them.
 */
const breaksRocket = (entry: LandlordComboEntry, held: readonly number[]): boolean =>
	held[13] === 1 && held[14] === 1 && (entry.counts[13] > 0 || entry.counts[14] > 0);

/** Fresh pass container per decision; never shared with any caller. */
const passAction = (): LandlordAction => ({ type: 'pass' });

/** Fresh play container over the entry's immutable canonical cards. */
const playAction = (entry: LandlordComboEntry): LandlordAction => ({
	type: 'play',
	cards: [...entry.cards],
});

/**
 * First minimal element. analyzeTurn's legal list preserves the canonical
 * listing order, so stable ties are canonical-order ties.
 */
function pick<E>(entries: readonly E[], better: (a: E, b: E) => number): E | undefined {
	let best: E | undefined;
	for (const entry of entries) {
		if (best === undefined || better(entry, best) < 0) best = entry;
	}
	return best;
}

/** Ordinary-lead preference: larger count, then weaker core, then canonical. */
const weakerLead = (a: LandlordComboEntry, b: LandlordComboEntry): number =>
	b.combo.count - a.combo.count || a.combo.coreRank - b.combo.coreRank;

/** Weakest qualifying beat: cheapest core, then canonical. */
const weakerBeat = (a: LandlordComboEntry, b: LandlordComboEntry): number =>
	a.combo.coreRank - b.combo.coreRank;

/** Strongest same-shape play: highest core, then canonical. */
const strongerCore = (a: LandlordComboEntry, b: LandlordComboEntry): number =>
	b.combo.coreRank - a.combo.coreRank;

/**
 * Deterministic bid: strength score (jokers, 2s, aces, quads, rocket synergy,
 * exact compactness from minPlays) plus the profile bias, then the pinned
 * thresholds 5/9/13 → 1/2/3. The target is bid only when legal and strictly
 * above the high bid — a weak hand passes even at the risk of a redeal.
 */
function suggestBid(
	view: LandlordBiddingView,
	tuning: LandlordTuning,
	bids: readonly (0 | 1 | 2 | 3)[],
): LandlordAction {
	const held = rankCountsOf(view.hand);
	const byLow = patternIndex(listCombos(view.hand));
	const plays = solve(held, stateKey(held), byLow, new Map());
	let score = 0;
	if (held[14] > 0) score += 4; // red joker
	if (held[13] > 0) score += 3; // black joker
	score += held[12] * 2; // each 2
	score += held[11]; // each ace
	for (let i = 0; i < COUNT_SLOTS; i += 1) if (held[i] === 4) score += 3;
	if (held[13] > 0 && held[14] > 0) score += 2; // rocket synergy
	score += plays <= 6 ? 3 : plays <= 8 ? 2 : plays <= 10 ? 1 : 0; // exact compactness
	score += tuning.bidBias;
	const target = (score < 5 ? 0 : score < 9 ? 1 : score < 13 ? 2 : 3) as 0 | 1 | 2 | 3;
	if (target > view.highBid && bids.includes(target)) {
		return { type: 'bid', value: target };
	}
	return { type: 'bid', value: 0 };
}

/**
 * Ordered trick-play policy. `combos` (every own rank pattern) feeds the
 * shared decomposition memo; `legal` feeds every decision. Each numbered
 * step either returns or falls through to the next.
 */
function suggestPlay(
	view: LandlordPlayingView,
	tuning: LandlordTuning,
	analysis: PlayingAnalysis,
): LandlordAction {
	const { combos, legal } = analysis;
	const handSize = view.hand.length;
	const held = rankCountsOf(view.hand);
	const ordinary = legal.filter((entry) => !isOverride(entry));
	// Listing order puts bombs before the rocket and bombs in core order.
	const overrides = legal.filter(isOverride);

	// Exact decomposition, computed lazily so only branches that need it pay;
	// one pattern index and one memo are shared by every candidate.
	let solver: ((counts: readonly number[]) => number) | null = null;
	const solveOf = (): ((counts: readonly number[]) => number) => {
		if (solver === null) {
			const byLow = patternIndex(combos);
			const memo = new Map<number, number>();
			solver = (counts) => solve(counts, stateKey(counts), byLow, memo);
		}
		return solver;
	};
	const residualCost = (entry: LandlordComboEntry): number =>
		solveOf()(subtractPattern(held, entry.counts));
	const isPreserving = (entry: LandlordComboEntry): boolean =>
		1 + residualCost(entry) === solveOf()(held);

	// Control cards: 2s, jokers, and any consumption of a held quad outside a
	// bomb play: partial use shatters the bomb, whole use (four-two, airplane
	// wings) spends it just the same.
	const bombsSpent = (entry: LandlordComboEntry): number =>
		entry.combo.category === 'bomb'
			? 0
			: entry.counts.filter((count, index) => count > 0 && held[index] === 4).length;
	const breaksBomb = (entry: LandlordComboEntry): boolean => bombsSpent(entry) > 0;
	const controlCards = (entry: LandlordComboEntry): number =>
		entry.counts[12] + entry.counts[13] + entry.counts[14];
	const isControl = (entry: LandlordComboEntry): boolean =>
		controlCards(entry) > 0 || breaksBomb(entry);
	const preservesBombRocket = (entry: LandlordComboEntry): boolean =>
		!breaksBomb(entry) && !breaksRocket(entry, held);
	// Fallback when no control-free play exists: fewest bombs spent, then
	// fewest 2/joker cards, then the step's own preference.
	const leastControl =
		(tie: (a: LandlordComboEntry, b: LandlordComboEntry) => number) =>
		(a: LandlordComboEntry, b: LandlordComboEntry): number =>
			bombsSpent(a) - bombsSpent(b) || controlCards(a) - controlCards(b) || tie(a, b);

	if (legal.length === 0) return passAction(); // following with nothing legal

	// 1. Finish: any legal play emptying the hand wins immediately, even
	// against a partner or via a bomb/rocket.
	const finisher = legal.find((entry) => entry.combo.count === handSize);
	if (finisher) return playAction(finisher);

	const lead = view.trick.lead;
	const isFarmer = view.seat !== view.landlordSeat;

	// 2. A farmer never overtakes the other farmer's lead; threats, bombs and
	// tuning are all subordinate to this.
	if (isFarmer && lead !== null && lead.seat !== view.landlordSeat) return passAction();

	// Public-count roles and threats.
	const enemySeats: readonly LandlordSeat[] = isFarmer
		? [view.landlordSeat]
		: ([0, 1, 2] as const).filter((seat) => seat !== view.landlordSeat);
	const threatened = enemySeats.filter((seat) => view.remaining[seat] <= 2);
	const anyThreatened = threatened.length > 0;

	if (lead !== null) {
		// 3a. Step 2 guarantees the incumbent lead belongs to an enemy here.
		// With any enemy (not necessarily the lead author) short on cards:
		// strong ordinary follow, else the cheapest winning override, else pass.
		if (anyThreatened) {
			const strong = pick(ordinary, strongerCore);
			if (strong) return playAction(strong);
			return overrides.length > 0 ? playAction(overrides[0]) : passAction();
		}
		// 3b. Farmer right after the landlord applies pressure with a strong
		// ordinary beat (ceiling bypassed) — never a bomb for pressure alone.
		// Pressure beats stay safe: no held bomb is broken and no part of a
		// held rocket is consumed; a non-control core is preferred, else the
		// strongest safe core, else pass.
		if (isFarmer && view.seat === (view.landlordSeat + 1) % 3 && lead.seat === view.landlordSeat) {
			const safe = ordinary.filter((entry) => !breaksBomb(entry) && !breaksRocket(entry, held));
			const calm = safe.filter((entry) => !isControl(entry));
			const choice = pick(calm.length > 0 ? calm : safe, leastControl(strongerCore));
			return choice ? playAction(choice) : passAction();
		}
	} else if (anyThreatened) {
		// 3c. Free lead against a threatened enemy: unload a combo bigger than
		// the largest threatened count, partition-preserving plays first;
		// otherwise the strongest ordinary lead. Bombs/rockets stay conserved.
		const threatCount = Math.max(...threatened.map((seat) => view.remaining[seat]));
		const over = ordinary.filter((entry) => entry.combo.count > threatCount);
		if (over.length > 0) {
			const choice = pick(
				over,
				(a, b) =>
					residualCost(a) - residualCost(b) ||
					Number(!preservesBombRocket(a)) - Number(!preservesBombRocket(b)) ||
					b.combo.count - a.combo.count ||
					b.combo.coreRank - a.combo.coreRank,
			);
			return playAction(choice ?? over[0]);
		}
		const strong = pick(
			ordinary,
			(a, b) => b.combo.coreRank - a.combo.coreRank || b.combo.count - a.combo.count,
		);
		return playAction(strong ?? legal[0]);
	}

	if (lead === null) {
		// 4. Ordinary free lead: exact partition-preserving first; if the
		// optimal partition is override-only, minimize exact residual cost
		// within the ordinary pool. Inside the best-cost pool conserve 2s,
		// jokers and intact bombs, then larger count / weaker core. Never pass.
		const preserving = ordinary.filter(isPreserving);
		let pool = preserving;
		if (pool.length === 0) {
			let bestCost = Infinity;
			for (const entry of ordinary) {
				const cost = residualCost(entry);
				if (cost < bestCost) bestCost = cost;
			}
			pool = ordinary.filter((entry) => residualCost(entry) === bestCost);
		}
		const safe = pool.filter((entry) => !isControl(entry));
		const choice = pick(safe.length > 0 ? safe : pool, leastControl(weakerLead));
		return playAction(choice ?? pool[0]);
	}

	// 5. Ordinary follow: partition-preserving ordinary beats within the
	// profile ceiling, control cards conserved, cheapest core wins; pass when
	// nothing qualifies. Never a standalone bomb/rocket here.
	const qualified = ordinary.filter(
		(entry) => entry.combo.coreRank <= tuning.followCeiling && isPreserving(entry),
	);
	const safe = qualified.filter((entry) => !isControl(entry));
	const choice = pick(safe.length > 0 ? safe : qualified, leastControl(weakerBeat));
	return choice ? playAction(choice) : passAction();
}

/**
 * Deterministic bid/play/pass for the acting seat, or null when the view
 * exposes no action (inactive, all-passed, result, or not this seat's turn).
 * Hint shares the opponent policy. Consumes analyzeTurn once; the per-
 * suggestion decomposition memo is shared across all candidates of a hand.
 */
export function suggestAction(
	view: LandlordTurnView,
	profileId: LandlordProfileId,
): LandlordAction | null {
	if (!Object.hasOwn(TUNING, profileId)) {
		throw new RangeError(`unknown profileId: ${String(profileId)}`);
	}
	const analysis = analyzeTurn(view);
	if (analysis.phase === 'inactive') return null;
	const tuning = TUNING[profileId];
	// analyzeTurn's phase mirrors the view's phase, so the analysis variant
	// identifies which view shape is in hand.
	if (analysis.phase === 'bidding') {
		return suggestBid(view as LandlordBiddingView, tuning, analysis.bids);
	}
	return suggestPlay(view as LandlordPlayingView, tuning, analysis);
}
