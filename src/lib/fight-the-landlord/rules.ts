import { createDeck, shuffleDeck } from '../cards';
import type { Suit } from '../cards';
import type {
	LandlordCard,
	LandlordCombo,
	LandlordComboCategory,
	LandlordComboEntry,
	LandlordPlay,
	LandlordWinningSide,
} from './types';

/**
 * Fight the Landlord house rules, centralized per the design: this file is
 * the single authority for card identity, rank strength, combo classification
 * and comparison, and unit-base round scoring. Bots and game transitions must
 * compose these helpers instead of restating the rules.
 */

const SUITS: readonly Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
/** 15 rank buckets indexed by strength - 3; 2 = 15, jokers 16/17. */
const COUNT_SLOTS = 15;
/** Runs (straights, pair-runs, airplanes) use only 3..A. */
const RUN_TOP_INDEX = 11;
const MAX_MULTIPLIER_CAP = 32;

interface CardEntry {
	readonly id: string;
	readonly card: LandlordCard;
	readonly strength: number;
	readonly suitOrder: number;
}

/**
 * Frozen canonical 54-card table: createDeck() plus two local jokers, ordered
 * by strength ascending (3..A, then 2s, then jokers) and by fixed suit order
 * within each rank. Suits affect only identity and this ordering, never
 * strength.
 */
function buildCanonicalTable(): readonly CardEntry[] {
	const entries: CardEntry[] = createDeck().map((card) => ({
		id: `${card.rank}:${card.suit}`,
		card: Object.freeze({ rank: card.rank, suit: card.suit }),
		strength: card.rank === 2 ? 15 : card.rank,
		suitOrder: SUITS.indexOf(card.suit),
	}));
	entries.sort((a, b) => a.strength - b.strength || a.suitOrder - b.suitOrder);
	entries.push(
		{ id: 'joker:black', card: Object.freeze({ joker: 'black' }), strength: 16, suitOrder: 0 },
		{ id: 'joker:red', card: Object.freeze({ joker: 'red' }), strength: 17, suitOrder: 0 },
	);
	return entries;
}

const CANONICAL_TABLE = buildCanonicalTable();

/** The frozen canonical deck in deterministic canonical order. */
export const LANDLORD_DECK: readonly LandlordCard[] = Object.freeze(
	CANONICAL_TABLE.map((entry) => entry.card),
);

const CARD_BY_ID: ReadonlyMap<string, LandlordCard> = new Map(
	CANONICAL_TABLE.map((entry) => [entry.id, entry.card]),
);

const CARD_INDEX: ReadonlyMap<string, number> = new Map(
	CANONICAL_TABLE.map((entry, index) => [entry.id, index]),
);

/**
 * Strict card identity: `14:spades` / `joker:red`. Checks the actual object
 * shape (exact own key set via Reflect.ownKeys, so non-enumerable extras and
 * symbols are seen; no arrays or primitives), integer rank 2..14 and a valid
 * suit or joker color; mixed standard/joker payloads — including inherited
 * properties, which own-key checks alone would miss — are rejected rather
 * than coerced. Returns null for anything invalid.
 */
export function cardId(input: unknown): string | null {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
	const record = input as Record<string, unknown>;
	const keys = Reflect.ownKeys(record);
	if (keys.includes('joker')) {
		if (keys.length !== 1) return null;
		// Read once: a getter could otherwise return a different value per read.
		const joker = record.joker;
		if (typeof joker !== 'string') return null;
		if ('rank' in record || 'suit' in record) return null;
		return joker === 'black' || joker === 'red' ? `joker:${joker}` : null;
	}
	if (keys.length !== 2 || !keys.includes('rank') || !keys.includes('suit') || 'joker' in record) {
		return null;
	}
	const { rank, suit } = record;
	if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 2 || rank > 14) return null;
	if (typeof suit !== 'string' || !SUITS.includes(suit as Suit)) return null;
	return `${rank}:${suit}`;
}

