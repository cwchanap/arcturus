import type { AIPersonality } from '../poker/types';
import { analyzeTurn } from './game';
import { compareCards, compareStrength } from './rules';
import type { BigTwoAction, BigTwoComboCategory, BigTwoComboEntry, BigTwoTurnView } from './types';

/** Bot profiles reuse the Hold'em personality ids plus the hint pseudo-profile. */
export type BigTwoProfileId = AIPersonality | 'hint';

/** The two deterministic policy knobs; both are consumed only in ordinary play. */
export interface BigTwoTuning {
	/** 1 holds control cards back on ordinary plays; 0 spends them aggressively. */
	readonly holdControl: 0 | 1;
	/** Non-control 1–3-card follows with a higher highest rank are passed. */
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
export const TUNING: Readonly<Record<BigTwoProfileId, BigTwoTuning>> = deepFreeze({
	'tight-aggressive': { holdControl: 1, followCeiling: 14 },
	'loose-aggressive': { holdControl: 0, followCeiling: 14 },
	'tight-passive': { holdControl: 1, followCeiling: 10 },
	'loose-passive': { holdControl: 1, followCeiling: 12 },
	hint: { holdControl: 1, followCeiling: 14 },
} satisfies Record<BigTwoProfileId, BigTwoTuning>);

/** A strong five-card incumbent: full house or stronger — never a 2-containing flush. */
const STRONG_FIVE_CARDS = new Set<BigTwoComboCategory>([
	'full-house',
	'four-of-kind',
	'straight-flush',
]);

/** Final tie-break: canonical card IDs, i.e. positions in the canonical hand order. */
function compareCanonical(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	const length = Math.min(a.cards.length, b.cards.length);
	for (let i = 0; i < length; i += 1) {
		const diff = compareCards(a.cards[i]!, b.cards[i]!);
		if (diff !== 0) return diff;
	}
	return a.cards.length - b.cards.length;
}

/** Ordinary-lead preference: larger count, then weaker strength, then weaker IDs. */
function weakerLead(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	return (
		b.combo.count - a.combo.count || compareStrength(a.combo, b.combo) || compareCanonical(a, b)
	);
}

/** Strongest same-count beat, ties by weaker canonical IDs. */
function strongerBeat(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	return -compareStrength(a.combo, b.combo) || compareCanonical(a, b);
}

/** Weakest same-count beat, ties by weaker canonical IDs. */
function weakerBeat(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	return compareStrength(a.combo, b.combo) || compareCanonical(a, b);
}

function pick(
	entries: readonly BigTwoComboEntry[],
	better: (a: BigTwoComboEntry, b: BigTwoComboEntry) => number,
): BigTwoComboEntry | undefined {
	return entries.reduce<BigTwoComboEntry | undefined>(
		(best, entry) => (best === undefined || better(entry, best) < 0 ? entry : best),
		undefined,
	);
}

/** A control combo holds a 2 or is a five-card full house or stronger. */
function isControl(entry: BigTwoComboEntry): boolean {
	return STRONG_FIVE_CARDS.has(entry.combo.category) || entry.cards.some((card) => card.rank === 2);
}

/** Highest card strength in the combo (3–14, with the 2 as 15). */
function highestRank(entry: BigTwoComboEntry): number {
	let highest = 0;
	for (const card of entry.cards) {
		const strength = card.rank === 2 ? 15 : card.rank;
		if (strength > highest) highest = strength;
	}
	return highest;
}

/**
 * Exact minimum remaining plays: memoized subset recurrence over the same
 * canonical masks listCombos produced. cost(0)=0; every nonempty mask tries
 * the combos containing its lowest set bit (singles guarantee coverage), so
 * at most 2^handSize — 8,192 for a full hand — states, computed bottom-up
 * once and reused for every candidate residual cost. Typed-array core: a
 * Uint8Array cost table and per-low-bit plain arrays of combo masks.
 */
function costTable(combos: readonly BigTwoComboEntry[], handSize: number): Uint8Array {
	if (handSize > 13) throw new RangeError('Big Two hands cannot exceed 13 cards');
	const byLowBit: number[][] = Array.from({ length: handSize }, () => []);
	for (const entry of combos) {
		const low = entry.mask & -entry.mask;
		byLowBit[31 - Math.clz32(low)].push(entry.mask);
	}
	const cost = new Uint8Array(1 << handSize);
	for (let mask = 1; mask < 1 << handSize; mask += 1) {
		let best = handSize + 1;
		for (const entryMask of byLowBit[31 - Math.clz32(mask & -mask)]) {
			if ((entryMask & mask) !== entryMask) continue;
			const rest = cost[mask & ~entryMask] + 1;
			if (rest < best) best = rest;
		}
		cost[mask] = best;
	}
	return cost;
}

/** Optimal combo grouping for display: minimum-play groups, small ones left. */
export type BigTwoDecomposition = readonly BigTwoComboEntry[];

/**
 * Rebuilds one minimum-play partition from the same costTable the Hint policy
 * uses: starting from the full mask, take in stable engine order the first
 * entry that fits the remaining mask and keeps the residual cost optimal, emit
 * it, and clear its bits. Groups come back sorted ascending by card count
 * (ties by engine strength, then canonical card order) so display reads them
 * left to right. Throws RangeError when no legal partition exists or
 * reconstruction cannot advance.
 */
export function decompose(
	combos: readonly BigTwoComboEntry[],
	handSize: number,
): BigTwoDecomposition {
	const cost = costTable(combos, handSize);
	let mask = (1 << handSize) - 1;
	if (cost[mask] > handSize) throw new RangeError('Hand cannot be partitioned into legal combos');
	const groups: BigTwoComboEntry[] = [];
	while (mask !== 0) {
		const choice = combos.find(
			(entry) => (mask & entry.mask) === entry.mask && cost[mask & ~entry.mask] + 1 === cost[mask],
		);
		if (!choice) throw new RangeError('Combo reconstruction cannot advance');
		groups.push(choice);
		mask &= ~choice.mask;
	}
	return groups.sort(
		(a, b) =>
			a.cards.length - b.cards.length ||
			compareStrength(a.combo, b.combo) ||
			compareCanonical(a, b),
	);
}

/** The recurrence as a mask → cost Map over every subset of the hand. */
export function computeMinPlays(
	combos: readonly BigTwoComboEntry[],
	handSize: number,
): Map<number, number> {
	const cost = new Map<number, number>();
	const table = costTable(combos, handSize);
	for (let mask = 0; mask < table.length; mask += 1) cost.set(mask, table[mask]);
	return cost;
}

const PASS: BigTwoAction = Object.freeze({ type: 'pass' });

function playAction(entry: BigTwoComboEntry): BigTwoAction {
	// Fresh cards so the returned action never shares objects with any view.
	return { type: 'play', cards: entry.cards.map((card) => ({ ...card })) };
}

/**
 * Deterministic Big Two move choice: finish, mandated 3♦ opener, threat
 * response, then ordinary lead/follow shaped by the profile's two knobs.
 * Consumes analyzeTurn exactly once — its masks feed the minimum-play memo
 * and its legal subset feeds every choice. No RNG, no hidden cards, no
 * search across opponent turns; returns null for an inactive view.
 */
export function suggestAction(
	view: BigTwoTurnView,
	profileId: BigTwoProfileId,
): BigTwoAction | null {
	const analysis = analyzeTurn(view);
	// Inactive views keep their full combo list for decomposition but expose
	// no legal plays and no pass — not actionable, so no suggestion.
	if (analysis.legal.length === 0 && !analysis.canPass) return null;
	const tuning = TUNING[profileId];
	const handSize = view.hand.length;
	const full = (1 << handSize) - 1;
	// The memo is computed lazily, so only the branches that need it pay for
	// it: threat-lead residual minimisation and ordinary lead/follow. Finish,
	// the mandated opener and threat-follows never trigger it.
	let cost: Uint8Array | null = null;
	const minPlays = (): Uint8Array => {
		if (cost === null) cost = costTable(analysis.combos, handSize);
		return cost;
	};
	const isPreserving = (entry: BigTwoComboEntry): boolean => {
		const table = minPlays();
		return 1 + table[full & ~entry.mask] === table[full];
	};

	// 1. Finish: emptying the hand wins immediately, regardless of all filters.
	const finisher = analysis.legal.find((entry) => entry.cards.length === handSize);
	if (finisher) return playAction(finisher);

	// 2. First lead: the mandated 3♦ opener, largest then weakest; tuning and
	// decomposition are ignored.
	if (view.firstPlay) {
		const opener = pick(
			analysis.legal.filter((entry) =>
				entry.cards.some((card) => card.rank === 3 && card.suit === 'diamonds'),
			),
			weakerLead,
		);
		return opener ? playAction(opener) : null;
	}

	let threat = 0;
	view.remaining.forEach((count, seat) => {
		if (seat !== view.seat && (count === 1 || count === 2) && count > threat) threat = count;
	});
	const leading = view.trick.lead === null;

	// 3. Threat: tuning is ignored and decompositions may break.
	if (threat > 0) {
		if (leading) {
			const over = analysis.legal.filter((entry) => entry.combo.count > threat);
			if (over.length > 0) {
				const table = minPlays();
				const choice = pick(
					over,
					(a, b) => table[full & ~a.mask] - table[full & ~b.mask] || weakerLead(a, b),
				);
				return playAction(choice ?? over[0]);
			}
			const choice = pick(
				analysis.legal,
				(a, b) => b.combo.count - a.combo.count || strongerBeat(a, b),
			);
			// A free lead keeps every combo legal, so the fallback cannot fire.
			return playAction(choice ?? analysis.legal[0]);
		}
		const beat = pick(analysis.legal, strongerBeat);
		return beat ? playAction(beat) : PASS;
	}

	// 4. Ordinary free lead: only partition-preserving moves, the holdControl
	// subset if nonempty, else all preserving moves; never a pass.
	if (leading) {
		const preserving = analysis.legal.filter(isPreserving);
		const preferred = preserving.filter((entry) =>
			tuning.holdControl === 1 ? !isControl(entry) : isControl(entry),
		);
		const pool = preferred.length > 0 ? preferred : preserving;
		// pool is non-empty: some optimal-partition combo always survives the filters.
		return playAction(pick(pool, weakerLead) ?? pool[0]);
	}

	// 5. Ordinary follow: preserving beats under both knobs, else pass. With
	// holdControl, only a five-card control beat of a full-house-or-stronger
	// incumbent may stay; the ceiling never reaches five-card or permitted
	// control follows.
	const strongIncumbent = STRONG_FIVE_CARDS.has(view.trick.lead!.play.combo.category);
	const pool = analysis.legal.filter(isPreserving).filter((entry) => {
		if (
			tuning.holdControl === 1 &&
			isControl(entry) &&
			!(entry.combo.count === 5 && strongIncumbent)
		) {
			return false;
		}
		return (
			entry.combo.count === 5 || isControl(entry) || highestRank(entry) <= tuning.followCeiling
		);
	});
	const beat = pick(pool, weakerBeat);
	return beat ? playAction(beat) : PASS;
}
