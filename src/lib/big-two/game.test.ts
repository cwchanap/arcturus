import { describe, expect, test } from 'bun:test';
import { createDeck, createShuffledDeck, type Card, type Rank, type Suit } from '../cards';
import { createTrick } from '../shedding/trick';
import { analyzeTurn, applyAction, checkAction, createBigTwoHand, viewFor } from './game';
import { compareCards, evaluateCombo, listCombos, scoreRound } from './rules';
import type {
	BigTwoAction,
	BigTwoApplyResult,
	BigTwoCheckResult,
	BigTwoCombo,
	BigTwoComboCategory,
	BigTwoHandState,
	BigTwoPlay,
	BigTwoResult,
	BigTwoTrickLead,
	SeatIndex,
} from './types';

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const SUIT_OF_GLYPH: Record<string, Suit> = {
	'♦': 'diamonds',
	'♣': 'clubs',
	'♥': 'hearts',
	'♠': 'spades',
};

function card(spec: string): Card {
	return { rank: Number.parseInt(spec, 10) as Rank, suit: SUIT_OF_GLYPH[spec.slice(-1)]! };
}

const hand = (specs: string): Card[] => specs.split(' ').map(card);
const identityOf = (card: Card): string => `${card.rank}:${card.suit}`;
const isThreeOfDiamonds = (card: Card): boolean => card.rank === 3 && card.suit === 'diamonds';

const play = (specs: string): BigTwoAction => ({ type: 'play', cards: hand(specs) });
const EMPTY_PLAY: BigTwoAction = { type: 'play', cards: [] };
const PASS: BigTwoAction = { type: 'pass' };

const PRIMARY = [
	'3♦ 3♣ 3♥ 4♣ 5♣ 6♣ 7♣ 4♠ 5♠ 6♠ 7♠ 8♠ 9♠',
	'3♠ 4♥ 5♥ 6♥ 7♥ 8♥ 9♥ 10♥ 11♥ 12♥ 13♥ 14♥ 2♥',
	'4♦ 5♦ 6♦ 7♦ 8♦ 9♦ 10♦ 11♦ 12♦ 2♦ 2♣ 8♣ 9♣',
	'13♦ 14♦ 10♣ 11♣ 12♣ 13♣ 14♣ 2♠ 10♠ 11♠ 12♠ 13♠ 14♠',
];

function buildState(
	parts: readonly string[],
	opts: { firstPlay?: boolean; turn?: SeatIndex } = {},
): BigTwoHandState {
	const hands = parts.map((part) => hand(part)) as unknown as BigTwoHandState['hands'];
	const opener = hands.findIndex((cards) => cards.some(isThreeOfDiamonds)) as SeatIndex;
	return {
		hands,
		trick: createTrick<BigTwoPlay>(4, opts.turn ?? opener),
		firstPlay: opts.firstPlay ?? true,
		result: null,
	};
}

/** Fixture state over the full deal; throws unless the parts partition all 52 cards. */
function makeState(
	parts: readonly string[],
	opts: { firstPlay?: boolean; turn?: SeatIndex } = {},
): BigTwoHandState {
	const cards = parts.flatMap((part) => hand(part));
	if (cards.length !== 52 || new Set(cards.map(identityOf)).size !== 52) {
		throw new Error('fixture must deal the full deck as disjoint hands');
	}
	return buildState(parts, opts);
}

/** Place an evaluated lead into the trick (firstPlay off, turn passes on). */
function withLead(state: BigTwoHandState, leadSeat: SeatIndex, specs: string): BigTwoHandState {
	return {
		...state,
		firstPlay: false,
		trick: {
			...state.trick,
			turn: ((leadSeat + 1) % 4) as SeatIndex,
			lead: { play: evaluateCombo(hand(specs)), seat: leadSeat },
		},
	};
}

const cloneState = (state: BigTwoHandState): BigTwoHandState =>
	JSON.parse(JSON.stringify(state)) as BigTwoHandState;

