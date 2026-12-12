import { describe, expect, test } from 'bun:test';
import type { Card, Rank, Suit } from '../cards';
import { beats, evaluateCombo, listCombos, scoreRound } from './rules';
import type { BigTwoComboEntry } from './types';

function card(rank: Rank, suit: Suit): Card {
	return { rank, suit };
}

const d = (rank: Rank) => card(rank, 'diamonds');
const c = (rank: Rank) => card(rank, 'clubs');
const h = (rank: Rank) => card(rank, 'hearts');
const s = (rank: Rank) => card(rank, 'spades');

function categoryCounts(entries: readonly BigTwoComboEntry[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const entry of entries) {
		counts[entry.combo.category] = (counts[entry.combo.category] ?? 0) + 1;
	}
	return counts;
}

/** Assert every entry's mask and its exact hand-counted canonical card set. */
function expectExactEntries(
	entries: readonly BigTwoComboEntry[],
	expected: readonly (readonly [number, readonly Card[]])[],
): void {
	expect(entries.map((entry) => entry.mask)).toEqual(expected.map(([mask]) => mask));
	for (const [index, [, cards]] of expected.entries()) {
		expect(entries[index]?.cards).toEqual(cards);
	}
}

function snapshot(cards: readonly Card[]): Card[] {
	return cards.map((handCard) => ({ ...handCard }));
}

