import type { Card, Rank, Suit } from '../cards';
import { rankFiveCardHand } from '../five-card-poker';
import type {
	BigTwoCombo,
	BigTwoComboCategory,
	BigTwoComboEntry,
	BigTwoPlay,
	SeatIndex,
} from './types';

const SUPPORTED_COUNTS = new Set([1, 2, 3, 5]);

/**
 * Big Two strength: suit ♦ < ♣ < ♥ < ♠ and rank 3…A with the 2 as the highest
 * card (15). Card identity is rank + suit, never object identity.
 */
const SUIT_STRENGTH: Record<Suit, number> = { diamonds: 1, clubs: 2, hearts: 3, spades: 4 };

function rankStrength(rank: Rank): number {
	return rank === 2 ? 15 : rank;
}

function cardIdentity(card: Card): string {
	return `${card.rank}:${card.suit}`;
}

/** Canonical hand order: rank 3…A then 2, suit ♦ < ♣ < ♥ < ♠. */
export function compareCards(a: Card, b: Card): number {
	return (
		rankStrength(a.rank) - rankStrength(b.rank) || SUIT_STRENGTH[a.suit] - SUIT_STRENGTH[b.suit]
	);
}

const CATEGORY_STRENGTH: Record<BigTwoComboCategory, number> = {
	single: 1,
	pair: 2,
	triple: 3,
	straight: 4,
	flush: 5,
	'full-house': 6,
	'four-of-kind': 7,
	'straight-flush': 8,
};

/**
 * Comparison keys (compared lexicographically, higher wins):
 * - single / pair: [matching rank, highest suit in the play]
 * - triple / full house / four-of-kind: [matching triple/quad rank] — kickers never count
 * - straight / flush / straight flush: [top card's Big Two rank, top card's suit]
 */
function compareKeys(a: readonly number[], b: readonly number[]): number {
	for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
		const diff = (a[i] ?? 0) - (b[i] ?? 0);
		if (diff !== 0) return diff > 0 ? 1 : -1;
	}
	return 0;
}

/**
 * The single authority for within-count strength: category first, then the
 * lexicographic comparison key. beats() and the bots' candidate ordering
 * both compose this instead of restating the tables.
 */
export function compareStrength(a: BigTwoCombo, b: BigTwoCombo): number {
	return CATEGORY_STRENGTH[a.category] - CATEGORY_STRENGTH[b.category] || compareKeys(a.key, b.key);
}

function assertDistinct(cards: readonly Card[]): void {
	const seen = new Set<string>();
	for (const card of cards) {
		const identity = cardIdentity(card);
		if (seen.has(identity)) throw new Error(`duplicate card ${identity}`);
		seen.add(identity);
	}
}

function smallCombo(cards: readonly Card[]): BigTwoCombo {
	const rank = cards[0]!.rank;
	if (!cards.every((card) => card.rank === rank)) {
		throw new Error(`mixed ranks in a ${cards.length}-card play`);
	}
	const category: BigTwoComboCategory =
		cards.length === 1 ? 'single' : cards.length === 2 ? 'pair' : 'triple';
	const key: readonly number[] =
		cards.length === 3
			? [rankStrength(rank)]
			: [rankStrength(rank), Math.max(...cards.map((card) => SUIT_STRENGTH[card.suit]))];
	return { category, count: cards.length, key };
}

function groupRank(cards: readonly Card[], size: 3 | 4): Rank {
	const counts = new Map<Rank, number>();
	for (const card of cards) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
	for (const [rank, count] of counts) if (count === size) return rank;
	throw new Error(`no group of ${size} cards`);
}

/** Top card by Big Two rank; its rank is unique within straights and flushes. */
function topCardKey(cards: readonly Card[]): readonly number[] {
	const top = cards.reduce((a, b) => (rankStrength(b.rank) > rankStrength(a.rank) ? b : a));
	return [rankStrength(top.rank), SUIT_STRENGTH[top.suit]];
}

