/**
 * Pure Big Two table transitions (HPA-1064): stake selection, an active hand
 * and a finished result are distinct phases carrying one numeric balance.
 * Real hands come from seeded deals driven through the public API; the
 * finished transition is additionally stubbed through deterministic hand
 * fixtures so the exact 39-point loss, 117-point win and the design's
 * remaining-counts example are asserted verbatim.
 */

import { describe, expect, test } from 'bun:test';
import type { Card, Rank, Suit } from '../cards';
import { createTrick } from '../shedding/trick';
import { suggestAction } from './bots';
import { viewFor } from './game';
import {
	STAKES,
	act,
	adoptBalance,
	createTable,
	deal,
	newHand,
	selectStake,
	stakeError,
	type Settlement,
	type TableSession,
} from './table';
import type { BigTwoHandState, BigTwoPlay, SeatIndex } from './types';

/** Test-local seeded PRNG copied verbatim from game.sim.test.ts. */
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
const play = (specs: string) => ({ type: 'play', cards: hand(specs) }) as const;
const PASS = { type: 'pass' } as const;

const isThreeOfDiamonds = (card: Card): boolean => card.rank === 3 && card.suit === 'diamonds';

/** Active-hand fixture: disjoint specs, the 3♦ holder opens, firstPlay on. */
function stubHand(parts: readonly string[]): BigTwoHandState {
	const hands = parts.map((part) => hand(part)) as unknown as BigTwoHandState['hands'];
	const opener = hands.findIndex((cards) => cards.some(isThreeOfDiamonds)) as SeatIndex;
	return {
		hands,
		trick: createTrick<BigTwoPlay>(4, opener),
		firstPlay: true,
		result: null,
	};
}

/** Playing-phase session over a stub hand with a locked stake. */
function stubSession(parts: readonly string[], stake: number, balance: number): TableSession {
	return { phase: 'playing', balance, stake, hand: stubHand(parts) };
}

/** Seat 0 holds 13 cards when seat 1 goes out: deltas [−39, 49, −1, −9]. */
const LOSS_PARTS = [
	'4♣ 5♣ 6♣ 7♣ 8♣ 9♣ 10♣ 11♣ 12♣ 13♣ 14♣ 2♣ 2♠',
	'3♦',
	'4♦',
	'5♦ 6♦ 7♦ 8♦ 9♦ 10♦ 11♦ 12♦ 13♦',
] as const;

/** Seat 0 goes out on the 3♦ while every rival holds all 13: deltas [117, −39, −39, −39]. */
const WIN_PARTS = [
	'3♦',
	'3♣ 4♣ 5♣ 6♣ 7♣ 8♣ 9♣ 10♣ 11♣ 12♣ 13♣ 14♣ 2♣',
	'3♥ 4♥ 5♥ 6♥ 7♥ 8♥ 9♥ 10♥ 11♥ 12♥ 13♥ 14♥ 2♥',
	'4♦ 5♦ 6♦ 7♦ 8♦ 9♦ 10♦ 11♦ 12♦ 13♦ 14♦ 2♦ 3♠',
] as const;

/** The design example: remaining [0, 13, 10, 5] → deltas [64, −39, −20, −5]. */
const EXAMPLE_PARTS = [
	'3♦',
	'3♣ 4♣ 5♣ 6♣ 7♣ 8♣ 9♣ 10♣ 11♣ 12♣ 13♣ 14♣ 2♣',
	'3♥ 4♥ 5♥ 6♥ 7♥ 8♥ 9♥ 10♥ 11♥ 12♥',
	'4♦ 5♦ 6♦ 7♦ 8♦',
] as const;

/** Spec seat roster: human Hint, then Shark, Maniac and Rock. */
const ROSTER = ['hint', 'tight-aggressive', 'loose-aggressive', 'tight-passive'] as const;

/** 52 successful plays with at most 3 passes between them, as in game.sim.test.ts. */
const MAX_ACTIONS = 208;