/** Normalize any accepted card payload to its frozen canonical instance. */
export function toLandlordCard(input: unknown): LandlordCard | null {
	const id = cardId(input);
	if (id === null) return null;
	return CARD_BY_ID.get(id) ?? null;
}

/**
 * Normalize a card selection: null unless every element is a well-formed
 * unique card identity. Accepted cards become frozen canonical instances, so
 * caller-owned objects are never retained.
 */
export function normalizeCards(input: unknown): readonly LandlordCard[] | null {
	if (!Array.isArray(input) || input.length === 0) return null;
	const cards: LandlordCard[] = [];
	const seen = new Set<string>();
	for (const item of input) {
		const id = cardId(item);
		if (id === null || seen.has(id)) return null;
		seen.add(id);
		const canonical = CARD_BY_ID.get(id);
		if (!canonical) return null;
		cards.push(canonical);
	}
	return cards;
}

/**
 * Normalize a seat's selection against its own hand: null unless every
 * element is a well-formed unique identity the hand actually owns (checked
 * against the hand's ID set, so caller payload shapes never matter).
 * Returns frozen canonical instances; caller objects are never retained.
 */
export function normalizeOwnedSelection(
	hand: readonly LandlordCard[],
	selection: unknown,
): readonly LandlordCard[] | null {
	const cards = normalizeCards(selection);
	if (!cards) return null;
	const owned = new Set(hand.map((card) => cardId(card) as string));
	return cards.every((card) => owned.has(cardId(card) as string)) ? cards : null;
}

/**
 * Remove played cards from a hand by identity filter. Pure: returns a new
 * array and never mutates the input hand.
 */
export function removeCardsByIds(
	hand: readonly LandlordCard[],
	played: readonly LandlordCard[],
): readonly LandlordCard[] {
	const playedIds = new Set(played.map((card) => cardId(card) as string));
	return hand.filter((card) => !playedIds.has(cardId(card) as string));
}

/** Rank strength: 3..14 as-is, 2 = 15, black joker = 16, red joker = 17. */
export function cardStrength(card: LandlordCard): number {
	if ('joker' in card) return card.joker === 'red' ? 17 : 16;
	return card.rank === 2 ? 15 : card.rank;
}

/** 15-element rank-count vector, index = strength - 3. */
export function rankCountsOf(cards: readonly LandlordCard[]): number[] {
	const counts = new Array<number>(COUNT_SLOTS).fill(0);
	for (const card of cards) counts[cardStrength(card) - 3] += 1;
	return counts;
}

/** Deterministic rank-count key for deduplication and memoization. */
export function rankCountKey(counts: readonly number[]): string {
	return counts.join(',');
}

/** Shuffle the canonical deck with an injected RNG (used for dealing). */
export function shuffleLandlordDeck(random: () => number): LandlordCard[] {
	return shuffleDeck(LANDLORD_DECK, random);
}

function comboOf(
	category: LandlordComboCategory,
	count: number,
	coreRank: number,
	runLength: number,
): LandlordCombo {
	return { category, count, coreRank, runLength };
}

interface RunShape {
	readonly top: number;
	readonly length: number;
}

/** Every occupied bucket holds exactly `per` cards, consecutive, within 3..A. */
function uniformRun(counts: readonly number[], per: number, minLength: number): RunShape | null {
	const indices: number[] = [];
	for (let i = 0; i < counts.length; i += 1) {
		if (counts[i] > 0) indices.push(i);
	}
	if (indices.length < minLength || indices[indices.length - 1] > RUN_TOP_INDEX) return null;
	const bottom = indices[0];
	const top = indices[indices.length - 1];
	if (top - bottom + 1 !== indices.length) return null;
	if (!indices.every((i) => counts[i] === per)) return null;
	return { top, length: indices.length };
}

