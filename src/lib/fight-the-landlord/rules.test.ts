import { describe, expect, test } from 'bun:test';
import { createDeck } from '../cards';
import type { Rank, Suit } from '../cards';
import {
	LANDLORD_DECK,
	beats,
	cardId,
	cardStrength,
	evaluateCombo,
	listCombos,
	normalizeOwnedSelection,
	rankCountKey,
	rankCountsOf,
	removeCardsByIds,
	scoreRound,
	shuffleLandlordDeck,
	toLandlordCard,
} from './rules';
import type {
	LandlordCard,
	LandlordComboEntry,
	LandlordJoker,
	LandlordPlay,
	LandlordWinningSide,
} from './types';

const SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];

/** Caller-owned plain card payload (deliberately not a canonical instance). */
const c = (rank: Rank, suit: Suit): LandlordCard => ({ rank, suit });
const j = (joker: LandlordJoker): LandlordCard => ({ joker });

const pairOf = (rank: Rank): LandlordCard[] => [c(rank, 'hearts'), c(rank, 'spades')];
const tripleOf = (rank: Rank): LandlordCard[] => [
	c(rank, 'hearts'),
	c(rank, 'diamonds'),
	c(rank, 'clubs'),
];
const quadOf = (rank: Rank): LandlordCard[] => [
	c(rank, 'hearts'),
	c(rank, 'diamonds'),
	c(rank, 'clubs'),
	c(rank, 'spades'),
];

function playOf(cards: unknown[]): LandlordPlay {
	const play = evaluateCombo(cards);
	if (!play) throw new Error(`fixture must classify: ${JSON.stringify(cards)}`);
	return play;
}

/** Zero-argument LCG so fixtures stay reproducible. */
function makeRandom(seed = 42): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

const idOf = (card: unknown) => cardId(card) as string;