function rejectionOf(result: BigTwoApplyResult | BigTwoCheckResult): string {
	if (result.ok) throw new Error('expected the action to be rejected');
	return result.reason;
}

function comboOf(result: BigTwoCheckResult): BigTwoCombo | null {
	if (!result.ok) throw new Error('expected the action to be accepted');
	return result.combo;
}

function nextState(result: BigTwoApplyResult): BigTwoHandState {
	if (!result.ok) throw new Error(`expected the action to be accepted: ${result.reason}`);
	return result.state;
}

function resultOf(state: BigTwoHandState): BigTwoResult {
	if (!state.result) throw new Error('expected a terminal result');
	return state.result;
}

const stateAfterOpening = (): BigTwoHandState =>
	nextState(applyAction(makeState(PRIMARY), 0, play('3♦')));
const endedMini = (): BigTwoHandState =>
	nextState(applyAction(buildState(['3♦', '4♣ 5♣', '6♦ 7♦', '8♠ 9♠']), 0, play('3♦')));

describe('createBigTwoHand', () => {
	test('deals 52 unique cards, 13 per seat, each hand in canonical order', () => {
		const state = createBigTwoHand(mulberry32(2026));
		const all = state.hands.flat();
		expect(all).toHaveLength(52);
		expect(new Set(all.map(identityOf)).size).toBe(52);
		for (const cards of state.hands) {
			expect(cards).toHaveLength(13);
			expect(cards).toEqual([...cards].sort(compareCards));
		}
	});

	test('deals four consecutive slices of the shuffled deck', () => {
		const deck = createShuffledDeck(mulberry32(11));
		const state = createBigTwoHand(mulberry32(11));
		state.hands.forEach((cards, index) => {
			const slice = deck.slice(index * 13, (index + 1) * 13);
			expect([...cards].sort(compareCards)).toEqual([...slice].sort(compareCards));
		});
	});

	test('seats the 3♦ holder first', () => {
		for (const seed of [1, 2, 3, 7, 42]) {
			const state = createBigTwoHand(mulberry32(seed));
			const holder = state.hands.findIndex((cards) => cards.some(isThreeOfDiamonds));
			expect(state.trick.turn).toBe(holder);
		}
	});

	test('the opening seat can be any seat across seeds', () => {
		const openers = new Set<number>();
		for (let seed = 1; openers.size < 4 && seed < 500; seed += 1) {
			openers.add(createBigTwoHand(mulberry32(seed)).trick.turn);
		}
		expect([...openers].sort()).toEqual([0, 1, 2, 3]);
	});

	test('a fresh hand has no lead, no result, and firstPlay set', () => {
		const state = createBigTwoHand(mulberry32(5));
		expect(state.trick.lead).toBeNull();
		expect(state.trick.passes).toBe(0);
		expect(state.trick.outSeat).toBeNull();
		expect(state.firstPlay).toBe(true);
		expect(state.result).toBeNull();
	});
});