/** Sum of counts outside the consecutive window ending at `top` (length `span`). */
function residualSum(counts: readonly number[], top: number, span: number): number {
	let sum = 0;
	for (let i = 0; i < counts.length; i += 1) {
		if (i < top - span + 1 || i > top) sum += counts[i];
	}
	return sum;
}

/**
 * Highest top index of k consecutive buckets holding exactly three cards, or
 * null. Core ranks must hold exactly three so no residual card of a core rank
 * can remain (wings may not use a core rank).
 */
function highestConsecutiveTriples(counts: readonly number[], k: number): number | null {
	for (let top = RUN_TOP_INDEX; top - k + 1 >= 0; top -= 1) {
		let full = true;
		for (let i = top - k + 1; i <= top && full; i += 1) full = counts[i] === 3;
		if (full) return top;
	}
	return null;
}

/** Pair buckets outside the core window, or -1 if any other residual exists. */
function residualPairs(counts: readonly number[], top: number, span: number): number {
	let pairs = 0;
	for (let i = 0; i < counts.length; i += 1) {
		if (i >= top - span + 1 && i <= top) continue;
		if (counts[i] === 2) pairs += 1;
		else if (counts[i] > 0) return -1;
	}
	return pairs;
}

/**
 * Fixed classification precedence: rocket, bomb, simple groups and triple
 * attachments, straight/pair-run, bare airplane, airplane-pairs,
 * airplane-singles, four-two-pairs, four-two-singles. For ambiguous airplane
 * cores the highest valid core wins. Takes the rank-count vector of already
 * normalized (duplicate-free, physically valid) cards.
 */
function classifyCounts(counts: readonly number[]): LandlordCombo | null {
	const total = counts.reduce((sum, n) => sum + n, 0);
	if (total === 0) return null;

	// Rocket: exactly the black and red joker together.
	if (total === 2 && counts[13] === 1 && counts[14] === 1) {
		return comboOf('rocket', 2, 17, 0);
	}

	// Bomb: exactly four equal-rank cards (a mixed four-plus-two is not one).
	const quad = counts.indexOf(4);
	if (total === 4 && quad >= 0) return comboOf('bomb', 4, quad + 3, 0);

	if (total === 1) return comboOf('single', 1, counts.indexOf(1) + 3, 0);
	if (total === 2 && counts.indexOf(2) >= 0) return comboOf('pair', 2, counts.indexOf(2) + 3, 0);
	if (total === 3 && counts.indexOf(3) >= 0) return comboOf('triple', 3, counts.indexOf(3) + 3, 0);
	if (total === 4) {
		const triple = counts.indexOf(3);
		// A fourth card of a triple's core makes a bomb, never an attachment.
		if (triple >= 0 && counts.indexOf(1) >= 0) return comboOf('triple-single', 4, triple + 3, 0);
		return null;
	}
	if (total === 5) {
		const triple = counts.indexOf(3);
		// Other five-card shapes (notably 5-rank straights) fall through below.
		if (triple >= 0 && counts.indexOf(2) >= 0) return comboOf('triple-pair', 5, triple + 3, 0);
	}

	const straight = uniformRun(counts, 1, 5);
	if (straight) return comboOf('straight', total, straight.top + 3, straight.length);

	const pairRun = uniformRun(counts, 2, 3);
	if (pairRun) return comboOf('pair-run', total, pairRun.top + 3, pairRun.length);

	const airplane = uniformRun(counts, 3, 2);
	if (airplane) return comboOf('airplane', total, airplane.top + 3, airplane.length);

	// Airplane-pairs: k consecutive triples plus k distinct-rank pairs.
	if (total >= 10 && total % 5 === 0) {
		const k = total / 5;
		const top = highestConsecutiveTriples(counts, k);
		if (top !== null && residualPairs(counts, top, k) === k) {
			return comboOf('airplane-pairs', total, top + 3, k);
		}
	}

	// Airplane-singles: k consecutive triples plus k cards of any ranks.
	// Residual total is exactly k by construction (4k - 3k).
	if (total >= 8 && total % 4 === 0) {
		const k = total / 4;
		const top = highestConsecutiveTriples(counts, k);
		if (top !== null) return comboOf('airplane-singles', total, top + 3, k);
	}

	// Four-two-pairs: quad plus two distinct-rank pairs (wings, not a bomb).
	if (total === 8 && quad >= 0 && residualPairs(counts, quad, 1) === 2) {
		return comboOf('four-two-pairs', 8, quad + 3, 0);
	}

	// Four-two-singles: quad plus any two cards of non-core ranks.
	if (total === 6 && quad >= 0 && residualSum(counts, quad, 1) === 2) {
		return comboOf('four-two-singles', 6, quad + 3, 0);
	}

	return null;
}