function fiveCardCombo(cards: readonly Card[]): BigTwoCombo {
	const sharedCategory = rankFiveCardHand(cards).category;
	const hasTwo = cards.some((card) => card.rank === 2);
	let category: BigTwoComboCategory;
	switch (sharedCategory) {
		case 'straight-flush':
			// A straight flush containing a 2 (A-2-3-4-5 or 2-3-4-5-6 run) is an ordinary flush.
			category = hasTwo ? 'flush' : 'straight-flush';
			break;
		case 'straight':
			// Straights are exactly five distinct consecutive ranks 3–A; any 2 breaks them.
			if (hasTwo) throw new Error('a straight containing a 2 is not a legal Big Two combo');
			category = 'straight';
			break;
		case 'flush':
		case 'full-house':
		case 'four-of-kind':
			category = sharedCategory;
			break;
		default:
			throw new Error(`unsupported five-card category '${sharedCategory}'`);
	}
	const key: readonly number[] =
		category === 'full-house'
			? [rankStrength(groupRank(cards, 3))]
			: category === 'four-of-kind'
				? [rankStrength(groupRank(cards, 4))]
				: topCardKey(cards);
	return { category, count: 5, key };
}

/**
 * Evaluate a card selection into a BigTwoPlay, or throw when the selection is
 * not a legal Big Two combo: duplicate card identity, an unsupported count
 * (anything but 1, 2, 3 and 5) or an unsupported five-card shape (high card,
 * pair, two pair, three of a kind, or any straight containing a 2). The
 * returned cards are a canonically sorted cloned copy — fresh { rank, suit }
 * objects, never aliasing the caller's — and the input is never mutated.
 */
export function evaluateCombo(cards: readonly Card[]): BigTwoPlay {
	assertDistinct(cards);
	if (!SUPPORTED_COUNTS.has(cards.length)) {
		throw new Error(`unsupported play size ${cards.length}`);
	}
	const sorted = [...cards].sort(compareCards);
	const combo = cards.length === 5 ? fiveCardCombo(sorted) : smallCombo(sorted);
	// Clone once at the result boundary so returned entries never alias inputs.
	return { cards: sorted.map((card) => ({ rank: card.rank, suit: card.suit })), combo };
}

/**
 * Whether candidate beats the incumbent lead: only among plays of the same
 * card count (Big Two's strict guard — the shared trick core imposes none),
 * then by category strength among five-card plays, then by comparison key.
 * An equality never beats.
 */
export function beats(candidate: BigTwoPlay, lead: BigTwoPlay): boolean {
	if (candidate.combo.count !== lead.combo.count) return false;
	return compareStrength(candidate.combo, lead.combo) > 0;
}

const ENTRY_POPCOUNTS = new Set([1, 2, 3, 5]);

// Write-before-read scratch for the five-card shape gate below — per-call
// locals would allocate 1,287 times per 13-card enumeration. Not a cache:
// fully overwritten for every subset.
const CANDIDATE_RANKS = new Int32Array(5);
const CANDIDATE_SUITS = new Int32Array(4);

/**
 * Cheap five-card shape gate over canonically ordered cards. Only these
 * shapes can be legal Big Two five-card combos, so only they reach the
 * shared classifier:
 * (a) all five cards share one suit — flush / straight-flush candidates
 *     (suited 2-runs included; fiveCardCombo demotes those to flush);
 * (b) five distinct ranks 3–A spanning exactly four — straight candidates
 *     (any 2 fails the span, matching the contains-2 straight rejection);
 * (c) a 4+1 rank pattern — quad plus kicker;
 * (d) a 3+2 rank pattern — full house.
 * High-card, pair, two-pair and triple shapes are rejected by fiveCardCombo
 * anyway and skip the classifier here. The gate never decides validity —
 * passing subsets are still classified by rankFiveCardHand unchanged.
 */
function isFiveCardCandidate(cards: readonly Card[]): boolean {
	CANDIDATE_SUITS.fill(0);
	const ranks = CANDIDATE_RANKS;
	for (let i = 0; i < 5; i += 1) {
		const card = cards[i]!;
		ranks[i] = rankStrength(card.rank);
		CANDIDATE_SUITS[SUIT_STRENGTH[card.suit] - 1] += 1;
	}
	if (
		CANDIDATE_SUITS[0] === 5 ||
		CANDIDATE_SUITS[1] === 5 ||
		CANDIDATE_SUITS[2] === 5 ||
		CANDIDATE_SUITS[3] === 5
	) {
		return true;
	}
	// ranks ascend (canonical order); count equal-rank runs.
	let runs = 1;
	for (let i = 1; i < 5; i += 1) if (ranks[i] !== ranks[i - 1]) runs += 1;
	if (runs === 5) {
		// Straight candidates: five distinct ranks 3–A spanning exactly four.
		return ranks[4] !== 15 && ranks[4] - ranks[0] === 4;
	}
	// With a repeated rank, only 4+1 (quad+kicker) and 3+2 (full house) are legal.
	return runs === 2;
}

