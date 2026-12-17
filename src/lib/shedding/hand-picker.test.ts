/**
 * Unit tests for the game-agnostic hand picker (design §3). The Landlord
 * import is TEST-ONLY: the picker module itself stays free of game rules.
 */

import { describe, expect, test } from 'bun:test';
import type { Rank, Suit } from '../cards';
import { cardId } from '../fight-the-landlord/rules';
import type { LandlordCard, LandlordJoker } from '../fight-the-landlord/types';
import { createHandPicker } from './hand-picker';

/** Caller-owned plain card payload, shaped exactly as rules.ts expects. */
const c = (rank: Rank, suit: Suit): LandlordCard => ({ rank, suit });
const j = (joker: LandlordJoker): LandlordCard => ({ joker });

/**
 * Valid 20-card Landlord hand including both jokers: quads of 3-5, pairs of
 * 6-8, black and red joker.
 */
const HAND: LandlordCard[] = [
	...([3, 4, 5] as const).flatMap((rank) =>
		(['hearts', 'diamonds', 'clubs', 'spades'] as const).map((suit) => c(rank, suit)),
	),
	c(6, 'hearts'),
	c(6, 'spades'),
	c(7, 'hearts'),
	c(7, 'diamonds'),
	c(8, 'hearts'),
	c(8, 'clubs'),
	j('black'),
	j('red'),
];

const idOrNull = (card: LandlordCard) => cardId(card);
/** Fixture ids are non-null by construction; assert it, then erase the null. */
const idOf = (card: LandlordCard) => {
	const id = cardId(card);
	if (id === null) throw new Error(`fixture card has no id: ${JSON.stringify(card)}`);
	return id;
};

/** Shallow clone of a card object: same id, different identity. */
const clone = (card: LandlordCard): LandlordCard =>
	'joker' in card ? { joker: card.joker } : { rank: card.rank, suit: card.suit };

const idsOf = (cards: readonly LandlordCard[]) => cards.map(idOf);

describe('hand picker', () => {
	test('fixture ids are non-null', () => {
		expect(HAND).toHaveLength(20);
		const ids = HAND.map(idOrNull);
		for (const id of ids) expect(id).not.toBeNull();
		expect(new Set(ids).size).toBe(20);
	});

	test('toggle selects and deselects one id, projected in display order', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		expect(picker.selected(HAND)).toEqual([]);

		picker.toggle(HAND[1]);
		picker.toggle(HAND[17]);
		expect(idsOf(picker.selected(HAND))).toEqual([idOf(HAND[1]), idOf(HAND[17])]);

		picker.toggle(HAND[1]);
		expect(idsOf(picker.selected(HAND))).toEqual([idOf(HAND[17])]);
	});

	test('selection survives clones and re-sorts via ids, not object identity', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		picker.toggle(HAND[16]);
		picker.toggle(HAND[0]);

		// The re-sort must actually reverse the two picked cards' relative
		// order (3♥ sorts before 8♥ ascending, so descending flips them): a
		// picker that ignored the display order would still see HAND order
		// (3♥ before 8♥) and this assertion would fail.
		const sorted = [...HAND].toSorted((a, b) => (idOf(a) < idOf(b) ? 1 : -1));
		expect(idsOf(picker.selected(sorted))).toEqual([idOf(HAND[16]), idOf(HAND[0])]);

		const clones = HAND.map(clone);
		expect(idsOf(picker.selected(clones))).toEqual([idOf(HAND[0]), idOf(HAND[16])]);

		picker.toggle(clones[16]);
		expect(idsOf(picker.selected(clones))).toEqual([idOf(HAND[0])]);
	});

	test('replaceFromHint swaps the whole selection to the hint cards', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		picker.toggle(HAND[2]);
		picker.toggle(HAND[3]);

		const hint = [HAND[5], HAND[19]];
		picker.replaceFromHint(hint);
		expect(idsOf(picker.selected(HAND))).toEqual(idsOf(hint));

		picker.toggle(HAND[5]);
		expect(idsOf(picker.selected(HAND))).toEqual([idOf(HAND[19])]);
	});

	test('reconcile drops played ids and keeps the rest in display order', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		picker.toggle(HAND[0]);
		picker.toggle(HAND[4]);
		picker.toggle(HAND[18]);

		const remaining = HAND.slice(2);
		picker.reconcile(remaining);
		expect(idsOf(picker.selected(remaining))).toEqual([idOf(HAND[4]), idOf(HAND[18])]);
	});

	test('reconcile against a fresh deal clears stale ids', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		picker.toggle(HAND[1]);
		picker.toggle(HAND[19]);

		const freshDeal = HAND.slice(20); // empty: nothing from the old deal remains
		picker.reconcile(freshDeal);
		expect(picker.selected(HAND)).toEqual([]);
		expect(picker.selected(freshDeal)).toEqual([]);
	});

	test('clear empties the selection', () => {
		const picker = createHandPicker<LandlordCard>(idOf);
		picker.toggle(HAND[6]);
		picker.toggle(HAND[7]);
		expect(picker.selected(HAND)).toHaveLength(2);

		picker.clear();
		expect(picker.selected(HAND)).toEqual([]);
	});
});