const byCanonicalOrder = (a: LandlordCard, b: LandlordCard): number => {
	const aId = cardId(a) as string;
	const bId = cardId(b) as string;
	return (CARD_INDEX.get(aId) as number) - (CARD_INDEX.get(bId) as number);
};

/**
 * Evaluate a card selection into a play: rejects malformed payloads,
 * duplicate identities and non-combo shapes with null. Accepted cards are
 * frozen canonical instances in canonical order; caller objects are never
 * retained.
 */
export function evaluateCombo(input: unknown): LandlordPlay | null {
	const cards = normalizeCards(input);
	if (!cards) return null;
	const combo = classifyCounts(rankCountsOf(cards));
	if (!combo) return null;
	return { cards: [...cards].sort(byCanonicalOrder), combo };
}

/**
 * Stable listing order: category, count, core rank, then canonical card
 * identities element by element. The rank-count key alone can order ties
 * against physical card order (e.g. 3334 vs 3335 singles wings), so the
 * representative cards themselves decide.
 */
const compareEntries = (a: LandlordComboEntry, b: LandlordComboEntry): number => {
	if (a.combo.category !== b.combo.category) return a.combo.category < b.combo.category ? -1 : 1;
	if (a.combo.count !== b.combo.count) return a.combo.count - b.combo.count;
	if (a.combo.coreRank !== b.combo.coreRank) return a.combo.coreRank - b.combo.coreRank;
	const shared = Math.min(a.cards.length, b.cards.length);
	for (let i = 0; i < shared; i += 1) {
		const order = byCanonicalOrder(a.cards[i], b.cards[i]);
		if (order !== 0) return order;
	}
	return a.cards.length - b.cards.length;
};

/**
 * Every legal rank pattern of a hand as one deterministic canonical
 * representative. Rank buckets are enumerated constructively — direct groups,
 * consecutive run intervals and feasible residual wing allocations over
 * rank-count vectors, never all physical subsets — deduplicated by full
 * rank-count key, then classified through the single `evaluateCombo`
 * classifier. Held quads may supply any smaller group of their rank; wings
 * never touch a core rank. Entries are sorted by category, count, core rank
 * and canonical identities. Throws on malformed or duplicate input; an empty
 * hand lists nothing.
 */