describe('canonical card table', () => {
	test('deck has 54 unique frozen cards in deterministic canonical order', () => {
		expect(LANDLORD_DECK).toHaveLength(54);
		const ids = LANDLORD_DECK.map(idOf);
		expect(new Set(ids).size).toBe(54);
		expect(Object.isFrozen(LANDLORD_DECK)).toBe(true);
		for (const card of LANDLORD_DECK) expect(Object.isFrozen(card)).toBe(true);
		expect(ids[52]).toBe('joker:black');
		expect(ids[53]).toBe('joker:red');

		const suitIndex = (suit: string) => SUITS.indexOf(suit);
		for (let i = 1; i < LANDLORD_DECK.length; i += 1) {
			const previous = LANDLORD_DECK[i - 1];
			const current = LANDLORD_DECK[i];
			const previousStrength = cardStrength(previous);
			const currentStrength = cardStrength(current);
			expect(currentStrength).toBeGreaterThanOrEqual(previousStrength);
			if (previousStrength === currentStrength && currentStrength <= 15) {
				const previousSuit = (previous as { suit: string }).suit;
				const currentSuit = (current as { suit: string }).suit;
				expect(suitIndex(currentSuit)).toBeGreaterThan(suitIndex(previousSuit));
			}
		}
	});

	test('table covers createDeck plus exactly two local jokers', () => {
		const standardIds = new Set(createDeck().map((card) => `${card.rank}:${card.suit}`));
		const jokerCards = LANDLORD_DECK.filter((card) => 'joker' in card);
		expect(jokerCards).toHaveLength(2);
		expect(jokerCards.map(idOf).sort()).toEqual(['joker:black', 'joker:red']);
		for (const card of LANDLORD_DECK) {
			const id = idOf(card);
			if (!id.startsWith('joker:')) expect(standardIds.has(id)).toBe(true);
		}
		expect(standardIds.size).toBe(52);
	});

	test('toLandlordCard normalizes caller objects to frozen canonical instances', () => {
		const caller = { rank: 14, suit: 'spades' };
		const canonical = toLandlordCard(caller);
		expect(canonical).not.toBeNull();
		expect(canonical).not.toBe(caller);
		expect(Object.isFrozen(canonical)).toBe(true);
		expect(toLandlordCard({ rank: 14, suit: 'spades' })).toBe(canonical);
		expect(toLandlordCard(LANDLORD_DECK[0])).toBe(LANDLORD_DECK[0]);
		expect(toLandlordCard({ joker: 'red' })).toBe(LANDLORD_DECK[53]);
		expect(toLandlordCard({ rank: 9, suit: 'stars' })).toBeNull();
	});

	test('cardId strictly validates shapes, ranks, suits and joker colors', () => {
		expect(cardId({ rank: 14, suit: 'spades' })).toBe('14:spades');
		expect(cardId({ joker: 'red' })).toBe('joker:red');

		const invalid: unknown[] = [
			null,
			undefined,
			42,
			'14:spades',
			true,
			[],
			[Symbol('x')],
			{},
			{ rank: 14 },
			{ suit: 'spades' },
			{ rank: 15, suit: 'hearts' },
			{ rank: 1, suit: 'hearts' },
			{ rank: 4.5, suit: 'hearts' },
			{ rank: '14', suit: 'spades' },
			{ rank: NaN, suit: 'hearts' },
			{ rank: 14, suit: 'stars' },
			{ rank: 14, suit: 'SPADES' },
			{ joker: 'green' },
			{ joker: 1 },
			{ joker: 'red', rank: 5, suit: 'hearts' },
			{ joker: 'red', extra: 1 },
			{ rank: 5, suit: 'hearts', extra: 1 },
		];
		for (const payload of invalid) expect(cardId(payload)).toBeNull();
	});

	test('cardId rejects non-enumerable, inherited and symbol-keyed mixed payloads', () => {
		const hiddenJoker = Object.defineProperty({ rank: 5, suit: 'hearts' }, 'joker', {
			value: 'red',
			enumerable: false,
		});
		const hiddenRank = Object.defineProperty({ joker: 'red' }, 'rank', {
			value: 5,
			enumerable: false,
		});
		const inheritedJoker = Object.assign(Object.create({ joker: 'red' }), {
			rank: 5,
			suit: 'hearts',
		});
		const inheritedRank = Object.assign(Object.create({ rank: 5 }), { joker: 'red' });
		const symbolExtra = { rank: 5, suit: 'hearts', [Symbol('x')]: 1 };
		expect(cardId(hiddenJoker)).toBeNull();
		expect(cardId(hiddenRank)).toBeNull();
		expect(cardId(inheritedJoker)).toBeNull();
		expect(cardId(inheritedRank)).toBeNull();
		expect(cardId(symbolExtra)).toBeNull();
		expect(toLandlordCard(hiddenJoker)).toBeNull();
		expect(evaluateCombo([hiddenJoker])).toBeNull();
	});

	test('cardId reads a joker getter once, so a shifting value cannot slip through', () => {
		const values = ['red', 'black', 'green'];
		let reads = 0;
		const shifting = Object.defineProperty({}, 'joker', {
			enumerable: true,
			get: () => values[Math.min(reads++, values.length - 1)],
		});
		// One read captures 'red' consistently; evaluateCombo must not throw.
		expect(cardId(shifting)).toBe('joker:red');
		expect(evaluateCombo([shifting])?.combo.category).toBe('single');
	});

	test('all 15x15 rank pairs order consistently across strength and beats', () => {
		// 3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2 < black < red joker
		const ordered: LandlordCard[] = [
			{ rank: 3, suit: 'hearts' },
			{ rank: 4, suit: 'diamonds' },
			{ rank: 5, suit: 'clubs' },
			{ rank: 6, suit: 'spades' },
			{ rank: 7, suit: 'hearts' },
			{ rank: 8, suit: 'diamonds' },
			{ rank: 9, suit: 'clubs' },
			{ rank: 10, suit: 'spades' },
			{ rank: 11, suit: 'hearts' },
			{ rank: 12, suit: 'diamonds' },
			{ rank: 13, suit: 'clubs' },
			{ rank: 14, suit: 'spades' },
			{ rank: 2, suit: 'hearts' },
			{ joker: 'black' },
			{ joker: 'red' },
		];
		expect(ordered).toHaveLength(15);
		for (let i = 0; i < ordered.length; i += 1) {
			for (let j = 0; j < ordered.length; j += 1) {
				const a = ordered[i];
				const b = ordered[j];
				if (i < j) expect(cardStrength(a)).toBeLessThan(cardStrength(b));
				else if (i === j) expect(cardStrength(a)).toBe(cardStrength(b));
				else expect(cardStrength(a)).toBeGreaterThan(cardStrength(b));
				expect(beats(playOf([b]), playOf([a]))).toBe(j > i);
			}
		}
	});

	test('card strengths: 3..14 as-is, 2 = 15, jokers 16/17', () => {
		expect(cardStrength({ rank: 3, suit: 'hearts' })).toBe(3);
		expect(cardStrength({ rank: 14, suit: 'clubs' })).toBe(14);
		expect(cardStrength({ rank: 2, suit: 'spades' })).toBe(15);
		expect(cardStrength({ joker: 'black' })).toBe(16);
		expect(cardStrength({ joker: 'red' })).toBe(17);
	});

	test('rank-count vectors and keys are deterministic', () => {
		const counts = rankCountsOf([c(3, 'hearts'), c(3, 'spades'), j('red')]);
		expect(counts).toHaveLength(15);
		expect(counts[0]).toBe(2);
		expect(counts[14]).toBe(1);
		expect(rankCountKey(counts)).toBe('2,0,0,0,0,0,0,0,0,0,0,0,0,0,1');
		expect(rankCountKey(rankCountsOf([]))).toBe('0,0,0,0,0,0,0,0,0,0,0,0,0,0,0');
	});

	test('shuffleLandlordDeck is a deterministic permutation of the deck', () => {
		const a = shuffleLandlordDeck(makeRandom());
		const b = shuffleLandlordDeck(makeRandom());
		expect(a).toHaveLength(54);
		expect(a.map(idOf)).toEqual(b.map(idOf));
		expect([...a].map(idOf).sort()).toEqual([...LANDLORD_DECK].map(idOf).sort());
		expect(a.map(idOf)).not.toEqual(LANDLORD_DECK.map(idOf));
		for (const card of a) expect(Object.isFrozen(card)).toBe(true);
	});
});