describe('evaluateCombo', () => {
	test('classifies singles, pairs and triples with rank then top suit', () => {
		expect(evaluateCombo([d(2)]).combo).toEqual({ category: 'single', count: 1, key: [15, 1] });
		expect(evaluateCombo([s(2)]).combo).toEqual({ category: 'single', count: 1, key: [15, 4] });
		expect(evaluateCombo([h(7), s(7)]).combo).toEqual({ category: 'pair', count: 2, key: [7, 4] });
		expect(evaluateCombo([d(9), h(9), s(9)]).combo).toEqual({
			category: 'triple',
			count: 3,
			key: [9],
		});
	});

	test('classifies all five-card categories with local comparison keys', () => {
		expect(evaluateCombo([d(3), h(4), c(5), s(6), d(7)]).combo).toEqual({
			category: 'straight',
			count: 5,
			key: [7, 1],
		});
		expect(evaluateCombo([h(3), h(5), h(7), h(9), h(11)]).combo).toEqual({
			category: 'flush',
			count: 5,
			key: [11, 3],
		});
		expect(evaluateCombo([c(8), s(8), d(12), h(12), s(12)]).combo).toEqual({
			category: 'full-house',
			count: 5,
			key: [12],
		});
		expect(evaluateCombo([d(7), c(7), h(7), s(7), d(9)]).combo).toEqual({
			category: 'four-of-kind',
			count: 5,
			key: [7],
		});
		expect(evaluateCombo([c(5), c(6), c(7), c(8), c(9)]).combo).toEqual({
			category: 'straight-flush',
			count: 5,
			key: [9, 2],
		});
	});

	test('accepts both legal straight boundaries', () => {
		expect(evaluateCombo([d(3), h(4), c(5), s(6), d(7)]).combo.category).toBe('straight');
		expect(evaluateCombo([d(10), h(11), c(12), s(13), d(14)]).combo).toEqual({
			category: 'straight',
			count: 5,
			key: [14, 1],
		});
	});

	test('rejects unsupported counts and mixed 2/3-card plays', () => {
		expect(() => evaluateCombo([])).toThrow();
		expect(() => evaluateCombo([d(7), c(7), h(7), s(7)])).toThrow();
		expect(() => evaluateCombo([d(7), c(7), h(7), s(7), d(9), c(9)])).toThrow();
		expect(() => evaluateCombo([h(7), s(8)])).toThrow();
		expect(() => evaluateCombo([d(9), h(9), s(8)])).toThrow();
	});

	test('rejects duplicate card identity by value', () => {
		const seven = d(7);
		expect(() => evaluateCombo([seven, seven])).toThrow();
		expect(() => evaluateCombo([d(7), { rank: 7, suit: 'diamonds' }])).toThrow();
		expect(() => evaluateCombo([d(7), c(7), d(7)])).toThrow();
	});

	test('rejects invalid five-card shapes', () => {
		expect(() => evaluateCombo([d(3), h(5), c(7), s(9), d(11)])).toThrow(); // high card
		expect(() => evaluateCombo([d(3), h(4), c(5), s(6), c(6)])).toThrow(); // pair
		expect(() => evaluateCombo([d(3), h(3), c(5), s(5), d(9)])).toThrow(); // two pair
		expect(() => evaluateCombo([d(7), h(7), c(7), s(13), d(2)])).toThrow(); // three of a kind
		expect(() => evaluateCombo([d(4), h(5), c(6), s(7), c(7)])).toThrow(); // duplicate-rank non-straight
	});

	test('rejects mixed-suit 2-runs: A-2-3-4-5, 2-3-4-5-6 and Q-K-A-2-3', () => {
		expect(() => evaluateCombo([h(14), s(2), d(3), c(4), s(5)])).toThrow();
		expect(() => evaluateCombo([s(2), d(3), h(4), c(5), s(6)])).toThrow();
		expect(() => evaluateCombo([s(12), h(13), d(14), c(2), s(3)])).toThrow();
	});

	test('suited 2-runs are ordinary flushes with the 2 as top card', () => {
		expect(evaluateCombo([h(14), h(2), h(3), h(4), h(5)]).combo).toEqual({
			category: 'flush',
			count: 5,
			key: [15, 3],
		});
		expect(evaluateCombo([h(2), h(3), h(4), h(5), h(6)]).combo).toEqual({
			category: 'flush',
			count: 5,
			key: [15, 3],
		});
		expect(evaluateCombo([s(12), s(13), s(14), s(2), s(3)]).combo).toEqual({
			category: 'flush',
			count: 5,
			key: [15, 4],
		});
	});

	test('returns canonically sorted copies and never mutates the input', () => {
		const hand = [s(9), d(9), h(9)];
		const before = snapshot(hand);
		const play = evaluateCombo(hand);
		expect(play.cards).toEqual([d(9), h(9), s(9)]);
		expect(play.cards).not.toBe(hand);
		expect(hand).toEqual(before);
	});

	test('mutating an input card after evaluation cannot rewrite the returned cards or key', () => {
		const input = [s(9), d(9), h(9)];
		const play = evaluateCombo(input);
		const cardsSnapshot = JSON.stringify(play.cards);
		const comboSnapshot = JSON.stringify(play.combo);
		for (const card of input) {
			(card as { rank: number }).rank = 3;
			(card as { suit: Suit }).suit = 'clubs';
		}
		expect(JSON.stringify(play.cards)).toBe(cardsSnapshot);
		expect(JSON.stringify(play.combo)).toBe(comboSnapshot);
		expect(play.cards).toEqual([d(9), h(9), s(9)]);
	});

	test('classification is independent of input permutation', () => {
		const run = [d(3), h(4), c(5), s(6), d(7)];
		const reference = evaluateCombo(run).combo;
		expect(evaluateCombo([...run].reverse()).combo).toEqual(reference);
		expect(evaluateCombo([c(5), d(7), d(3), s(6), h(4)]).combo).toEqual(reference);
	});
});