describe('viewFor', () => {
	test('exposes only own cards and public state', () => {
		const state = createBigTwoHand(mulberry32(7));
		const view = viewFor(state, 2);
		expect(view.seat).toBe(2);
		expect(view.hand).toEqual(state.hands[2]);
		expect(view.remaining).toEqual([13, 13, 13, 13]);
		expect(view.firstPlay).toBe(true);
		expect(view.trick).toEqual(state.trick);
		expect(Object.keys(view).sort()).toEqual(['firstPlay', 'hand', 'remaining', 'seat', 'trick']);
	});

	test('the decision view cannot expose other hands', () => {
		const state = createBigTwoHand(mulberry32(7));
		for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
			const serialized = JSON.stringify(viewFor(state, seat));
			for (const other of [0, 1, 2, 3] as SeatIndex[]) {
				if (other === seat) continue;
				for (const foreign of state.hands[other]) {
					expect(serialized).not.toContain(JSON.stringify(foreign));
				}
			}
		}
	});

	test('view snapshots are independent of the state', () => {
		const state = createBigTwoHand(mulberry32(7));
		const view = viewFor(state, 0);
		const handSnapshot = [...view.hand];
		(view.hand as Card[]).push({ rank: 9, suit: 'clubs' });
		(view.remaining as number[])[1] = 99;
		expect(state.hands[0]).toEqual(handSnapshot);
		expect(state.hands[0]).toHaveLength(13);
		expect(state.hands[1]).toHaveLength(13);
	});

	test('mutating nested view cards or trick fields cannot reach the state', () => {
		const state = stateAfterOpening();
		const view = viewFor(state, 1);
		const lead = view.trick.lead;
		if (!lead) throw new Error('expected a lead after the opening play');
		const snapshot = JSON.stringify(state);
		// Type-level pin: every direct mutation below must fail to compile. Card
		// mutations assign a valid Rank so the only possible error is readonly.
		// @ts-expect-error view hand cards are Readonly<Card>
		view.hand[0].rank = 5;
		// @ts-expect-error view trick fields are readonly
		view.trick.turn = 99;
		// @ts-expect-error view lead seat is readonly
		lead.seat = 99;
		// @ts-expect-error view lead cards are Readonly<Card>
		lead.play.cards[0].rank = 5;
		(lead.play.combo.key as number[])[0] = 99; // cast-only: the combo key was already readonly
		expect(JSON.stringify(state)).toBe(snapshot);
		expect(viewFor(state, 1).trick.turn).not.toBe(99);
	});
});

describe('opening play legality', () => {
	test('the 3♦ opens as a single, pair, triple, and five-card straight', () => {
		const state = makeState(PRIMARY);
		const cases: readonly (readonly [string, BigTwoComboCategory, readonly number[]])[] = [
			['3♦', 'single', [3, 1]],
			['3♦ 3♣', 'pair', [3, 2]],
			['3♦ 3♣ 3♥', 'triple', [3]],
			['3♦ 4♣ 5♣ 6♣ 7♣', 'straight', [7, 2]],
		];
		for (const [specs, category, key] of cases) {
			expect(comboOf(checkAction(viewFor(state, 0), play(specs)))).toEqual({
				category,
				count: hand(specs).length,
				key,
			});
		}
	});

	test('a first play without the 3♦ is rejected, single or five-card', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), play('4♠')))).toBe('opening-card-required');
		expect(rejectionOf(checkAction(viewFor(state, 0), play('4♠ 5♠ 6♠ 7♠ 8♠')))).toBe(
			'opening-card-required',
		);
	});

	test('a wrong-seat opening play without the 3♦ is not-your-turn', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 1), play('3♠')))).toBe('not-your-turn');
		expect(rejectionOf(applyAction(state, 1, play('3♠')))).toBe('not-your-turn');
	});
});