export function listCombos(hand: readonly LandlordCard[]): LandlordComboEntry[] {
	if (!Array.isArray(hand)) {
		throw new RangeError('listCombos requires an array of unique, valid Landlord cards');
	}
	if (hand.length === 0) return [];
	const cards = normalizeCards(hand);
	if (!cards) throw new RangeError('listCombos requires an array of unique, valid Landlord cards');
	if (cards.length > 20) throw new RangeError('Fight the Landlord hands cannot exceed 20 cards');
	const canonical = [...cards].sort(byCanonicalOrder);
	const held = rankCountsOf(canonical);
	const buckets: LandlordCard[][] = Array.from({ length: COUNT_SLOTS }, () => []);
	for (const card of canonical) buckets[cardStrength(card) - 3].push(card);

	// Candidate rank-count vectors, deduplicated by full key (generation
	// paths overlap, e.g. a bare airplane vector is also a k-triple window
	// whose wings are all triples of the remaining core ranks).
	const seen = new Set<string>();
	const vectors: number[][] = [];
	const addVector = (counts: number[]): void => {
		const key = rankCountKey(counts);
		if (!seen.has(key)) {
			seen.add(key);
			vectors.push(counts);
		}
	};
	const zeros = (): number[] => new Array<number>(COUNT_SLOTS).fill(0);

	// Singles, pairs, triples and bombs; a held quad also supplies every
	// smaller group of its rank.
	for (let i = 0; i < COUNT_SLOTS; i += 1) {
		for (let size = 1; size <= held[i]; size += 1) {
			const counts = zeros();
			counts[i] = size;
			addVector(counts);
		}
	}
	if (held[13] > 0 && held[14] > 0) {
		const counts = zeros();
		counts[13] = 1;
		counts[14] = 1;
		addVector(counts);
	}

	// Consecutive run cores over 3..A: straights, pair-runs, bare airplanes.
	const addRunCores = (per: number, minLen: number, maxLen: number): void => {
		for (let a = 0; a + minLen - 1 <= RUN_TOP_INDEX; a += 1) {
			for (let len = minLen; len <= maxLen && a + len - 1 <= RUN_TOP_INDEX; len += 1) {
				let full = true;
				for (let t = a; t < a + len && full; t += 1) full = held[t] >= per;
				// Extending cannot recover an exhausted bucket.
				if (!full) break;
				const counts = zeros();
				for (let t = a; t < a + len; t += 1) counts[t] = per;
				addVector(counts);
			}
		}
	};
	addRunCores(1, 5, 12);
	addRunCores(2, 3, 10);
	addRunCores(3, 2, 6);

	// Residual rank indices outside the inclusive core window.
	const residualRanks = (from: number, to: number): number[] => {
		const ranks: number[] = [];
		for (let i = 0; i < COUNT_SLOTS; i += 1) {
			if (i < from || i > to) ranks.push(i);
		}
		return ranks;
	};

	// Feasible allocations of `need` single cards (counted as cards, so a pair
	// may supply two) over residual ranks within held caps.
	const addSingleWings = (
		base: number[],
		ranks: readonly number[],
		at: number,
		need: number,
	): void => {
		if (need === 0) {
			addVector([...base]);
			return;
		}
		if (at === ranks.length) return;
		const rank = ranks[at];
		for (let w = 0; w <= Math.min(held[rank], need); w += 1) {
			base[rank] = w;
			addSingleWings(base, ranks, at + 1, need - w);
		}
		base[rank] = 0;
	};

	// Feasible choices of `need` distinct-rank pairs over residual ranks.
	const addPairWings = (
		base: number[],
		ranks: readonly number[],
		at: number,
		need: number,
	): void => {
		if (need === 0) {
			addVector([...base]);
			return;
		}
		for (let idx = at; idx < ranks.length; idx += 1) {
			const rank = ranks[idx];
			if (held[rank] < 2) continue;
			base[rank] = 2;
			addPairWings(base, ranks, idx + 1, need - 1);
			base[rank] = 0;
		}
	};

	const addAttached = (
		from: number,
		to: number,
		per: number,
		singles: number,
		pairs: number,
	): void => {
		const base = zeros();
		for (let i = from; i <= to; i += 1) base[i] = per;
		const ranks = residualRanks(from, to);
		if (singles > 0) addSingleWings(base, ranks, 0, singles);
		if (pairs > 0) addPairWings(base, ranks, 0, pairs);
	};

	// Triple attachments: triple-single and triple-pair (k = 1).
	for (let i = 0; i < COUNT_SLOTS; i += 1) {
		if (held[i] >= 3) addAttached(i, i, 3, 1, 1);
	}

	// Airplane attachments: k consecutive triples (k = 2..5) plus k single
	// cards, or k distinct-rank pairs for k = 2..4.
	for (let k = 2; k <= 5; k += 1) {
		for (let to = RUN_TOP_INDEX; to - k + 1 >= 0; to -= 1) {
			const from = to - k + 1;
			let full = true;
			for (let i = from; i <= to && full; i += 1) full = held[i] >= 3;
			if (full) addAttached(from, to, 3, k, k <= 4 ? k : 0);
		}
	}

	// Four-two attachments: a held quad plus two single cards or two
	// distinct-rank pairs, never a core-rank wing.
	for (let i = 0; i < COUNT_SLOTS; i += 1) {
		if (held[i] === 4) addAttached(i, i, 4, 2, 2);
	}

	// One canonical representative per unique vector: the first cards of each
	// rank bucket in fixed canonical order, classified by the single classifier.
	const entries: LandlordComboEntry[] = [];
	for (const counts of vectors) {
		const selection: LandlordCard[] = [];
		for (let i = 0; i < COUNT_SLOTS; i += 1) {
			for (let t = 0; t < counts[i]; t += 1) selection.push(buckets[i][t]);
		}
		const play = evaluateCombo(selection);
		if (!play) continue;
		entries.push({ cards: play.cards, combo: play.combo, counts, key: rankCountKey(counts) });
	}
	return entries.sort(compareEntries);
}