describe('beats', () => {
	test('singles compare rank first and the 2 beats the ace', () => {
		const two = evaluateCombo([s(2)]);
		const ace = evaluateCombo([s(14)]);
		expect(beats(two, ace)).toBe(true);
		expect(beats(ace, two)).toBe(false);
		expect(beats(evaluateCombo([s(5)]), evaluateCombo([d(5)]))).toBe(true);
	});

	test('covers all suit boundaries ♦ < ♣ < ♥ < ♠ at equal rank', () => {
		const diamonds = evaluateCombo([d(5)]);
		const clubs = evaluateCombo([c(5)]);
		const hearts = evaluateCombo([h(5)]);
		const spades = evaluateCombo([s(5)]);
		expect(beats(clubs, diamonds)).toBe(true);
		expect(beats(hearts, clubs)).toBe(true);
		expect(beats(spades, hearts)).toBe(true);
		expect(beats(spades, diamonds)).toBe(true);
		expect(beats(diamonds, spades)).toBe(false);
	});

	test('pairs compare rank, then the highest suit in the play', () => {
		const lowPair = evaluateCombo([h(8), s(8)]);
		const highPair = evaluateCombo([d(9), c(9)]);
		expect(beats(highPair, lowPair)).toBe(true);
		expect(beats(lowPair, highPair)).toBe(false);
		const topSpades = evaluateCombo([h(7), s(7)]);
		const topClubs = evaluateCombo([d(7), c(7)]);
		expect(beats(topSpades, topClubs)).toBe(true);
		expect(beats(topClubs, topSpades)).toBe(false);
	});

	test('imposes the strict same-count guard in Big Two only', () => {
		const single = evaluateCombo([s(2)]);
		const pair = evaluateCombo([d(2), h(2)]);
		const triple = evaluateCombo([d(2), h(2), s(2)]);
		const straightFlush = evaluateCombo([c(5), c(6), c(7), c(8), c(9)]);
		expect(beats(pair, single)).toBe(false);
		expect(beats(single, pair)).toBe(false);
		expect(beats(triple, pair)).toBe(false);
		expect(beats(straightFlush, single)).toBe(false);
	});

	test('triples, quads and full houses compare only the matching group rank', () => {
		const tripleNine = evaluateCombo([d(9), h(9), s(9)]);
		const tripleTen = evaluateCombo([d(10), h(10), s(10)]);
		expect(beats(tripleTen, tripleNine)).toBe(true);
		expect(beats(tripleNine, tripleTen)).toBe(false);

		const quadSevensHighKicker = evaluateCombo([d(7), c(7), h(7), s(7), d(14)]);
		const quadSevensLowKicker = evaluateCombo([d(7), c(7), h(7), s(7), c(3)]);
		const quadEightsLowKicker = evaluateCombo([d(8), c(8), h(8), s(8), c(3)]);
		expect(beats(quadEightsLowKicker, quadSevensHighKicker)).toBe(true);
		expect(beats(quadSevensHighKicker, quadSevensLowKicker)).toBe(false);
		expect(beats(quadSevensLowKicker, quadSevensHighKicker)).toBe(false);

		const kingsOverThrees = evaluateCombo([d(13), h(13), s(13), c(3), d(3)]);
		const queensOverAces = evaluateCombo([d(12), h(12), s(12), c(14), d(14)]);
		expect(beats(kingsOverThrees, queensOverAces)).toBe(true);
		expect(beats(queensOverAces, kingsOverThrees)).toBe(false);
		const twosOverKings = evaluateCombo([d(2), h(2), s(2), c(13), d(13)]);
		expect(beats(twosOverKings, kingsOverThrees)).toBe(true);

		// Equal triple ranks with different pairs cannot coexist in one 52-card
		// deck, so these two plays can never meet in a real hand — but each is
		// individually valid (duplicates are rejected only within a selection).
		// The pair must never influence the generated key, and equality never
		// beats (§2).
		const sevensOverKings = evaluateCombo([d(7), h(7), s(7), c(13), h(13)]);
		const sevensOverFives = evaluateCombo([d(7), h(7), c(7), c(5), d(5)]);
		expect(beats(sevensOverKings, sevensOverFives)).toBe(false);
		expect(beats(sevensOverFives, sevensOverKings)).toBe(false);
	});

	test('orders the five-card categories straight < flush < full house < quad < straight flush', () => {
		const straight = evaluateCombo([d(3), h(4), c(5), s(6), d(7)]);
		const flush = evaluateCombo([h(3), h(5), h(7), h(9), h(11)]);
		const fullHouse = evaluateCombo([c(8), s(8), d(12), h(12), s(12)]);
		const quad = evaluateCombo([d(7), c(7), h(7), s(7), d(9)]);
		const straightFlush = evaluateCombo([c(5), c(6), c(7), c(8), c(9)]);
		expect(beats(flush, straight)).toBe(true);
		expect(beats(fullHouse, flush)).toBe(true);
		expect(beats(quad, fullHouse)).toBe(true);
		expect(beats(straightFlush, quad)).toBe(true);
		expect(beats(straightFlush, straight)).toBe(true);
		expect(beats(straight, flush)).toBe(false);
		expect(beats(straight, straightFlush)).toBe(false);
	});

	test('flush top card may be the 2 and equal ranks fall to the top-card suit', () => {
		const twoTopFlush = evaluateCombo([h(2), h(4), h(6), h(8), h(10)]);
		const aceTopFlush = evaluateCombo([s(14), s(4), s(6), s(8), s(10)]);
		expect(beats(twoTopFlush, aceTopFlush)).toBe(true);
		expect(beats(aceTopFlush, twoTopFlush)).toBe(false);
		const heartAceFlush = evaluateCombo([h(14), h(4), h(6), h(8), h(10)]);
		expect(beats(aceTopFlush, heartAceFlush)).toBe(true);
		expect(beats(heartAceFlush, aceTopFlush)).toBe(false);
	});

	test('straights compare top rank then top-card suit; equality never beats', () => {
		const lowDiamondTop = evaluateCombo([d(3), h(4), c(5), s(6), d(7)]);
		const lowHeartTop = evaluateCombo([c(3), d(4), s(5), h(6), h(7)]);
		expect(beats(lowHeartTop, lowDiamondTop)).toBe(true);
		const higher = evaluateCombo([d(8), h(9), c(10), s(11), d(12)]);
		expect(beats(higher, lowHeartTop)).toBe(true);
		const sharedDiamondSevenA = evaluateCombo([d(3), h(4), c(5), s(6), d(7)]);
		const sharedDiamondSevenB = evaluateCombo([c(3), d(4), h(5), s(6), d(7)]);
		expect(beats(sharedDiamondSevenB, sharedDiamondSevenA)).toBe(false);
		expect(beats(sharedDiamondSevenA, sharedDiamondSevenB)).toBe(false);
	});

	test('straight flushes use the same top-card comparison as straights', () => {
		const nineHigh = evaluateCombo([c(5), c(6), c(7), c(8), c(9)]);
		const aceHigh = evaluateCombo([d(10), d(11), d(12), d(13), d(14)]);
		expect(beats(aceHigh, nineHigh)).toBe(true);
		expect(beats(nineHigh, aceHigh)).toBe(false);
		const queenSpades = evaluateCombo([s(8), s(9), s(10), s(11), s(12)]);
		const queenHearts = evaluateCombo([h(8), h(9), h(10), h(11), h(12)]);
		expect(beats(queenSpades, queenHearts)).toBe(true);
		expect(beats(queenHearts, queenSpades)).toBe(false);
		const wrapFlush = evaluateCombo([h(14), h(2), h(3), h(4), h(5)]);
		const sixHighTwoFlush = evaluateCombo([h(2), h(3), h(4), h(5), h(6)]);
		expect(beats(aceHigh, wrapFlush)).toBe(true);
		expect(beats(wrapFlush, sixHighTwoFlush)).toBe(false);
		expect(beats(sixHighTwoFlush, wrapFlush)).toBe(false);
	});
});

