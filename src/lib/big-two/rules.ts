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
 * returned cards are a canonically sorted copy; the input is never mutated.
 */
export function evaluateCombo(cards: readonly Card[]): BigTwoPlay {
	assertDistinct(cards);
	if (!SUPPORTED_COUNTS.has(cards.length)) {
		throw new Error(`unsupported play size ${cards.length}`);
	}
	const sorted = [...cards].sort(compareCards);
	const combo = cards.length === 5 ? fiveCardCombo(sorted) : smallCombo(sorted);
	return { cards: sorted, combo };
}

/**
 * Whether candidate beats the incumbent lead: only among plays of the same
 * card count (Big Two's strict guard — the shared trick core imposes none),
 * then by category strength among five-card plays, then by comparison key.
 * An equality never beats.
 */
export function beats(candidate: BigTwoPlay, lead: BigTwoPlay): boolean {
	if (candidate.combo.count !== lead.combo.count) return false;
	const categoryDiff =
		CATEGORY_STRENGTH[candidate.combo.category] - CATEGORY_STRENGTH[lead.combo.category];
	if (categoryDiff !== 0) return categoryDiff > 0;
	return compareKeys(candidate.combo.key, lead.combo.key) > 0;
}

const ENTRY_POPCOUNTS = new Set([1, 2, 3, 5]);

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

/** Stable entry order: count, then category strength, then key, then cards. */
function compareEntries(a: BigTwoComboEntry, b: BigTwoComboEntry): number {
	return (
		a.combo.count - b.combo.count ||
		CATEGORY_STRENGTH[a.combo.category] - CATEGORY_STRENGTH[b.combo.category] ||
		compareKeys(a.combo.key, b.combo.key) ||
		compareCardSequences(a.cards, b.cards)
	);
}

/**
 * Enumerate every legal combo in a hand. The hand is canonically sorted once
 * (rank 3…A then 2, suit ♦ < ♣ < ♥ < ♠) and each mask bit i refers to that
 * canonical order; every mask of popcount 1, 2, 3 or 5 is evaluated exactly
 * once (at most 8,191 masks for 13 cards). Throws on duplicate card identity
 * — including distinct objects with equal rank/suit — before enumerating; no
 * silent deduplication. Entries are ordered stably by count, strength and
 * cards, never by enumeration accidents.
 */
export function listCombos(hand: readonly Card[]): BigTwoComboEntry[] {
	assertDistinct(hand);
	const canonical = [...hand].sort(compareCards);
	const entries: BigTwoComboEntry[] = [];
	for (let mask = 1; mask < 1 << canonical.length; mask += 1) {
		if (!ENTRY_POPCOUNTS.has(popcount(mask))) continue;
		const cards: Card[] = [];
		for (let bit = 0; bit < canonical.length; bit += 1) {
			if (mask & (1 << bit)) cards.push(canonical[bit]!);
		}
		try {
			const play = evaluateCombo(cards);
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
 * 0–13, or the winner still holds cards.
 */
export function scoreRound(remaining: readonly number[], winnerSeat: SeatIndex): readonly number[] {
	if (remaining.length !== 4) throw new Error('Big Two has exactly four seats');
	for (const count of remaining) {
		if (!Number.isInteger(count) || count < 0 || count > 13) {
			throw new Error('remaining card counts must be integers 0–13');
		}
	}
	if (remaining[winnerSeat] !== 0) throw new Error('the winner must have no remaining cards');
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