describe('selection validation on the active turn', () => {
	test('an empty play is invalid-selection', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), EMPTY_PLAY))).toBe('invalid-selection');
		expect(rejectionOf(applyAction(state, 0, EMPTY_PLAY))).toBe('invalid-selection');
	});

	test('forged and unowned cards are invalid-selection', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), play('2♠')))).toBe('invalid-selection');
		expect(rejectionOf(checkAction(viewFor(state, 0), play('3♦ 14♣')))).toBe('invalid-selection');
	});

	test('malformed card shapes are invalid-selection on check and apply', () => {
		const state = makeState(PRIMARY);
		const forged = (cards: unknown[]): BigTwoAction =>
			({ type: 'play', cards }) as unknown as BigTwoAction;
		const cases: readonly unknown[][] = [
			[{ rank: '10', suit: 'hearts' }], // string rank
			[{ rank: 15, suit: 'hearts' }], // out-of-range rank
			[{ rank: 3 }], // missing suit
			[{ rank: 3, suit: 'stars' }], // unknown suit
			[{ rank: 3.5, suit: 'hearts' }], // non-integer rank
			[null], // non-object entry
			[undefined], // non-object entry
			[42], // primitive entry
		];
		const snapshot = JSON.stringify(state);
		for (const cards of cases) {
			expect(rejectionOf(checkAction(viewFor(state, 0), forged(cards)))).toBe('invalid-selection');
			expect(rejectionOf(applyAction(state, 0, forged(cards)))).toBe('invalid-selection');
		}
		expect(JSON.stringify(state)).toBe(snapshot);
	});

	test('malformed action payloads are invalid-selection, never a throw', () => {
		const state = makeState(PRIMARY);
		const cases: readonly unknown[] = [
			null,
			'play',
			{ type: 'play' },
			{ type: 'play', cards: null },
			{ type: 'fold', cards: hand('3♦') },
			{ type: 'play', cards: { length: 1, 0: hand('3♦')[0] } }, // array-like
		];
		const snapshot = JSON.stringify(state);
		for (const action of cases) {
			const forged = action as BigTwoAction;
			expect(rejectionOf(checkAction(viewFor(state, 0), forged))).toBe('invalid-selection');
			expect(rejectionOf(applyAction(state, 0, forged))).toBe('invalid-selection');
		}
		expect(JSON.stringify(state)).toBe(snapshot);
	});

	test('the forged-10♥ repro: rejected outright, no card vanishes, lead unchanged', () => {
		// Seat 1 owns 10♥ and 2♥. A string-rank "10♥" once passed the string-key
		// ownership check, evaluated as a single, and removeCards' splice(-1, 1)
		// then silently discarded the 2♥ instead.
		const state = stateAfterOpening();
		const forged = {
			type: 'play',
			cards: [{ rank: '10', suit: 'hearts' }],
		} as unknown as BigTwoAction;
		expect(rejectionOf(checkAction(viewFor(state, 1), forged))).toBe('invalid-selection');
		expect(rejectionOf(applyAction(state, 1, forged))).toBe('invalid-selection');
		expect(state.hands[1]).toHaveLength(13);
		expect(state.hands[1].some((c) => c.rank === 10 && c.suit === 'hearts')).toBe(true);
		expect(state.hands[1].some((c) => c.rank === 2 && c.suit === 'hearts')).toBe(true);
		expect(state.trick.lead?.play.cards).toEqual(hand('3♦'));
	});

	test('a duplicated card identity is invalid-selection', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), play('3♦ 3♦')))).toBe('invalid-selection');
	});

	test('unsupported owned selections are invalid-combo', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), play('3♦ 4♣ 5♠ 9♠')))).toBe('invalid-combo');
		expect(rejectionOf(checkAction(viewFor(state, 0), play('3♦ 3♣ 5♠')))).toBe('invalid-combo');
		expect(rejectionOf(checkAction(viewFor(state, 0), play('3♦ 5♠ 6♠ 7♠ 8♠')))).toBe(
			'invalid-combo',
		);
	});
});