/** Entry price per stake, aligned with STAKES: 39/195/390/975. */
const PRICES = [39, 195, 390, 975] as const;

interface FinishedRun {
	readonly session: TableSession;
	readonly settlements: readonly Settlement[];
}

/**
 * Drive one seeded dealt hand to completion through the public table API,
 * the spec rivals suggesting for every seat. Collects the settlements of
 * every accepted action so the single-finish invariant is checked by the
 * caller.
 */
function playToFinish(seed: number, stake: number, balance: number): FinishedRun {
	const started = deal(selectStake(createTable(balance), stake), mulberry32(seed));
	if (!started.ok) throw new Error(`seeded deal failed: ${started.reason}`);
	let session = started.session;
	const settlements: Settlement[] = [];
	for (let limit = 0; limit < MAX_ACTIONS; limit += 1) {
		if (session.phase !== 'playing') throw new Error('hand left play without a settlement');
		const turn = session.hand.trick.turn as SeatIndex;
		const action = suggestAction(viewFor(session.hand, turn), ROSTER[turn]);
		if (action === null) throw new Error('engine suggested nothing on an active turn');
		const result = act(session, turn, action);
		if (!result.ok) throw new Error(`engine suggested a rejected action: ${result.reason}`);
		if (result.settlement === null) {
			expect(result.session.phase).toBe('playing');
			session = result.session;
			continue;
		}
		settlements.push(result.settlement);
		session = result.session;
		expect(session.phase).toBe('finished');
		return { session, settlements };
	}
	throw new Error('hand did not finish within 208 actions');
}

describe('STAKES', () => {
	test('pins the stake board', () => {
		expect([...STAKES]).toEqual([1, 5, 10, 25]);
	});
});

describe('stakeError', () => {
	test('each stake is affordable exactly at 39×stake and one chip below is insufficient', () => {
		[...STAKES].forEach((stake, index) => {
			const price = PRICES[index]!;
			expect(stakeError(stake, price)).toBeNull();
			expect(stakeError(stake, price - 1)).toBe('insufficient-balance');
		});
	});

	test('stakes outside the board are invalid', () => {
		for (const stake of [0, 2, 3, 4, 50, -5, 2.5, Number.NaN]) {
			expect(stakeError(stake, 975)).toBe('invalid-stake');
		}
	});

	test('zero chips cannot afford any stake', () => {
		for (const stake of STAKES) {
			expect(stakeError(stake, 0)).toBe('insufficient-balance');
		}
	});
});

describe('createTable', () => {
	test('starts in stake selection carrying the numeric balance', () => {
		const session = createTable(195);
		expect(session.phase).toBe('selecting');
		expect(session.balance).toBe(195);
		expect(typeof session.balance).toBe('number');
		expect(session.stake).toBeNull();
	});
});

describe('selectStake', () => {
	test('stores an affordable stake and allows re-selection before dealing', () => {
		let session = createTable(195);
		session = selectStake(session, 1);
		expect(session.stake).toBe(1);
		session = selectStake(session, 5);
		expect(session.stake).toBe(5);
	});

	test('returns the session unchanged for invalid or unaffordable stakes', () => {
		const session = createTable(195);
		expect(selectStake(session, 3)).toBe(session);
		expect(selectStake(session, 25)).toBe(session);
		expect(selectStake(session, Number.NaN)).toBe(session);
	});

	test('does nothing outside the selection phase', () => {
		const playing = stubSession(LOSS_PARTS, 1, 39);
		expect(selectStake(playing, 25)).toBe(playing);
		const finished = act(playing, 1, play('3♦'));
		if (!finished.ok || finished.session.phase !== 'finished') throw new Error('stub hand frozen');
		expect(selectStake(finished.session, 25)).toBe(finished.session);
	});
});