describe('listCombos', () => {
	test('throws on duplicate identity: repeated object and distinct equal cards', () => {
		const seven = d(7);
		expect(() => listCombos([seven, seven])).toThrow();
		expect(() => listCombos([d(7), { rank: 7, suit: 'diamonds' }])).toThrow();
	});

	test('rejects hands over the 13-card mask budget before enumerating', () => {
		const fourteen = [
			c(3),
			d(3),
			c(4),
			h(5),
			s(6),
			d(7),
			c(9),
			h(11),
			s(12),
			d(13),
			c(14),
			h(2),
			s(8),
			d(10),
		];
		expect(() => listCombos(fourteen)).toThrow(RangeError);
	});

	test('four 7s plus 9♦ and J♣ yield six singles, six pairs, four triples, two quad+kicker plays', () => {
		const entries = listCombos([d(7), c(7), h(7), s(7), d(9), c(11)]);
		expect(entries).toHaveLength(18);
		expect(categoryCounts(entries)).toEqual({
			single: 6,
			pair: 6,
			triple: 4,
			'four-of-kind': 2,
		});
		// Canonical order: 7♦(1) 7♣(2) 7♥(4) 7♠(8) 9♦(16) J♣(32).
		expect(entries.map((entry) => entry.mask)).toEqual([
			1,
			2,
			4,
			8,
			16,
			32, // singles
			3,
			5,
			6,
			9,
			10,
			12, // pairs of 7s
			7,
			11,
			13,
			14, // triples of 7s
			31,
			47, // 7777+9♦ and 7777+J♣
		]);
		const quads = entries.filter((entry) => entry.combo.category === 'four-of-kind');
		expect(quads[0]?.cards).toEqual([d(7), c(7), h(7), s(7), d(9)]);
		expect(quads[1]?.cards).toEqual([d(7), c(7), h(7), s(7), c(11)]);
	});

	test('a 3–7 mixed-suit run yields five singles and one straight', () => {
		const entries = listCombos([d(3), h(4), c(5), s(6), d(7)]);
		expect(entries).toHaveLength(6);
		expect(categoryCounts(entries)).toEqual({ single: 5, straight: 1 });
		expect(entries.map((entry) => entry.mask)).toEqual([1, 2, 4, 8, 16, 31]);
		const straight = entries[5]!;
		expect(straight.cards).toEqual([d(3), h(4), c(5), s(6), d(7)]);
		expect(straight.combo).toEqual({ category: 'straight', count: 5, key: [7, 1] });
	});

	test('hand-counted full house fixture', () => {
		const entries = listCombos([c(8), s(8), d(12), h(12), s(12)]);
		expect(entries).toHaveLength(11);
		expect(categoryCounts(entries)).toEqual({
			single: 5,
			pair: 4,
			triple: 1,
			'full-house': 1,
		});
		// Canonical order: 8♣(1) 8♠(2) Q♦(4) Q♥(8) Q♠(16). Hand-counted: five
		// singles, the 8 pair, the three Q pairs, the Q triple, the full house.
		expectExactEntries(entries, [
			[1, [c(8)]],
			[2, [s(8)]],
			[4, [d(12)]],
			[8, [h(12)]],
			[16, [s(12)]],
			[3, [c(8), s(8)]],
			[12, [d(12), h(12)]],
			[20, [d(12), s(12)]],
			[24, [h(12), s(12)]],
			[28, [d(12), h(12), s(12)]],
			[31, [c(8), s(8), d(12), h(12), s(12)]],
		]);
		const fullHouse = entries[entries.length - 1]!;
		expect(fullHouse.combo).toEqual({
			category: 'full-house',
			count: 5,
			key: [12],
		});
	});

	test('hand-counted flush and straight-flush fixtures', () => {
		const flush = listCombos([h(3), h(5), h(7), h(9), h(11)]);
		expect(flush).toHaveLength(6);
		expect(categoryCounts(flush)).toEqual({ single: 5, flush: 1 });
		// Canonical order: 3♥(1) 5♥(2) 7♥(4) 9♥(8) J♥(16); only singles and the
		// flush are legal.
		expectExactEntries(flush, [
			[1, [h(3)]],
			[2, [h(5)]],
			[4, [h(7)]],
			[8, [h(9)]],
			[16, [h(11)]],
			[31, [h(3), h(5), h(7), h(9), h(11)]],
		]);
		const flushPlay = flush[flush.length - 1]!;
		expect(flushPlay.combo).toEqual({
			category: 'flush',
			count: 5,
			key: [11, 3],
		});
		const straightFlush = listCombos([c(5), c(6), c(7), c(8), c(9)]);
		expect(straightFlush).toHaveLength(6);
		expect(categoryCounts(straightFlush)).toEqual({ single: 5, 'straight-flush': 1 });
		// Canonical order: 5♣(1) 6♣(2) 7♣(4) 8♣(8) 9♣(16).
		expectExactEntries(straightFlush, [
			[1, [c(5)]],
			[2, [c(6)]],
			[4, [c(7)]],
			[8, [c(8)]],
			[16, [c(9)]],
			[31, [c(5), c(6), c(7), c(8), c(9)]],
		]);
		const straightFlushPlay = straightFlush[straightFlush.length - 1]!;
		expect(straightFlushPlay.combo).toEqual({
			category: 'straight-flush',
			count: 5,
			key: [9, 2],
		});
	});

	test('mask bits correspond to the canonical hand order', () => {
		const canonical = [d(7), c(7), h(7), s(7), d(9), c(11)];
		for (const entry of listCombos(canonical)) {
			const expected = canonical.filter((_, bit) => (entry.mask & (1 << bit)) !== 0);
			expect(entry.cards).toEqual(expected);
		}
	});

	test('output is stable under hand permutations and never mutates the input', () => {
		const hand = [c(11), s(7), d(9), h(7), d(7), c(7)];
		const before = snapshot(hand);
		const fromShuffled = listCombos(hand);
		expect(hand).toEqual(before);
		const canonical = [d(7), c(7), h(7), s(7), d(9), c(11)];
		expect(listCombos(canonical)).toEqual(fromShuffled);
	});

	test('entries never alias the hand: mutating input cards cannot rewrite cards, keys or masks', () => {
		const hand = [c(8), s(8), d(12), h(12), s(12), c(3)];
		const entries = listCombos(hand);
		const snapshot = JSON.parse(JSON.stringify(entries)) as BigTwoComboEntry[];
		// Reshape every input card after evaluation; the cloned entries must not move.
		for (const card of hand) {
			(card as { rank: number }).rank = 3;
			(card as { suit: Suit }).suit = 'clubs';
		}
		expect(entries).toEqual(snapshot);
	});

	test('a 13-card hand stays within the documented mask budget with unique masks', () => {
		const thirteen = [
			d(3),
			c(4),
			h(5),
			s(6),
			d(7),
			c(9),
			h(11),
			s(12),
			d(13),
			c(14),
			h(2),
			s(8),
			d(10),
		];
		const entries = listCombos(thirteen);
		expect(entries.length).toBeLessThanOrEqual(1664);
		expect(new Set(entries.map((entry) => entry.mask)).size).toBe(entries.length);
		for (const entry of entries) {
			let bits = 0;
			let mask = entry.mask;
			while (mask) {
				mask &= mask - 1;
				bits += 1;
			}
			expect(entry.cards).toHaveLength(bits);
		}
		expect(listCombos([...thirteen.slice(5), ...thirteen.slice(0, 5)])).toEqual(entries);
	});

	// Regression for the five-card validity pre-filter in listCombos: only
	// same-suit sets, distinct-rank 3–A spans, 4+1 and 3+2 shapes may reach
	// the shared classifier; everything else must be skipped exactly as the
	// classifier rejects it. Each 13-card hand below is fully hand-counted —
	// masks, canonical card sets, categories and featured keys are literals.
	test('awkward 13-card hands keep exact entries (pre-filter equivalence)', () => {
		// Hand 1 — suited A-2-3-4-5: the wrap is an ordinary flush, and all
		// thirteen ranks are present so every rank window 3–A yields one mixed
		// straight. Canonical: 3♥(1) 4♥(2) 5♥(4) 6♦(8) 7♣(16) 8♣(32) 9♦(64)
		// 10♠(128) J♣(256) Q♠(512) K♦(1024) A♥(2048) 2♥(4096).
		const suitedWrap = [
			h(3),
			h(4),
			h(5),
			d(6),
			c(7),
			c(8),
			d(9),
			s(10),
			c(11),
			s(12),
			d(13),
			h(14),
			h(2),
		];
		const wrapEntries = listCombos(suitedWrap);
		expect(wrapEntries).toHaveLength(22);
		expect(categoryCounts(wrapEntries)).toEqual({ single: 13, straight: 8, flush: 1 });
		expectExactEntries(wrapEntries, [
			[1, [h(3)]],
			[2, [h(4)]],
			[4, [h(5)]],
			[8, [d(6)]],
			[16, [c(7)]],
			[32, [c(8)]],
			[64, [d(9)]],
			[128, [s(10)]],
			[256, [c(11)]],
			[512, [s(12)]],
			[1024, [d(13)]],
			[2048, [h(14)]],
			[4096, [h(2)]],
			[31, [h(3), h(4), h(5), d(6), c(7)]],
			[62, [h(4), h(5), d(6), c(7), c(8)]],
			[124, [h(5), d(6), c(7), c(8), d(9)]],
			[248, [d(6), c(7), c(8), d(9), s(10)]],
			[496, [c(7), c(8), d(9), s(10), c(11)]],
			[992, [c(8), d(9), s(10), c(11), s(12)]],
			[1984, [d(9), s(10), c(11), s(12), d(13)]],
			[3968, [s(10), c(11), s(12), d(13), h(14)]],
			[6151, [h(3), h(4), h(5), h(14), h(2)]],
		]);
		expect(wrapEntries[13]?.combo).toEqual({ category: 'straight', count: 5, key: [7, 2] });
		// The suited A-2-3-4-5 flush: straight flush containing a 2 → flush.
		expect(wrapEntries[21]?.combo).toEqual({ category: 'flush', count: 5, key: [15, 3] });

		// Hand 2 — mixed 2-3-4-5-6 (would-be mask 2077) and mixed Q-K-A-2-3
		// (would-be masks 3841/…): both 2-runs stay rejected, so the exact
		// list contains only the clean 3–A windows (the {3–7} window twice:
		// once per 3, equal keys ordered by card sequence). Canonical:
		// 3♣(1) 3♠(2) 4♥(4) 5♦(8) 6♣(16) 7♠(32) 8♦(64) 9♠(128) Q♥(256)
		// K♣(512) A♦(1024) 2♦(2048) 2♥(4096).
		const mixedRuns = [
			c(3),
			s(3),
			h(4),
			d(5),
			c(6),
			s(7),
			d(8),
			s(9),
			h(12),
			c(13),
			d(14),
			d(2),
			h(2),
		];
		const runEntries = listCombos(mixedRuns);
		expect(runEntries).toHaveLength(19);
		expect(categoryCounts(runEntries)).toEqual({ single: 13, pair: 2, straight: 4 });
		expectExactEntries(runEntries, [
			[1, [c(3)]],
			[2, [s(3)]],
			[4, [h(4)]],
			[8, [d(5)]],
			[16, [c(6)]],
			[32, [s(7)]],
			[64, [d(8)]],
			[128, [s(9)]],
			[256, [h(12)]],
			[512, [c(13)]],
			[1024, [d(14)]],
			[2048, [d(2)]],
			[4096, [h(2)]],
			[3, [c(3), s(3)]],
			[6144, [d(2), h(2)]],
			[61, [c(3), h(4), d(5), c(6), s(7)]],
			[62, [s(3), h(4), d(5), c(6), s(7)]],
			[124, [h(4), d(5), c(6), s(7), d(8)]],
			[248, [d(5), c(6), s(7), d(8), s(9)]],
		]);
		expect(runEntries.map((entry) => entry.mask)).not.toContain(2077); // 2♦ 3♣ 4♥ 5♦ 6♣
		expect(runEntries.map((entry) => entry.mask)).not.toContain(3841); // Q♥ K♣ A♦ 2♦ 3♣

		// Hand 3 — four 7s plus nine spread kickers: only quad+kicker plays
		// among five-card entries. Canonical: 3♦(1) 4♣(2) 5♥(4) 7♦(8) 7♣(16)
		// 7♥(32) 7♠(64) 9♦(128) J♠(256) Q♠(512) K♦(1024) A♣(2048) 2♥(4096).
		const quadHand = [
			d(3),
			c(4),
			h(5),
			d(7),
			c(7),
			h(7),
			s(7),
			d(9),
			s(11),
			s(12),
			d(13),
			c(14),
			h(2),
		];
		const quadEntries = listCombos(quadHand);
		expect(quadEntries).toHaveLength(32);
		expect(categoryCounts(quadEntries)).toEqual({
			single: 13,
			pair: 6,
			triple: 4,
			'four-of-kind': 9,
		});
		expectExactEntries(quadEntries, [
			[1, [d(3)]],
			[2, [c(4)]],
			[4, [h(5)]],
			[8, [d(7)]],
			[16, [c(7)]],
			[32, [h(7)]],
			[64, [s(7)]],
			[128, [d(9)]],
			[256, [s(11)]],
			[512, [s(12)]],
			[1024, [d(13)]],
			[2048, [c(14)]],
			[4096, [h(2)]],
			[24, [d(7), c(7)]],
			[40, [d(7), h(7)]],
			[48, [c(7), h(7)]],
			[72, [d(7), s(7)]],
			[80, [c(7), s(7)]],
			[96, [h(7), s(7)]],
			[56, [d(7), c(7), h(7)]],
			[88, [d(7), c(7), s(7)]],
			[104, [d(7), h(7), s(7)]],
			[112, [c(7), h(7), s(7)]],
			[121, [d(3), d(7), c(7), h(7), s(7)]],
			[122, [c(4), d(7), c(7), h(7), s(7)]],
			[124, [h(5), d(7), c(7), h(7), s(7)]],
			[248, [d(7), c(7), h(7), s(7), d(9)]],
			[376, [d(7), c(7), h(7), s(7), s(11)]],
			[632, [d(7), c(7), h(7), s(7), s(12)]],
			[1144, [d(7), c(7), h(7), s(7), d(13)]],
			[2168, [d(7), c(7), h(7), s(7), c(14)]],
			[4216, [d(7), c(7), h(7), s(7), h(2)]],
		]);
		expect(quadEntries[31]?.combo).toEqual({ category: 'four-of-kind', count: 5, key: [7] });

		// Hand 4 — a 2-high flush: 4-6-8-10♥ plus 2♥, classified as a plain
		// flush keyed [15, 3]. Canonical: 3♦(1) 4♥(2) 5♦(4) 5♣(8) 6♥(16)
		// 8♥(32) 9♣(64) 10♥(128) Q♠(256) K♠(512) A♦(1024) A♠(2048) 2♥(4096).
		const twoHighFlush = [
			d(3),
			h(4),
			d(5),
			c(5),
			h(6),
			h(8),
			c(9),
			h(10),
			s(12),
			s(13),
			d(14),
			s(14),
			h(2),
		];
		const flushEntries = listCombos(twoHighFlush);
		expect(flushEntries).toHaveLength(16);
		expect(categoryCounts(flushEntries)).toEqual({ single: 13, pair: 2, flush: 1 });
		expectExactEntries(flushEntries, [
			[1, [d(3)]],
			[2, [h(4)]],
			[4, [d(5)]],
			[8, [c(5)]],
			[16, [h(6)]],
			[32, [h(8)]],
			[64, [c(9)]],
			[128, [h(10)]],
			[256, [s(12)]],
			[512, [s(13)]],
			[1024, [d(14)]],
			[2048, [s(14)]],
			[4096, [h(2)]],
			[12, [d(5), c(5)]],
			[3072, [d(14), s(14)]],
			[4274, [h(4), h(6), h(8), h(10), h(2)]],
		]);
		expect(flushEntries[15]?.combo).toEqual({ category: 'flush', count: 5, key: [15, 3] });
	});
});