describe('turn precedence and leads', () => {
	test('wrong-turn passes and malformed plays are not-your-turn', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(applyAction(state, 2, PASS))).toBe('not-your-turn');
		expect(rejectionOf(applyAction(state, 2, EMPTY_PLAY))).toBe('not-your-turn');
		expect(rejectionOf(applyAction(state, 2, play('2♠')))).toBe('not-your-turn');
	});

	test('no passing on a free lead', () => {
		const state = makeState(PRIMARY);
		expect(rejectionOf(checkAction(viewFor(state, 0), PASS))).toBe('cannot-pass-on-lead');
		expect(rejectionOf(applyAction(state, 0, PASS))).toBe('cannot-pass-on-lead');
	});

	test('a different card count never beats the lead', () => {
		const state = stateAfterOpening();
		expect(rejectionOf(checkAction(viewFor(state, 1), play('4♥ 5♥ 6♥ 7♥ 8♥')))).toBe(
			'does-not-beat',
		);
		const pairLead = withLead(makeState(PRIMARY), 1, '9♥');
		expect(rejectionOf(checkAction(viewFor(pairLead, 2), play('2♦ 2♣')))).toBe('does-not-beat');
	});

	test('a weaker or equal-rank play is rejected, a stronger one accepted', () => {
		const state = withLead(makeState(PRIMARY), 0, '9♠');
		expect(rejectionOf(checkAction(viewFor(state, 1), play('8♥')))).toBe('does-not-beat');
		expect(rejectionOf(checkAction(viewFor(state, 1), play('9♥')))).toBe('does-not-beat');
		expect(comboOf(checkAction(viewFor(state, 1), play('10♥')))).toEqual({
			category: 'single',
			count: 1,
			key: [10, 3],
		});
	});

	test('an exactly equal key never beats', () => {
		// Synthetic lead duplicating seat 2's pair identities to exercise the equality branch.
		const state = withLead(makeState(PRIMARY), 1, '2♦ 2♣');
		expect(rejectionOf(checkAction(viewFor(state, 2), play('2♦ 2♣')))).toBe('does-not-beat');
	});

	test('five-card categories order straight below flush', () => {
		const straightLead = withLead(makeState(PRIMARY), 2, '8♣ 9♣ 10♦ 11♦ 12♦');
		expect(comboOf(checkAction(viewFor(straightLead, 3), play('2♠ 10♠ 12♠ 13♠ 14♠')))).toEqual({
			category: 'flush',
			count: 5,
			key: [15, 4],
		});
		const flushLead = withLead(makeState(PRIMARY), 3, '2♠ 10♠ 12♠ 13♠ 14♠');
		expect(rejectionOf(checkAction(viewFor(flushLead, 0), play('3♦ 4♣ 5♣ 6♣ 7♣')))).toBe(
			'does-not-beat',
		);
	});

	test('a legal pass is accepted even when a beat exists', () => {
		const state = stateAfterOpening();
		expect(comboOf(checkAction(viewFor(state, 1), PASS))).toBeNull();
		const passed = nextState(applyAction(state, 1, PASS));
		expect(passed.trick.passes).toBe(1);
		expect(passed.trick.turn).toBe(2);
		expect(passed.hands[1]).toHaveLength(13);
	});
});

describe('trick flow', () => {
	test('passes accumulate and three passes reset the lead to its author', () => {
		let state = stateAfterOpening();
		state = nextState(applyAction(state, 1, PASS));
		state = nextState(applyAction(state, 2, PASS));
		state = nextState(applyAction(state, 3, PASS));
		expect(state.trick.lead).toBeNull();
		expect(state.trick.passes).toBe(0);
		expect(state.trick.turn).toBe(0);
	});

	test('the first-play restriction survives a trick reset', () => {
		let state = stateAfterOpening();
		state = nextState(applyAction(state, 1, PASS));
		state = nextState(applyAction(state, 2, PASS));
		state = nextState(applyAction(state, 3, PASS));
		const reopened = nextState(applyAction(state, 0, play('4♠')));
		expect(reopened.trick.lead?.play.combo.category).toBe('single');
		expect(reopened.firstPlay).toBe(false);
	});

	test('a seat that passed may re-enter the same trick', () => {
		let state = stateAfterOpening();
		state = nextState(applyAction(state, 1, PASS));
		state = nextState(applyAction(state, 2, play('4♦')));
		state = nextState(applyAction(state, 3, PASS));
		state = nextState(applyAction(state, 0, play('5♣')));
		const reentered = nextState(applyAction(state, 1, play('9♥')));
		expect(reentered.trick.lead).toEqual({
			seat: 1,
			play: { cards: hand('9♥'), combo: { category: 'single', count: 1, key: [9, 3] } },
		});
	});
});