/**
 * Strict follow comparison over evaluated combos only: ordinary plays need
 * the same category, count (run length) and a strictly higher coreRank —
 * equality never beats, suits are irrelevant. Bombs override any ordinary
 * combo across lengths and compare by core rank; the rocket overrides
 * everything except another rocket, which never beats it.
 */
export function beats(candidate: LandlordPlay, incumbent: LandlordPlay): boolean {
	const candidateCombo = candidate.combo;
	const incumbentCombo = incumbent.combo;
	if (candidateCombo.category === 'rocket') return incumbentCombo.category !== 'rocket';
	if (incumbentCombo.category === 'rocket') return false;
	if (candidateCombo.category === 'bomb') {
		if (incumbentCombo.category !== 'bomb') return true;
		return candidateCombo.coreRank > incumbentCombo.coreRank;
	}
	if (incumbentCombo.category === 'bomb') return false;
	return (
		candidateCombo.category === incumbentCombo.category &&
		candidateCombo.count === incumbentCombo.count &&
		candidateCombo.coreRank > incumbentCombo.coreRank
	);
}

/**
 * Pure unit-base scoring: m = finalMultiplier at unit stake. Landlord win
 * pays +2m with each farmer at -m; farmer win costs the landlord -2m with
 * each farmer at +m. Always zero-sum; at the cap 32 the landlord's loss is
 * bounded by 64 points and a farmer's by 32. The table applies the base stake
 * exactly once on top of this; the engine never calls the wallet.
 */
export function scoreRound(
	landlordSeat: number,
	winningSide: LandlordWinningSide,
	finalMultiplier: number,
): readonly [number, number, number] {
	if (landlordSeat !== 0 && landlordSeat !== 1 && landlordSeat !== 2) {
		throw new RangeError('landlordSeat must be 0, 1 or 2');
	}
	if (winningSide !== 'landlord' && winningSide !== 'farmers') {
		throw new RangeError("winningSide must be 'landlord' or 'farmers'");
	}
	if (
		!Number.isInteger(finalMultiplier) ||
		finalMultiplier < 1 ||
		finalMultiplier > MAX_MULTIPLIER_CAP
	) {
		throw new RangeError(`finalMultiplier must be an integer from 1 to ${MAX_MULTIPLIER_CAP}`);
	}
	const landlordDelta = winningSide === 'landlord' ? 2 * finalMultiplier : -2 * finalMultiplier;
	const farmerDelta = -landlordDelta / 2;
	const deltas: [number, number, number] = [farmerDelta, farmerDelta, farmerDelta];
	deltas[landlordSeat] = landlordDelta;
	return deltas;
}