function popcount(mask: number): number {
	let count = 0;
	let rest = mask;
	while (rest) {
		rest &= rest - 1;
		count += 1;
	}
	return count;
}

function compareCardSequences(a: readonly Card[], b: readonly Card[]): number {
	const length = Math.min(a.length, b.length);
	for (let i = 0; i < length; i += 1) {
		const diff = compareCards(a[i]!, b[i]!);
		if (diff !== 0) return diff;
	}
	return a.length - b.length;
}

/** Stable entry order: count, then strength (shared comparator), then cards. */
function compareEntries(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	return (
		a.combo.count - b.combo.count ||
		compareStrength(a.combo, b.combo) ||
		compareCardSequences(a.cards, b.cards)
	);
}

/**
 * Enumerate every legal combo in a hand. The hand is canonically sorted once
 * (rank 3…A then 2, suit ♦ < ♣ < ♥ < ♠) and each mask bit i refers to that
 * canonical order; every mask of popcount 1, 2, 3 or 5 is evaluated exactly
 * once (at most 8,191 masks for 13 cards), except five-card subsets whose
 * cheap shape gate cannot produce a legal combo are skipped without the
 * classifier call. Throws before enumerating on hands over 13 cards and on
 * duplicate card identity — including distinct objects with equal rank/suit;
 * no silent deduplication. Entries are ordered stably by count, strength and cards,
 * never by enumeration accidents.
 */
export function listCombos(hand: readonly Card[]): BigTwoComboEntry[] {
	if (hand.length > 13) throw new RangeError('Big Two hands cannot exceed 13 cards');
	assertDistinct(hand);
	const canonical = [...hand].sort(compareCards);
	const entries: BigTwoComboEntry[] = [];
	// Reused materialization buffer: evaluateCombo copies before retaining.
	const subset: Card[] = [];
	for (let mask = 1; mask < 1 << canonical.length; mask += 1) {
		if (!ENTRY_POPCOUNTS.has(popcount(mask))) continue;
		subset.length = 0;
		for (let bit = 0; bit < canonical.length; bit += 1) {
			if (mask & (1 << bit)) subset.push(canonical[bit]!);
		}
		if (subset.length === 5 && !isFiveCardCandidate(subset)) continue;
		try {
			const play = evaluateCombo(subset);
			entries.push({ mask, cards: play.cards, combo: play.combo });
		} catch {
			// Unsupported shape (mixed pair, bare quad, broken straight, …): not a combo.
		}
	}
	return entries.sort(compareEntries);
}

function cardsToPoints(count: number): number {
	if (count <= 9) return count;
	if (count <= 12) return count * 2;
	return count * 3;
}

/**
 * Points each loser pays the winner: 1/card for 1–9 cards left, 2/card for
 * 10–12, 3/card for 13. Returns signed deltas for all four seats — zero-sum,
 * the winner gains the losers' sum, and the max single-seat loss is 39.
 * Throws when the seat count is wrong, any count is not an integer within
 * 0–13, the winner still holds cards, or a loser is also empty.
 */
export function scoreRound(remaining: readonly number[], winnerSeat: SeatIndex): readonly number[] {
	if (remaining.length !== 4) throw new Error('Big Two has exactly four seats');
	for (const count of remaining) {
		if (!Number.isInteger(count) || count < 0 || count > 13) {
			throw new Error('remaining card counts must be integers 0–13');
		}
	}
	if (remaining[winnerSeat] !== 0) throw new Error('the winner must have no remaining cards');
	if (remaining.some((count, seat) => seat !== winnerSeat && count === 0)) {
		throw new Error('only the winner can have no remaining cards');
	}
	let winnerDelta = 0;
	const deltas = remaining.map((count, seat) => {
		if (seat === winnerSeat) return 0;
		const points = cardsToPoints(count);
		winnerDelta += points;
		return -points;
	});
	deltas[winnerSeat] = winnerDelta;
	return deltas;
}
