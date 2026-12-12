/**
 * Unit tests for the shared trick core (design §3)
 */

import { describe, expect, test } from 'bun:test';
import {
	checkTrickAction,
	checkTrickTurn,
	createTrick,
	advanceTrick,
	type TrickAction,
	type TrickRejection,
	type TrickState,
} from './trick';

/** String plays ordered lexicographically: 'b' beats 'a', 'c' beats 'b'. */
const beatsString = (play: string, incumbent: string) => play > incumbent;

function expectOk<Play>(
	state: TrickState<Play>,
	seat: number,
	action: TrickAction<Play>,
	beats: (play: Play, incumbent: Play) => boolean,
): TrickState<Play> {
	const result = advanceTrick(state, seat, action, beats);
	expect(result.ok).toBe(true);
	if (!result.ok) throw new Error(`unexpected rejection ${result.rejection}`);
	return result.state;
}

function expectRejected<Play>(
	state: TrickState<Play>,
	seat: number,
	action: TrickAction<Play>,
	beats: (play: Play, incumbent: Play) => boolean,
	rejection: TrickRejection,
): void {
	const snapshot = structuredClone(state);
	expect(checkTrickAction(state, seat, action, beats)).toBe(rejection);
	const result = advanceTrick(state, seat, action, beats);
	expect(result.ok).toBe(false);
	if (!result.ok) expect(result.rejection).toBe(rejection);
	expect(state).toEqual(snapshot);
}

describe('createTrick', () => {
	test('starts with null lead, zero passes, null outSeat at the opening seat', () => {
		expect(createTrick<string>(3, 0)).toEqual({
			seatCount: 3,
			turn: 0,
			lead: null,
			passes: 0,
			outSeat: null,
		});
		expect(createTrick<string>(4, 2).turn).toBe(2);
	});

	test('rejects invalid seat counts and opening seats at construction', () => {
		for (const seatCount of [1, 0, -1, 1.5, Number.NaN]) {
			expect(() => createTrick<string>(seatCount, 0)).toThrow(RangeError);
		}
		for (const openingSeat of [-1, 3, 1.5, Number.NaN]) {
			expect(() => createTrick<string>(3, openingSeat)).toThrow(RangeError);
		}
	});
});

describe('three seats', () => {
	test('lead, passes by everyone else, reset returns turn to the lead author', () => {
		let state = createTrick<string>(3, 0);
		state = expectOk(state, 0, { type: 'play', play: 'b', goesOut: false }, beatsString);
		expect(state.lead).toEqual({ play: 'b', seat: 0 });
		expect(state.turn).toBe(1);
		expect(state.passes).toBe(0);

		state = expectOk(state, 1, { type: 'pass' }, beatsString);
		expect(state.turn).toBe(2);
		expect(state.passes).toBe(1);
		expect(state.lead).toEqual({ play: 'b', seat: 0 });

		// seatCount − 1 consecutive passes clear the lead and return to seat 0.
		state = expectOk(state, 2, { type: 'pass' }, beatsString);
		expect(state.lead).toBeNull();
		expect(state.passes).toBe(0);
		expect(state.turn).toBe(0);
		expect(state.outSeat).toBeNull();
	});

	test('a passed seat may re-enter and play on a later lead', () => {
		let state = createTrick<string>(3, 0);
		state = expectOk(state, 0, { type: 'play', play: 'a', goesOut: false }, beatsString);
		state = expectOk(state, 1, { type: 'pass' }, beatsString);
		state = expectOk(state, 2, { type: 'play', play: 'b', goesOut: false }, beatsString);
		// Seat 1 passed earlier; after seat 0 passes, the trick returns to seat 1.
		state = expectOk(state, 0, { type: 'pass' }, beatsString);
		expect(state.turn).toBe(1);
		state = expectOk(state, 1, { type: 'play', play: 'c', goesOut: false }, beatsString);
		expect(state.lead).toEqual({ play: 'c', seat: 1 });
		expect(state.turn).toBe(2);
		expect(state.passes).toBe(0);
	});
});

describe('four seats', () => {
	test('turn wraps modulo seatCount on lead and advances on pass', () => {
		let state = createTrick<string>(4, 3);
		state = expectOk(state, 3, { type: 'play', play: 'a', goesOut: false }, beatsString);
		expect(state.turn).toBe(0);
		state = expectOk(state, 0, { type: 'pass' }, beatsString);
		expect(state.turn).toBe(1);
		expect(state.passes).toBe(1);
	});

	test('a beat resets nonzero passes while replacing the lead', () => {
		let state = createTrick<string>(4, 0);
		state = expectOk(state, 0, { type: 'play', play: 'a', goesOut: false }, beatsString);
		state = expectOk(state, 1, { type: 'pass' }, beatsString);
		expect(state.passes).toBe(1);
		state = expectOk(state, 2, { type: 'play', play: 'b', goesOut: false }, beatsString);
		expect(state.lead).toEqual({ play: 'b', seat: 2 });
		expect(state.passes).toBe(0);
		expect(state.turn).toBe(3);
	});
});