describe('applyAction state transitions', () => {
	test('a successful play removes cards, retains the lead, and clears firstPlay', () => {
		const state = makeState(PRIMARY);
		const next = nextState(applyAction(state, 0, play('3♦ 3♣')));
		expect(next.hands[0]).toEqual(
			state.hands[0].filter((c) => !(c.rank === 3 && c.suit !== 'hearts')),
		);
		expect(next.trick.lead).toEqual({
			seat: 0,
			play: { cards: hand('3♦ 3♣'), combo: { category: 'pair', count: 2, key: [3, 2] } },
		});
		expect(next.trick.turn).toBe(1);
		expect(next.trick.passes).toBe(0);
		expect(next.firstPlay).toBe(false);
		expect(next.result).toBeNull();
	});

	test('rejections leave the input state untouched', () => {
		const state = makeState(PRIMARY);
		const snapshot = JSON.stringify(state);
		applyAction(state, 1, play('3♠'));
		applyAction(state, 0, EMPTY_PLAY);
		applyAction(state, 0, play('2♠'));
		applyAction(state, 0, play('3♦ 4♣ 5♠ 9♠'));
		applyAction(state, 0, play('4♠'));
		applyAction(state, 0, PASS);
		expect(JSON.stringify(state)).toBe(snapshot);
	});

	test('a successful action leaves the input state untouched', () => {
		const state = makeState(PRIMARY);
		const snapshot = JSON.stringify(state);
		nextState(applyAction(state, 0, play('3♦')));
		expect(JSON.stringify(state)).toBe(snapshot);
	});

	test('the new state shares nothing with caller-owned arrays or the input state', () => {
		const state = makeState(PRIMARY);
		const cards = hand('3♦ 3♣');
		const played = [...cards];
		const next = nextState(applyAction(state, 0, { type: 'play', cards }));
		cards.length = 0;
		expect(next.trick.lead?.play.cards).toEqual(played);
		(state.hands[0] as Card[]).push({ rank: 14, suit: 'spades' });
		expect(next.hands[0]).toHaveLength(11);
	});

	test('later mutations of action cards or input state cannot rewrite a new state', () => {
		const state = makeState(PRIMARY);
		const cards = hand('3♦ 3♣');
		const next = nextState(applyAction(state, 0, { type: 'play', cards }));
		const snapshot = JSON.stringify({ hands: next.hands, lead: next.trick.lead });
		cards[0].rank = 5;
		cards[1].suit = 'spades';
		(state.hands[1][0] as Card).rank = 5;
		expect(next.trick.lead?.play.cards).toEqual(hand('3♦ 3♣'));
		expect(JSON.stringify({ hands: next.hands, lead: next.trick.lead })).toBe(snapshot);
	});

	test('a pass shares no acting hand array or retained lead with the input state', () => {
		const state = stateAfterOpening();
		const next = nextState(applyAction(state, 1, PASS));
		const snapshot = JSON.stringify({ hands: next.hands, lead: next.trick.lead });
		(state.hands[1] as Card[]).length = 0;
		(state.hands[2][0] as Card).rank = 5;
		// @ts-expect-error the state's trick projection is readonly too; a valid
		// Rank keeps the only error the readonly one (runtime-only mutation)
		if (state.trick.lead) state.trick.lead.play.cards[0].rank = 5;
		expect(JSON.stringify({ hands: next.hands, lead: next.trick.lead })).toBe(snapshot);
		expect(next.hands[1]).toHaveLength(13);
	});
});