describe('scoreRound', () => {
	test('scores the example 9/10/13 remaining as +68 / −9 / −20 / −39', () => {
		expect(scoreRound([0, 9, 10, 13], 0)).toEqual([68, -9, -20, -39]);
	});

	test("awards the winner the losers' signed sum and keeps every round zero-sum", () => {
		const deltas = scoreRound([13, 0, 1, 9], 1);
		expect(deltas).toEqual([-39, 49, -1, -9]);
		expect(deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
		expect(scoreRound([0, 9, 10, 13], 0).reduce((sum, delta) => sum + delta, 0)).toBe(0);
	});

	test('charges 1/card for 1–9, 2/card for 10–12 and 3/card for 13 (max loss 39)', () => {
		expect(scoreRound([1, 9, 10, 0], 3)).toEqual([-1, -9, -20, 30]);
		expect(scoreRound([12, 13, 0, 1], 2)).toEqual([-24, -39, 64, -1]);
	});

	test('throws when the winner still holds cards or the seat count is wrong', () => {
		expect(() => scoreRound([1, 2, 3, 4], 0)).toThrow();
		expect(() => scoreRound([0, 0, 0], 0)).toThrow();
	});

	test('rejects non-integer or out-of-range remaining counts before scoring', () => {
		expect(() => scoreRound([0, 14, 1, 1], 0)).toThrow(); // 14 exceeds the 13-card hand
		expect(() => scoreRound([0, -1, 2, 3], 0)).toThrow(); // negative count
		expect(() => scoreRound([0, 2.5, 2, 3], 0)).toThrow(); // fractional count
		expect(() => scoreRound([0, Number.NaN, 2, 3], 0)).toThrow(); // NaN is not an integer
	});

	test('rejects a second empty seat because the hand ends when the winner goes out', () => {
		expect(() => scoreRound([0, 0, 5, 6], 0)).toThrow();
		expect(() => scoreRound([5, 0, 6, 0], 3)).toThrow();
	});
});