describe('deal', () => {
	test('deals a fresh hand, locks the stake and leaves chips unchanged', () => {
		const selecting = selectStake(createTable(195), 5);
		const result = deal(selecting, mulberry32(1));
		if (!result.ok || result.session.phase !== 'playing') {
			throw new Error(`deal should succeed: ${result.ok ? 'wrong phase' : result.reason}`);
		}
		const session = result.session;
		expect(session.phase).toBe('playing');
		expect(session.balance).toBe(195);
		expect(session.stake).toBe(5);
		expect(session.hand.hands.map((cards) => cards.length)).toEqual([13, 13, 13, 13]);
		// An active hand carries no settlement: abandonment debits nothing.
		expect('netDelta' in session).toBe(false);
	});

	test('requires a chosen stake', () => {
		const session = createTable(195);
		expect(deal(session, mulberry32(1))).toEqual({ ok: false, reason: 'stake-required' });
		expect(session.phase).toBe('selecting');
	});

	test('revalidates affordability at the final Deal check', () => {
		const result = deal({ phase: 'selecting', balance: 38, stake: 1 }, mulberry32(1));
		expect(result).toEqual({ ok: false, reason: 'insufficient-balance' });
	});
});

describe('act', () => {
	test('rejects out-of-turn actions and leaves the hand untouched', () => {
		let seed = 1;
		let playing = deal(selectStake(createTable(195), 1), mulberry32(seed));
		if (!playing.ok || playing.session.phase !== 'playing') throw new Error('deal should succeed');
		let session = playing.session;
		while (session.hand.trick.turn === 0) {
			seed += 1;
			playing = deal(selectStake(createTable(195), 1), mulberry32(seed));
			if (!playing.ok || playing.session.phase !== 'playing')
				throw new Error('deal should succeed');
			session = playing.session;
		}
		const handBefore = session.hand;
		const result = act(session, 0, PASS);
		expect(result).toEqual({ ok: false, reason: 'not-your-turn' });
		expect(session.hand).toBe(handBefore);
		expect(session.phase).toBe('playing');
	});

	test('drives a real seeded hand to exactly one settlement at the dealt stake', () => {
		const { session, settlements } = playToFinish(1, 5, 195);
		if (session.phase !== 'finished') throw new Error('hand should finish with a settlement');
		expect(settlements.length).toBe(1);
		const settlement = settlements[0]!;
		const result = session.hand.result;
		if (result === null) throw new Error('finished hand must carry a result');
		expect(result.deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
		expect(settlement.netDelta).toBe(result.deltas[0]! * 5);
		expect(settlement.balance).toBe(195 + settlement.netDelta);
		expect(session.netDelta).toBe(settlement.netDelta);
		expect(session.balance).toBe(settlement.balance);
		expect(session.stake).toBe(5);
	});

	test('settles a 39-point loss at stake 1 down to zero chips', () => {
		const result = act(stubSession(LOSS_PARTS, 1, 39), 1, play('3♦'));
		if (!result.ok || result.session.phase !== 'finished')
			throw new Error('finishing act rejected');
		const session = result.session;
		expect(result.settlement).toEqual({ netDelta: -39, balance: 0 });
		expect(session.netDelta).toBe(-39);
		expect(session.balance).toBe(0);
		expect(session.hand.result?.deltas).toEqual([-39, 49, -1, -9]);
	});

	test('settles a 117-point win at stake 1', () => {
		const result = act(stubSession(WIN_PARTS, 1, 39), 0, play('3♦'));
		if (!result.ok || result.session.phase !== 'finished')
			throw new Error('finishing act rejected');
		const session = result.session;
		expect(result.settlement).toEqual({ netDelta: 117, balance: 156 });
		expect(session.netDelta).toBe(117);
		expect(session.balance).toBe(156);
		expect(session.hand.result?.deltas).toEqual([117, -39, -39, -39]);
	});

	test('scores the design example as 320 chips at stake 5', () => {
		const result = act(stubSession(EXAMPLE_PARTS, 5, 195), 0, play('3♦'));
		if (!result.ok || result.session.phase !== 'finished')
			throw new Error('finishing act rejected');
		const session = result.session;
		expect(session.hand.result?.deltas).toEqual([64, -39, -20, -5]);
		expect(result.settlement).toEqual({ netDelta: 320, balance: 515 });
	});
});

describe('post-finish', () => {
	test('further actions are rejected and cannot settle the session again', () => {
		const finished = act(stubSession(EXAMPLE_PARTS, 5, 195), 0, play('3♦'));
		if (!finished.ok || finished.session.phase !== 'finished') throw new Error('stub hand frozen');
		const session = finished.session;
		expect(act(session, 0, PASS)).toEqual({ ok: false, reason: 'no-active-hand' });
		expect(act(session, 2, play('3♣'))).toEqual({ ok: false, reason: 'no-active-hand' });
		expect(session.phase).toBe('finished');
		expect(session.netDelta).toBe(320);
		expect(session.balance).toBe(515);
	});
});

describe('newHand', () => {
	test('returns to stake selection carrying the post-hand balance', () => {
		const finished = act(stubSession(EXAMPLE_PARTS, 5, 195), 0, play('3♦'));
		if (!finished.ok || finished.session.phase !== 'finished') throw new Error('stub hand frozen');
		const selecting = newHand(finished.session);
		expect(selecting.phase).toBe('selecting');
		expect(selecting.balance).toBe(515);
		expect(selecting.stake).toBeNull();
		// The carried balance funds the next hand without any wallet call.
		const result = deal(selectStake(selecting, 1), mulberry32(1));
		if (!result.ok) throw new Error(`redeal should succeed: ${result.reason}`);
		expect(result.session.balance).toBe(515);
	});

	test('leaves unfinished sessions alone', () => {
		const playing = stubSession(LOSS_PARTS, 1, 39);
		expect(newHand(playing)).toBe(playing);
	});
});

describe('adoptBalance', () => {
	test('replaces the balance and keeps a stake the new balance still covers', () => {
		const selecting = selectStake(createTable(195), 5);
		const adopted = adoptBalance(selecting, 300);
		expect(adopted.phase).toBe('selecting');
		expect(adopted.balance).toBe(300);
		expect(adopted.stake).toBe(5);
	});

	test('drops a stake the adopted balance can no longer cover', () => {
		const selecting = selectStake(createTable(195), 5);
		const adopted = adoptBalance(selecting, 194);
		expect(adopted.phase).toBe('selecting');
		expect(adopted.balance).toBe(194);
		expect(adopted.stake).toBeNull();
		expect(selectStake(adopted, 1).stake).toBe(1);
	});

	test('an adopted active hand stays active with its stake locked', () => {
		const playing = stubSession(LOSS_PARTS, 25, 975);
		if (playing.phase !== 'playing') throw new Error('stub session must be active');
		const hand = playing.hand;
		const adopted = adoptBalance(playing, 500);
		if (adopted.phase !== 'playing') throw new Error('adoption must keep the hand active');
		expect(adopted.balance).toBe(500);
		expect(adopted.stake).toBe(25);
		expect(adopted.hand).toBe(hand);
	});

	test('an adopted finished hand keeps its result, netDelta and final hand', () => {
		const finished = act(stubSession(EXAMPLE_PARTS, 5, 195), 0, play('3♦'));
		if (!finished.ok || finished.session.phase !== 'finished') throw new Error('stub hand frozen');
		const adopted = adoptBalance(finished.session, 5000);
		if (adopted.phase !== 'finished') throw new Error('adoption must keep the hand finished');
		expect(adopted.balance).toBe(5000);
		expect(adopted.stake).toBe(5);
		expect(adopted.hand).toBe(finished.session.hand);
		expect(adopted.hand.result?.deltas).toEqual([64, -39, -20, -5]);
		expect(adopted.netDelta).toBe(320);
	});
});