describe('going out and scoring', () => {
	test('the last card ends the hand, retains the winning lead, and scores once', () => {
		const state = buildState(['3♦', '4♣ 5♣', '6♦ 7♦', '8♠ 9♠']);
		const next = nextState(applyAction(state, 0, play('3♦')));
		expect(next.trick.outSeat).toBe(0);
		expect(next.trick.turn).toBe(0);
		expect(next.trick.passes).toBe(0);
		const winningLead: BigTwoTrickLead = {
			seat: 0,
			play: { cards: hand('3♦'), combo: { category: 'single', count: 1, key: [3, 1] } },
		};
		expect(next.trick.lead).toEqual(winningLead);
		expect(viewFor(next, 0).trick.lead).toEqual(winningLead);
		expect(next.hands[0]).toHaveLength(0);
		expect(next.firstPlay).toBe(false);
		expect(next.result).toEqual({ winner: 0, remaining: [0, 2, 2, 2], deltas: [6, -2, -2, -2] });
	});

	test('a scripted full game scores mixed remaining counts', () => {
		const MIXED = [
			'3♦ 4♥ 5♥ 6♥ 7♥ 8♥ 9♥ 10♥ 11♥ 12♥ 13♥ 14♥ 2♥',
			'3♠ 4♠ 5♠ 6♠ 7♠ 8♠ 9♠ 10♠ 11♠ 12♠ 13♠ 14♠ 2♠',
			'2♣ 3♣ 4♣ 5♣ 6♣ 7♣ 8♣ 9♣ 10♣ 11♣ 12♣ 13♣ 14♣',
			'4♦ 5♦ 6♦ 7♦ 8♦ 9♦ 10♦ 11♦ 12♦ 13♦ 14♦ 2♦ 3♥',
		];
		const lastSeats: readonly (readonly [SeatIndex, BigTwoAction])[] = [
			[0, play('3♦')],
			[1, play('3♠')],
			[2, PASS],
			[3, PASS],
			[0, PASS],
			...(
				['4♠', '5♠', '6♠', '7♠', '8♠', '9♠', '10♠', '11♠', '12♠', '13♠', '14♠', '2♠'] as const
			).flatMap((specs, index, leads): (readonly [SeatIndex, BigTwoAction])[] => {
				const trick: (readonly [SeatIndex, BigTwoAction])[] = [[1, play(specs)]];
				// The winning lead ends the hand — no passes may follow it.
				if (index === leads.length - 1) return trick;
				return [...trick, [2, PASS] as const, [3, PASS] as const, [0, PASS] as const];
			}),
		];
		let state = makeState(MIXED);
		const accepted: string[] = [];
		const deckIdentities = new Set(createDeck().map(identityOf));
		for (const [seat, action] of lastSeats) {
			state = nextState(applyAction(state, seat, action));
			if (action.type === 'play') {
				accepted.push(...action.cards.map(identityOf));
				// Independent accounting after every accepted play: accepted so far
				// and the four remaining hands must still be exactly the 52 real deck
				// cards — same size, no duplicates, no invented identities.
				const inPlay = [...accepted, ...state.hands.flat().map(identityOf)];
				expect(inPlay.length).toBe(52);
				expect(new Set(inPlay).size).toBe(inPlay.length);
				expect(inPlay.every((identity) => deckIdentities.has(identity))).toBe(true);
			}
		}
		expect(state.result).toEqual({
			winner: 1,
			remaining: [12, 0, 13, 13],
			deltas: [-24, 102, -39, -39],
		});
		expect(resultOf(state).deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
		expect(resultOf(state).deltas).toEqual(scoreRound([12, 0, 13, 13], 1));
		expect(state.trick.outSeat).toBe(1);
		expect(state.trick.passes).toBe(0);
		expect(state.trick.lead).toEqual({
			seat: 1,
			play: { cards: hand('2♠'), combo: { category: 'single', count: 1, key: [15, 4] } },
		});
		expect(state.hands[1]).toHaveLength(0);
		// Independent accounting: accepted cards are unique and, with the remaining
		// hands, partition the 52 unique deck cards exactly.
		expect(new Set(accepted).size).toBe(accepted.length);
		const remainingIdentities = state.hands.flat().map(identityOf);
		expect(accepted.length + remainingIdentities.length).toBe(52);
		expect(new Set([...accepted, ...remainingIdentities]).size).toBe(52);
	});
});

describe('terminal hand', () => {
	test('every action by any seat after the win is hand-over', () => {
		const state = endedMini();
		for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
			expect(rejectionOf(applyAction(state, seat, PASS))).toBe('hand-over');
			expect(rejectionOf(applyAction(state, seat, EMPTY_PLAY))).toBe('hand-over');
			expect(rejectionOf(applyAction(state, seat, play('4♣ 4♣')))).toBe('hand-over');
			expect(rejectionOf(applyAction(state, seat, play('9♠')))).toBe('hand-over');
		}
	});

	test('checkAction reports hand-over too', () => {
		const state = endedMini();
		expect(rejectionOf(checkAction(viewFor(state, 1), play('4♣')))).toBe('hand-over');
		expect(rejectionOf(checkAction(viewFor(state, 1), PASS))).toBe('hand-over');
	});
});