describe('selection ownership helpers', () => {
	const hand: readonly LandlordCard[] = [
		{ rank: 3, suit: 'hearts' },
		{ rank: 3, suit: 'spades' },
		{ rank: 9, suit: 'diamonds' },
		{ joker: 'red' },
	];

	test('normalizeOwnedSelection accepts owned unique selections as canonical cards', () => {
		const owned = normalizeOwnedSelection(hand, [
			{ rank: 9, suit: 'diamonds' },
			{ rank: 3, suit: 'hearts' },
		]);
		expect(owned?.map(idOf)).toEqual(['9:diamonds', '3:hearts']);
		expect(owned?.[0]).toBe(toLandlordCard({ rank: 9, suit: 'diamonds' })!);
		expect(owned?.[1]).toBe(toLandlordCard({ rank: 3, suit: 'hearts' })!);
		for (const card of owned ?? []) expect(Object.isFrozen(card)).toBe(true);
	});

	test('normalizeOwnedSelection rejects duplicates, unowned and malformed selections', () => {
		expect(
			normalizeOwnedSelection(hand, [
				{ rank: 3, suit: 'hearts' },
				{ rank: 3, suit: 'hearts' },
			]),
		).toBeNull();
		expect(normalizeOwnedSelection(hand, [{ rank: 5, suit: 'clubs' }])).toBeNull();
		expect(normalizeOwnedSelection(hand, [{ joker: 'black' }])).toBeNull();
		expect(normalizeOwnedSelection(hand, [{ joker: 'green' }])).toBeNull();
		expect(normalizeOwnedSelection(hand, [{ rank: 5, suit: 'hearts', extra: 1 }])).toBeNull();
		expect(normalizeOwnedSelection(hand, [])).toBeNull();
		expect(normalizeOwnedSelection(hand, 'x')).toBeNull();
	});

	test('removeCardsByIds filters by identity and never mutates the hand', () => {
		const played: readonly LandlordCard[] = [{ rank: 3, suit: 'spades' }, { joker: 'red' }];
		const remaining = removeCardsByIds(hand, played);
		expect(remaining.map(idOf)).toEqual(['3:hearts', '9:diamonds']);
		expect(hand.map(idOf)).toEqual(['3:hearts', '3:spades', '9:diamonds', 'joker:red']);
		expect(removeCardsByIds(hand, []).map(idOf)).toEqual(hand.map(idOf));
		expect(removeCardsByIds(hand, [{ rank: 7, suit: 'clubs' }]).map(idOf)).toEqual(hand.map(idOf));
	});
});