describe('rejections', () => {
	test('cannot pass on a free lead', () => {
		const state = createTrick<string>(3, 1);
		expectRejected(state, 1, { type: 'pass' }, beatsString, 'cannot-pass-on-lead');
	});

	test('wrong actor for pass and play', () => {
		const state = createTrick<string>(3, 0);
		expectRejected(state, 1, { type: 'pass' }, beatsString, 'not-your-turn');
		expectRejected(
			state,
			1,
			{ type: 'play', play: 'z', goesOut: false },
			beatsString,
			'not-your-turn',
		);
	});

	test('non-beating play against an incumbent', () => {
		const base = createTrick<string>(3, 0);
		const state = expectOk(base, 0, { type: 'play', play: 'c', goesOut: false }, beatsString);
		expectRejected(
			state,
			1,
			{ type: 'play', play: 'a', goesOut: false },
			beatsString,
			'does-not-beat',
		);
		expectRejected(
			state,
			1,
			{ type: 'play', play: 'c', goesOut: false },
			beatsString,
			'does-not-beat',
		);
	});

	test('goesOut freezes the turn on the winner and every later action is hand-over', () => {
		let state = createTrick<string>(3, 1);
		state = expectOk(state, 1, { type: 'play', play: 'z', goesOut: true }, beatsString);
		expect(state.outSeat).toBe(1);
		expect(state.turn).toBe(1);
		expect(state.lead).toEqual({ play: 'z', seat: 1 });
		expect(state.passes).toBe(0);

		// Terminal rejection from the winner, a follower, and even on a free trick.
		expectRejected(state, 1, { type: 'pass' }, beatsString, 'hand-over');
		expectRejected(state, 2, { type: 'pass' }, beatsString, 'hand-over');
		expectRejected(state, 2, { type: 'play', play: 'a', goesOut: true }, beatsString, 'hand-over');
	});

	test('hand-over takes precedence over wrong actor, irrespective of action', () => {
		const base = createTrick<string>(3, 0);
		const state = expectOk(base, 0, { type: 'play', play: 'q', goesOut: true }, beatsString);
		// Seat 2 is both out of turn and acting after hand-over: hand-over wins.
		expect(checkTrickTurn(state, 2)).toBe('hand-over');
		expectRejected(state, 2, { type: 'pass' }, beatsString, 'hand-over');
		expectRejected(state, 2, { type: 'play', play: 'a', goesOut: false }, beatsString, 'hand-over');
	});

	test('winning play replaces an existing lead, resets nonzero passes, keeps the winner as turn', () => {
		let state = createTrick<string>(3, 0);
		state = expectOk(state, 0, { type: 'play', play: 'a', goesOut: false }, beatsString);
		state = expectOk(state, 1, { type: 'pass' }, beatsString);
		expect(state.passes).toBe(1);
		state = expectOk(state, 2, { type: 'play', play: 'z', goesOut: true }, beatsString);
		expect(state.lead).toEqual({ play: 'z', seat: 2 });
		expect(state.passes).toBe(0);
		expect(state.outSeat).toBe(2);
		expect(state.turn).toBe(2);
	});
});

describe('synthetic override predicate (different-size plays)', () => {
	type Sizes = number[];
	/** Permits any play, including a different-size one over an incumbent. */
	const anyBeats = () => true;
	/** Never beats: even an identical play is rejected. */
	const neverBeats = () => false;

	test('check and advance agree on the override acceptance', () => {
		let state = createTrick<Sizes>(3, 0);
		state = expectOk(state, 0, { type: 'play', play: [1, 2], goesOut: false }, anyBeats);
		state = expectOk(state, 1, { type: 'pass' }, anyBeats);
		expect(
			checkTrickAction(state, 2, { type: 'play', play: [9], goesOut: false }, anyBeats),
		).toBeNull();
		state = expectOk(state, 2, { type: 'play', play: [9], goesOut: false }, anyBeats);
		expect(state.lead).toEqual({ play: [9], seat: 2 });
		expect(state.passes).toBe(0);
		expect(state.turn).toBe(0);
	});

	test('check and advance agree on the override rejection', () => {
		const base = createTrick<Sizes>(3, 0);
		const state = expectOk(base, 0, { type: 'play', play: [1], goesOut: false }, anyBeats);
		expectRejected(
			state,
			1,
			{ type: 'play', play: [9, 9, 9], goesOut: false },
			neverBeats,
			'does-not-beat',
		);
	});
});

describe('checkTrickTurn', () => {
	test('null on turn, not-your-turn otherwise, hand-over once outSeat is set', () => {
		const base = createTrick<string>(3, 1);
		expect(checkTrickTurn(base, 1)).toBeNull();
		expect(checkTrickTurn(base, 0)).toBe('not-your-turn');
		const out = createTrick<string>(3, 1);
		out.outSeat = 1;
		expect(checkTrickTurn(out, 2)).toBe('hand-over');
		expect(checkTrickTurn(out, 1)).toBe('hand-over');
	});
});