describe('analyzeTurn', () => {
	test('an active opener sees every combo, only 3♦ plays as legal, and no pass', () => {
		const state = makeState(PRIMARY);
		const analysis = analyzeTurn(viewFor(state, 0));
		expect(analysis.combos).toEqual(listCombos(state.hands[0]));
		expect(analysis.legal).toEqual(
			analysis.combos.filter((entry) => entry.cards.some(isThreeOfDiamonds)),
		);
		expect(analysis.legal.length).toBeGreaterThan(0);
		expect(analysis.canPass).toBe(false);
	});

	test('an active seat over a lead sees beating singles and canPass', () => {
		const state = stateAfterOpening();
		const analysis = analyzeTurn(viewFor(state, 1));
		expect(analysis.canPass).toBe(true);
		expect(analysis.legal).not.toEqual(analysis.combos);
		for (const entry of analysis.legal) {
			expect(entry.combo.count).toBe(1);
			expect(entry.combo.key).not.toEqual([3, 1]);
		}
	});

	test('inactive views keep the full combo list but expose no legal plays and no pass', () => {
		const midGame = stateAfterOpening();
		for (const seat of [0, 2, 3] as SeatIndex[]) {
			const analysis = analyzeTurn(viewFor(midGame, seat));
			expect(analysis.combos).toEqual(listCombos(midGame.hands[seat]));
			expect(analysis.legal).toEqual([]);
			expect(analysis.canPass).toBe(false);
		}
		const ended = endedMini();
		for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
			const analysis = analyzeTurn(viewFor(ended, seat));
			expect(analysis.combos).toEqual(listCombos(ended.hands[seat]));
			expect(analysis.legal).toEqual([]);
			expect(analysis.canPass).toBe(false);
		}
	});

	test('smoke: every exposed legal action and pass is accepted by applyAction', () => {
		const seeded = createBigTwoHand(mulberry32(99));
		const opener = seeded.trick.turn as SeatIndex;
		const opening = analyzeTurn(viewFor(seeded, opener));
		expect(opening.canPass).toBe(false);
		expect(opening.legal.length).toBeGreaterThan(0);
		for (const entry of opening.legal) {
			const applied = applyAction(cloneState(seeded), opener, { type: 'play', cards: entry.cards });
			expect(nextState(applied).trick.lead).not.toBeNull();
		}

		const three = seeded.hands[opener].find(isThreeOfDiamonds)!;
		const mid = nextState(applyAction(seeded, opener, { type: 'play', cards: [three] }));
		const actor = ((opener + 1) % 4) as SeatIndex;
		const analysis = analyzeTurn(viewFor(mid, actor));
		expect(analysis.canPass).toBe(true);
		for (const entry of analysis.legal) {
			expect(applyAction(cloneState(mid), actor, { type: 'play', cards: entry.cards }).ok).toBe(
				true,
			);
		}
		expect(applyAction(cloneState(mid), actor, PASS).ok).toBe(true);
	});

	test('checkAction and applyAction agree on direct invalid commands', () => {
		const state = stateAfterOpening();
		const commands: readonly BigTwoAction[] = [
			EMPTY_PLAY,
			play('3♦ 3♦'),
			play('13♦ 14♦'),
			play('3♦'),
			play('4♥ 5♥'),
			play('4♥ 5♥ 6♥ 7♥ 8♥'),
		];
		for (const action of commands) {
			const checked = checkAction(viewFor(state, 1), action);
			const applied = applyAction(state, 1, action);
			expect(checked.ok).toBe(false);
			expect(applied.ok).toBe(false);
			expect(rejectionOf(checked)).toBe(rejectionOf(applied));
		}
		const wrongTurn = checkAction(viewFor(state, 3), PASS);
		expect(rejectionOf(wrongTurn)).toBe('not-your-turn');
		expect(rejectionOf(applyAction(state, 3, PASS))).toBe(rejectionOf(wrongTurn));
	});
});