describe('combo classification', () => {
	test('valid straights', () => {
		expect(
			playOf([c(3, 'hearts'), c(4, 'diamonds'), c(5, 'clubs'), c(6, 'spades'), c(7, 'hearts')])
				.combo,
		).toMatchObject({
			category: 'straight',
			count: 5,
			coreRank: 7,
			runLength: 5,
		});
		expect(
			playOf([c(10, 'hearts'), c(11, 'diamonds'), c(12, 'clubs'), c(13, 'spades'), c(14, 'hearts')])
				.combo,
		).toMatchObject({
			category: 'straight',
			coreRank: 14,
			runLength: 5,
		});
	});

	test('invalid runs exclude 2 and jokers', () => {
		expect(
			evaluateCombo([
				c(11, 'hearts'),
				c(12, 'diamonds'),
				c(13, 'clubs'),
				c(14, 'spades'),
				c(2, 'hearts'),
			]),
		).toBeNull();
		expect(
			evaluateCombo([c(3, 'hearts'), c(4, 'diamonds'), c(5, 'clubs'), c(6, 'spades'), j('red')]),
		).toBeNull();
		expect(evaluateCombo([...pairOf(14), ...pairOf(2)])).toBeNull();
		expect(evaluateCombo([...tripleOf(13), ...tripleOf(14), ...tripleOf(2)])).toBeNull();
	});

	test('pair run and bare airplane', () => {
		expect(playOf([...pairOf(3), ...pairOf(4), ...pairOf(5)]).combo).toMatchObject({
			category: 'pair-run',
			count: 6,
			coreRank: 5,
			runLength: 3,
		});
		expect(playOf([...tripleOf(3), ...tripleOf(4)]).combo).toMatchObject({
			category: 'airplane',
			count: 6,
			coreRank: 4,
			runLength: 2,
		});
		expect(playOf([...tripleOf(12), ...tripleOf(13), ...tripleOf(14)]).combo).toMatchObject({
			category: 'airplane',
			coreRank: 14,
			runLength: 3,
		});
	});

	test('airplane-singles with card-counted single wings', () => {
		expect(
			playOf([...tripleOf(3), ...tripleOf(4), c(5, 'hearts'), c(5, 'spades')]).combo,
		).toMatchObject({
			category: 'airplane-singles',
			count: 8,
			coreRank: 4,
			runLength: 2,
		});
		// both jokers as single wings
		expect(playOf([...tripleOf(3), ...tripleOf(4), j('black'), j('red')]).combo).toMatchObject({
			category: 'airplane-singles',
			coreRank: 4,
		});
	});

	test('airplane-pairs with distinct-rank pair wings', () => {
		expect(
			playOf([...tripleOf(3), ...tripleOf(4), ...pairOf(5), ...pairOf(6)]).combo,
		).toMatchObject({
			category: 'airplane-pairs',
			count: 10,
			coreRank: 4,
			runLength: 2,
		});
	});

	test('wings may not use a core rank', () => {
		expect(
			evaluateCombo([...tripleOf(3), c(3, 'spades'), ...tripleOf(4), c(5, 'hearts')]),
		).toBeNull();
	});

	test('ambiguous four-triple airplane resolves to the highest core', () => {
		expect(
			playOf([
				...tripleOf(3),
				...tripleOf(4),
				...tripleOf(5),
				...tripleOf(6),
				...tripleOf(7),
				c(8, 'hearts'),
			]).combo,
		).toMatchObject({
			category: 'airplane-singles',
			count: 16,
			coreRank: 7,
			runLength: 4,
		});
	});

	test('four-two-singles and four-two-pairs are not bombs', () => {
		expect(playOf([...quadOf(3), ...pairOf(4)]).combo).toMatchObject({
			category: 'four-two-singles',
			count: 6,
			coreRank: 3,
			runLength: 0,
		});
		expect(playOf([...quadOf(3), ...pairOf(4), ...pairOf(5)]).combo).toMatchObject({
			category: 'four-two-pairs',
			count: 8,
			coreRank: 3,
			runLength: 0,
		});
		expect(playOf([...quadOf(3), j('black'), j('red')]).combo).toMatchObject({
			category: 'four-two-singles',
			coreRank: 3,
		});
	});

	test('simple groups, bombs and rocket', () => {
		expect(playOf([c(9, 'hearts')]).combo).toMatchObject({ category: 'single', coreRank: 9 });
		expect(playOf([...pairOf(2)]).combo).toMatchObject({ category: 'pair', coreRank: 15 });
		expect(playOf([...tripleOf(2)]).combo).toMatchObject({ category: 'triple', coreRank: 15 });
		expect(playOf([...tripleOf(3), c(4, 'hearts')]).combo).toMatchObject({
			category: 'triple-single',
			coreRank: 3,
		});
		expect(playOf([...tripleOf(3), j('black')]).combo).toMatchObject({
			category: 'triple-single',
			coreRank: 3,
		});
		expect(playOf([...tripleOf(3), ...pairOf(4)]).combo).toMatchObject({
			category: 'triple-pair',
			coreRank: 3,
		});
		expect(playOf([...quadOf(3)]).combo).toMatchObject({
			category: 'bomb',
			count: 4,
			coreRank: 3,
			runLength: 0,
		});
		expect(playOf([...quadOf(2)]).combo).toMatchObject({ category: 'bomb', coreRank: 15 });
		expect(playOf([j('black'), j('red')]).combo).toMatchObject({
			category: 'rocket',
			count: 2,
			coreRank: 17,
			runLength: 0,
		});
		expect(playOf([j('red'), j('black')]).combo.category).toBe('rocket');
		expect(playOf([j('red')]).combo).toMatchObject({ category: 'single', coreRank: 17 });
	});

	test('malformed, duplicate and non-combo selections are rejected', () => {
		expect(evaluateCombo([])).toBeNull();
		expect(evaluateCombo([c(5, 'hearts'), { rank: 5, suit: 'hearts' }])).toBeNull();
		expect(evaluateCombo([LANDLORD_DECK[0], LANDLORD_DECK[0]])).toBeNull();
		expect(evaluateCombo([{ foo: 1 }])).toBeNull();
		expect(evaluateCombo([null])).toBeNull();
		expect(evaluateCombo(['x'])).toBeNull();
		expect(evaluateCombo([[1, 2]])).toBeNull();
		expect(evaluateCombo([c(5, 'hearts'), { joker: 'green' }])).toBeNull();
		expect(evaluateCombo([c(5, 'hearts'), { joker: 'red', rank: 5 }])).toBeNull();
		// two pairs of different ranks
		expect(evaluateCombo([...pairOf(3), ...pairOf(5)])).toBeNull();
		// four single cards are not a combo
		expect(
			evaluateCombo([c(3, 'hearts'), c(4, 'diamonds'), c(5, 'clubs'), c(6, 'spades')]),
		).toBeNull();
		// non-consecutive five singles
		expect(
			evaluateCombo([
				c(3, 'hearts'),
				c(4, 'diamonds'),
				c(5, 'clubs'),
				c(6, 'spades'),
				c(9, 'hearts'),
			]),
		).toBeNull();
	});

	test('plays normalize to canonical frozen cards in canonical order', () => {
		const caller = { rank: 9, suit: 'clubs' };
		const play = playOf([
			caller,
			{ rank: 9, suit: 'diamonds' },
			{ rank: 9, suit: 'hearts' },
			{ rank: 3, suit: 'spades' },
		]);
		expect(play.cards[0]).toBe(toLandlordCard({ rank: 3, suit: 'spades' })!);
		expect(play.cards[1]).toBe(toLandlordCard({ rank: 9, suit: 'hearts' })!);
		expect(play.cards[2]).toBe(toLandlordCard({ rank: 9, suit: 'diamonds' })!);
		expect(play.cards[3]).toBe(toLandlordCard({ rank: 9, suit: 'clubs' })!);
		expect(play.cards[3]).not.toBe(caller);
		for (const card of play.cards) expect(Object.isFrozen(card)).toBe(true);
		expect(evaluateCombo([LANDLORD_DECK[52], LANDLORD_DECK[53]])?.combo.category).toBe('rocket');
	});
});

describe('comparison', () => {
	test('singles follow rank strength, including 2 and jokers', () => {
		expect(beats(playOf([c(5, 'hearts')]), playOf([c(4, 'spades')]))).toBe(true);
		expect(beats(playOf([c(4, 'spades')]), playOf([c(5, 'hearts')]))).toBe(false);
		expect(beats(playOf([c(2, 'hearts')]), playOf([c(14, 'spades')]))).toBe(true);
		expect(beats(playOf([j('black')]), playOf([c(2, 'spades')]))).toBe(true);
		expect(beats(playOf([j('red')]), playOf([j('black')]))).toBe(true);
		expect(beats(playOf([j('black')]), playOf([j('red')]))).toBe(false);
	});

	test('equal-strength cards with different suits never beat', () => {
		expect(beats(playOf([...pairOf(2)]), playOf([c(2, 'diamonds'), c(2, 'clubs')]))).toBe(false);
		expect(beats(playOf([c(9, 'clubs')]), playOf([c(9, 'diamonds')]))).toBe(false);
		expect(beats(playOf([j('black'), j('red')]), playOf([j('black'), j('red')]))).toBe(false);
	});

	test('shape mismatches cannot follow', () => {
		expect(beats(playOf([...pairOf(2)]), playOf([c(14, 'hearts')]))).toBe(false);
		expect(beats(playOf([c(14, 'hearts')]), playOf([...pairOf(2)]))).toBe(false);
		const straightFive = playOf([
			c(3, 'hearts'),
			c(4, 'diamonds'),
			c(5, 'clubs'),
			c(6, 'spades'),
			c(7, 'hearts'),
		]);
		const straightSix = playOf([
			c(3, 'hearts'),
			c(4, 'diamonds'),
			c(5, 'clubs'),
			c(6, 'spades'),
			c(7, 'hearts'),
			c(8, 'clubs'),
		]);
		expect(beats(straightSix, straightFive)).toBe(false);
		expect(beats(straightFive, straightSix)).toBe(false);
		const pairRunThree = playOf([...pairOf(3), ...pairOf(4), ...pairOf(5)]);
		const pairRunFour = playOf([...pairOf(3), ...pairOf(4), ...pairOf(5), ...pairOf(6)]);
		expect(beats(pairRunFour, pairRunThree)).toBe(false);
	});

	test('same-count different-category combos cannot follow', () => {
		const straightSix = playOf([
			c(3, 'hearts'),
			c(4, 'diamonds'),
			c(5, 'clubs'),
			c(6, 'spades'),
			c(7, 'hearts'),
			c(8, 'clubs'),
		]);
		const pairRunThree = playOf([...pairOf(3), ...pairOf(4), ...pairOf(5)]);
		expect(beats(pairRunThree, straightSix)).toBe(false);
		expect(beats(straightSix, pairRunThree)).toBe(false);
		const bareAirplaneTwelve = playOf([
			...tripleOf(3),
			...tripleOf(4),
			...tripleOf(5),
			...tripleOf(6),
		]);
		const airplaneSinglesTwelve = playOf([
			...tripleOf(4),
			...tripleOf(5),
			...tripleOf(6),
			c(8, 'hearts'),
			c(10, 'diamonds'),
			c(12, 'clubs'),
		]);
		expect(bareAirplaneTwelve.combo.category).toBe('airplane');
		expect(airplaneSinglesTwelve.combo.category).toBe('airplane-singles');
		expect(beats(bareAirplaneTwelve, airplaneSinglesTwelve)).toBe(false);
		expect(beats(airplaneSinglesTwelve, bareAirplaneTwelve)).toBe(false);
	});

	test('same shape follows by core strength', () => {
		const low = playOf([
			c(3, 'hearts'),
			c(4, 'diamonds'),
			c(5, 'clubs'),
			c(6, 'spades'),
			c(7, 'hearts'),
		]);
		const high = playOf([
			c(4, 'hearts'),
			c(5, 'diamonds'),
			c(6, 'clubs'),
			c(7, 'spades'),
			c(8, 'hearts'),
		]);
		expect(beats(high, low)).toBe(true);
		expect(beats(low, high)).toBe(false);

		const tripleSingleLow = playOf([...tripleOf(3), c(4, 'hearts')]);
		const tripleSingleHigh = playOf([...tripleOf(4), c(5, 'spades')]);
		expect(beats(tripleSingleHigh, tripleSingleLow)).toBe(true);
		// wings never influence strength
		expect(beats(playOf([...tripleOf(3), c(9, 'hearts')]), tripleSingleLow)).toBe(false);

		const airplaneLow = playOf([...tripleOf(3), ...tripleOf(4), c(5, 'hearts'), c(5, 'spades')]);
		const airplaneHigh = playOf([...tripleOf(4), ...tripleOf(5), c(6, 'hearts'), c(6, 'spades')]);
		expect(beats(airplaneHigh, airplaneLow)).toBe(true);
		// same k required: 8-card airplane-singles cannot follow a 12-card one
		const airplaneTwelve = playOf([
			...tripleOf(3),
			...tripleOf(4),
			...tripleOf(5),
			c(8, 'hearts'),
			c(10, 'diamonds'),
			c(12, 'clubs'),
		]);
		expect(airplaneTwelve.combo.category).toBe('airplane-singles');
		expect(beats(airplaneTwelve, airplaneLow)).toBe(false);
	});

	test('bombs override any ordinary combo across lengths', () => {
		const bombThree = playOf([...quadOf(3)]);
		const bombFour = playOf([...quadOf(4)]);
		const straight = playOf([
			c(10, 'hearts'),
			c(11, 'diamonds'),
			c(12, 'clubs'),
			c(13, 'spades'),
			c(14, 'hearts'),
		]);
		const airplaneSingles = playOf([
			...tripleOf(10),
			...tripleOf(11),
			...tripleOf(12),
			c(6, 'hearts'),
			c(8, 'diamonds'),
			c(9, 'clubs'),
		]);
		expect(airplaneSingles.combo.category).toBe('airplane-singles');
		expect(beats(bombThree, straight)).toBe(true);
		expect(beats(bombThree, airplaneSingles)).toBe(true);
		expect(beats(straight, bombThree)).toBe(false);
		expect(beats(bombFour, bombThree)).toBe(true);
		expect(beats(bombThree, bombFour)).toBe(false);
	});

	test('rocket overrides everything except itself', () => {
		const rocket = playOf([j('black'), j('red')]);
		const bomb = playOf([...quadOf(2)]);
		const pair = playOf([...pairOf(2)]);
		expect(beats(rocket, bomb)).toBe(true);
		expect(beats(rocket, pair)).toBe(true);
		expect(beats(bomb, rocket)).toBe(false);
		expect(beats(pair, rocket)).toBe(false);
		expect(beats(rocket, rocket)).toBe(false);
	});
});

describe('scoreRound', () => {
	test('landlord win pays the landlord double from each farmer', () => {
		expect(scoreRound(0, 'landlord', 1)).toEqual([2, -1, -1]);
		expect(scoreRound(1, 'landlord', 3)).toEqual([-3, 6, -3]);
		expect(scoreRound(2, 'landlord', 2)).toEqual([-2, -2, 4]);
	});

	test('farmer win costs the landlord double', () => {
		expect(scoreRound(0, 'farmers', 1)).toEqual([-2, 1, 1]);
		expect(scoreRound(1, 'farmers', 3)).toEqual([3, -6, 3]);
		expect(scoreRound(2, 'farmers', 2)).toEqual([2, 2, -4]);
	});

	test('cap 32 bounds losses to 64/32 points', () => {
		expect(scoreRound(1, 'landlord', 32)).toEqual([-32, 64, -32]);
		expect(scoreRound(1, 'farmers', 32)).toEqual([32, -64, 32]);
	});

	test('deltas are always zero-sum within loss bounds', () => {
		for (const seat of [0, 1, 2]) {
			for (const side of ['landlord', 'farmers'] as const) {
				for (const multiplier of [1, 2, 3, 32]) {
					const deltas = scoreRound(seat, side, multiplier);
					expect(deltas).toHaveLength(3);
					expect(deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
					expect(Math.abs(deltas[seat])).toBeLessThanOrEqual(64);
					for (let farmer = 0; farmer < 3; farmer += 1) {
						if (farmer !== seat) expect(Math.abs(deltas[farmer])).toBeLessThanOrEqual(32);
					}
				}
			}
		}
	});

	test('rejects invalid seats, sides and multipliers', () => {
		expect(() => scoreRound(3, 'landlord', 1)).toThrow(RangeError);
		expect(() => scoreRound(-1, 'landlord', 1)).toThrow(RangeError);
		expect(() => scoreRound(1.5, 'landlord', 1)).toThrow(RangeError);
		expect(() => scoreRound(NaN, 'farmers', 1)).toThrow(RangeError);
		expect(() => scoreRound(0, 'players' as unknown as LandlordWinningSide, 1)).toThrow(RangeError);
		expect(() => scoreRound(0, 'landlord', 0)).toThrow(RangeError);
		expect(() => scoreRound(0, 'landlord', 33)).toThrow(RangeError);
		expect(() => scoreRound(0, 'landlord', 2.5)).toThrow(RangeError);
		expect(() => scoreRound(0, 'landlord', -1)).toThrow(RangeError);
		expect(() => scoreRound(0, 'landlord', NaN)).toThrow(RangeError);
	});
});

/** The first `count` canonical cards of one rank (hearts, diamonds, clubs, spades). */
const rankCards = (rank: Rank, count: number): LandlordCard[] =>
	[c(rank, 'hearts'), c(rank, 'diamonds'), c(rank, 'clubs'), c(rank, 'spades')].slice(0, count);

/**
 * Test-only independent oracle: enumerates every non-empty rank-count
 * sub-multiset (0..held at each of the 15 ranks), reconstructs one canonical
 * physical selection and applies the classifier directly. Deliberately
 * shares nothing with the constructive generator or its wing allocator.
 */
function oracleKeys(hand: readonly LandlordCard[]): Set<string> {
	const held = rankCountsOf(hand);
	// Fixed canonical order (strength, then suit order) so every bucket takes
	// its cards in canonical order regardless of hand input order.
	const byCanonical = (a: LandlordCard, b: LandlordCard): number => {
		const strengthOrder = cardStrength(a) - cardStrength(b);
		if (strengthOrder !== 0) return strengthOrder;
		const suitIndex = (card: LandlordCard) =>
			'suit' in card ? SUITS.indexOf(card.suit as Suit) : 0;
		return suitIndex(a) - suitIndex(b);
	};
	const canonical = [...hand].sort(byCanonical);
	const buckets: LandlordCard[][] = Array.from({ length: 15 }, () => []);
	for (const card of canonical) buckets[cardStrength(card) - 3].push(card);
	const keys = new Set<string>();
	const counts = new Array<number>(15).fill(0);
	const walk = (index: number): void => {
		if (index === 15) {
			if (counts.some((n) => n > 0)) {
				const cards: LandlordCard[] = [];
				for (let rank = 0; rank < 15; rank += 1) {
					for (let t = 0; t < counts[rank]; t += 1) cards.push(buckets[rank][t]);
				}
				for (let i = 1; i < cards.length; i += 1) {
					if (byCanonical(cards[i - 1], cards[i]) > 0) {
						throw new Error('oracle selection left canonical card order');
					}
				}
				if (evaluateCombo(cards)) keys.add(rankCountKey(counts));
			}
			return;
		}
		for (let n = 0; n <= held[index]; n += 1) {
			counts[index] = n;
			walk(index + 1);
		}
		counts[index] = 0;
	};
	walk(0);
	return keys;
}

/** Structural invariants: unique keys, owned canonical cards, valid combos. */
function assertEntriesWellFormed(
	hand: readonly LandlordCard[],
	entries: readonly LandlordComboEntry[],
): void {
	const handIds = new Set(hand.map(idOf));
	const keys = new Set<string>();
	for (const entry of entries) {
		expect(keys.has(entry.key)).toBe(false);
		keys.add(entry.key);
		expect(rankCountKey(entry.counts)).toBe(entry.key);
		expect(rankCountKey(rankCountsOf(entry.cards))).toBe(entry.key);
		for (const card of entry.cards) expect(handIds.has(idOf(card))).toBe(true);
		const play = evaluateCombo(entry.cards);
		if (!play) throw new Error(`entry must classify: ${entry.key}`);
		expect(play.combo).toEqual(entry.combo);
	}
}

/** Exact accepted key-set equality plus runtime logging (console.warn only). */
function expectOracleAgreement(hand: readonly LandlordCard[], label: string): LandlordComboEntry[] {
	const started = performance.now();
	const entries = listCombos(hand);
	const constructiveMs = performance.now() - started;
	const oracleStarted = performance.now();
	const oracle = oracleKeys(hand);
	const oracleMs = performance.now() - oracleStarted;
	assertEntriesWellFormed(hand, entries);
	const produced = entries.map((entry) => entry.key);
	expect([...oracle].sort()).toEqual([...produced].sort());
	// Canonicalization is invariant under hand permutation.
	const reshuffled = [...hand];
	const random = makeRandom(99);
	for (let i = reshuffled.length - 1; i > 0; i -= 1) {
		const swap = Math.floor(random() * (i + 1));
		[reshuffled[i], reshuffled[swap]] = [reshuffled[swap], reshuffled[i]];
	}
	expect(listCombos(reshuffled)).toEqual(entries);
	console.warn(
		`listCombos ${label}: ${entries.length} constructive patterns in ${constructiveMs.toFixed(1)}ms; ` +
			`oracle ${oracle.size} patterns in ${oracleMs.toFixed(1)}ms`,
	);
	return entries;
}

describe('listCombos (constructive rank-pattern enumeration)', () => {
	/** Rank-count key from sparse index/count pairs. */
	const keyWith = (entries: Array<[number, number]>): string => {
		const vector = new Array<number>(15).fill(0);
		for (const [index, count] of entries) vector[index] = count;
		return vector.join(',');
	};

	test('empty hand lists nothing; malformed or duplicate input throws', () => {
		expect(listCombos([])).toEqual([]);
		expect(() => listCombos('' as unknown as LandlordCard[])).toThrow(RangeError);
		expect(() => listCombos([c(3, 'hearts'), c(3, 'hearts')])).toThrow(RangeError);
		expect(() => listCombos([{ rank: 15, suit: 'hearts' } as unknown as LandlordCard])).toThrow(
			RangeError,
		);
		expect(() => listCombos([{ joker: 'green' } as unknown as LandlordCard])).toThrow(RangeError);
	});

	test('tie order follows canonical card identities, not rank-count keys', () => {
		const entries = listCombos([
			c(3, 'hearts'),
			c(3, 'diamonds'),
			c(3, 'clubs'),
			c(4, 'hearts'),
			c(5, 'hearts'),
		]);
		const tripleSingles = entries.filter((entry) => entry.combo.category === 'triple-single');
		expect(tripleSingles).toHaveLength(2);
		expect(tripleSingles[0].cards).toEqual([
			c(3, 'hearts'),
			c(3, 'diamonds'),
			c(3, 'clubs'),
			c(4, 'hearts'),
		]);
		expect(tripleSingles[1].cards).toEqual([
			c(3, 'hearts'),
			c(3, 'diamonds'),
			c(3, 'clubs'),
			c(5, 'hearts'),
		]);
	});

	test('one canonical representative per rank pattern from a small hand', () => {
		const entries = listCombos([c(3, 'clubs'), c(3, 'hearts'), c(4, 'spades')]);
		expect(entries.map((entry) => entry.combo.category)).toEqual(['pair', 'single', 'single']);
		expect(entries.map((entry) => entry.key)).toEqual([
			keyWith([[0, 2]]),
			keyWith([[0, 1]]),
			keyWith([[1, 1]]),
		]);
		// Representatives take the first bucket cards in fixed suit order.
		expect(entries[0].cards).toEqual([c(3, 'hearts'), c(3, 'clubs')]);
		expect(entries[1].cards).toEqual([c(3, 'hearts')]);
		expect(entries[2].cards).toEqual([c(4, 'spades')]);
	});

	test('held quads supply singles, pairs, triples, bombs, run cards and wings', () => {
		const hand = [
			...rankCards(9, 4),
			c(3, 'hearts'),
			c(4, 'hearts'),
			c(5, 'hearts'),
			c(6, 'hearts'),
			c(7, 'hearts'),
			c(7, 'diamonds'),
			c(8, 'hearts'),
			c(8, 'diamonds'),
		];
		const keys = new Set(listCombos(hand).map((entry) => entry.key));
		expect(keys.has(keyWith([[6, 1]]))).toBe(true); // single 9
		expect(keys.has(keyWith([[6, 2]]))).toBe(true); // pair 9
		expect(keys.has(keyWith([[6, 3]]))).toBe(true); // triple 9
		expect(keys.has(keyWith([[6, 4]]))).toBe(true); // bomb 9
		expect(
			keys.has(
				keyWith([
					[0, 1],
					[1, 1],
					[2, 1],
					[3, 1],
					[4, 1],
					[5, 1],
				]),
			),
		).toBe(true);
		expect(
			keys.has(
				keyWith([
					[0, 1],
					[1, 1],
					[2, 1],
					[3, 1],
					[4, 1],
					[5, 1],
					[6, 1],
				]),
			),
		).toBe(true);
		expect(
			keys.has(
				keyWith([
					[4, 2],
					[5, 2],
					[6, 2],
				]),
			),
		).toBe(true); // pair-run through 9
		expect(
			keys.has(
				keyWith([
					[6, 4],
					[5, 2],
				]),
			),
		).toBe(true); // pair as two single wings
		expect(
			keys.has(
				keyWith([
					[6, 4],
					[5, 1],
					[4, 1],
				]),
			),
		).toBe(true); // two single wings
	});

	test('core-wing exclusion holds and overlapping generation dedupes to one entry', () => {
		const entries = listCombos([...rankCards(3, 4), ...rankCards(4, 2)]);
		expect(entries.map((entry) => entry.key)).toEqual([
			keyWith([[0, 4]]), // bomb
			keyWith([
				[0, 4],
				[1, 2],
			]), // four-two-singles
			keyWith([[0, 2]]),
			keyWith([[1, 2]]),
			keyWith([[0, 1]]),
			keyWith([[1, 1]]),
			keyWith([[0, 3]]),
			keyWith([
				[0, 3],
				[1, 2],
			]), // triple-pair
			keyWith([
				[0, 3],
				[1, 1],
			]), // triple-single
		]);
		expect(entries[0].combo).toEqual({ category: 'bomb', count: 4, coreRank: 3, runLength: 0 });
		expect(entries[1].combo).toEqual({
			category: 'four-two-singles',
			count: 6,
			coreRank: 3,
			runLength: 0,
		});

		// 333444555666: one vector classified once — bare airplane wins over the
		// airplane-singles reading (k=3 core 444..666 with 333 as wings).
		const airplane = listCombos([
			...rankCards(3, 3),
			...rankCards(4, 3),
			...rankCards(5, 3),
			...rankCards(6, 3),
		]);
		const vector = airplane.filter(
			(entry) =>
				entry.key ===
				keyWith([
					[0, 3],
					[1, 3],
					[2, 3],
					[3, 3],
				]),
		);
		expect(vector).toHaveLength(1);
		expect(vector[0].combo).toEqual({ category: 'airplane', count: 12, coreRank: 6, runLength: 4 });
	});

	test('oracle: 333444555666777 + 8 9 10 + both jokers (k=5 single wings)', () => {
		expectOracleAgreement(
			[
				...rankCards(3, 3),
				...rankCards(4, 3),
				...rankCards(5, 3),
				...rankCards(6, 3),
				...rankCards(7, 3),
				c(8, 'hearts'),
				c(9, 'hearts'),
				c(10, 'hearts'),
				j('black'),
				j('red'),
			],
			'wing-heavy triples+jokers',
		);
	}, 120_000);

	test('oracle: 333444555666 + 77 88 99 TT (k=3/4 pair wings)', () => {
		expectOracleAgreement(
			[
				...rankCards(3, 3),
				...rankCards(4, 3),
				...rankCards(5, 3),
				...rankCards(6, 3),
				...rankCards(7, 2),
				...rankCards(8, 2),
				...rankCards(9, 2),
				...rankCards(10, 2),
			],
			'pair-wing airplanes',
		);
	}, 120_000);

	test('oracle: 5 doubled ranks + 10 single ranks including both jokers', () => {
		expectOracleAgreement(
			[
				...rankCards(3, 2),
				c(4, 'hearts'),
				...rankCards(5, 2),
				c(6, 'hearts'),
				...rankCards(7, 2),
				c(8, 'hearts'),
				...rankCards(9, 2),
				c(10, 'hearts'),
				...rankCards(11, 2),
				c(12, 'hearts'),
				c(13, 'hearts'),
				c(14, 'hearts'),
				c(2, 'hearts'),
				j('black'),
				j('red'),
			],
			'high-submultiset',
		);
	}, 300_000);

	test('oracle: k=4 single wings with a held quad', () => {
		expectOracleAgreement(
			[
				...rankCards(3, 3),
				...rankCards(4, 3),
				...rankCards(5, 3),
				...rankCards(6, 3),
				c(7, 'hearts'),
				c(8, 'hearts'),
				c(9, 'hearts'),
				c(10, 'hearts'),
				...rankCards(2, 4),
			],
			'k=4 single wings',
		);
	}, 120_000);

	test('oracle: four-with-two forms across four held quads', () => {
		expectOracleAgreement(
			[
				...rankCards(3, 4),
				...rankCards(4, 4),
				...rankCards(5, 4),
				...rankCards(6, 4),
				...rankCards(7, 2),
				...rankCards(8, 2),
			],
			'four-with-two',
		);
	}, 120_000);

	test('oracle: 20 seeded 20-card deals', () => {
		const random = makeRandom(2026);
		for (let deal = 1; deal <= 20; deal += 1) {
			const hand = shuffleLandlordDeck(random).slice(0, 20);
			expectOracleAgreement(hand, `seeded deal ${deal}`);
		}
	}, 300_000);
});
