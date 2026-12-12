/**
 * Full-hand simulation through the public Big Two API (design §6). Every
 * decision comes from suggestAction on the acting seat's fresh view, every
 * move is applied through applyAction, and deck conservation, termination,
 * the winner and the score are re-derived independently in this test from
 * the final hands and this file's own record of accepted plays. The only
 * randomness is the seeded deal: bots and Hint are fully deterministic.
 */

import { describe, expect, test } from 'bun:test';
import { createDeck, type Card } from '../cards';
import {
	applyAction,
	createBigTwoHand,
	suggestAction,
	viewFor,
	type BigTwoAction,
	type BigTwoProfileId,
	type BigTwoResult,
	type SeatIndex,
} from './index';

/** Test-local seeded PRNG copied verbatim from src/lib/slots/ReelManager.test.ts. */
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

/** Hint plus the three painted rivals; Station is not seated by default. */
const ROSTER: readonly BigTwoProfileId[] = [
	'hint',
	'tight-aggressive',
	'loose-aggressive',
	'tight-passive',
];

/** 52 successful plays with at most 3 passes between plays. */
const MAX_ACTIONS = 208;
const HAND_COUNT = 300;
/** Hands per test block: keeps each block well under Bun's default 5s timeout
 * even on a loaded machine (worst observed 10-seed chunk: 2.6s, 5.1s loaded). */
const HANDS_PER_TEST = 5;
const REPLAY_SEEDS = [1, 42, 77, 128, 300] as const;

/** Canonical card identity for deck accounting. */
const cardId = (card: Card): string => `${card.rank}:${card.suit}`;

/** Compact card label for traces: rank plus suit initial, e.g. 3D, 14S. */
const cardLabel = (card: Card): string => `${card.rank}${card.suit[0]!.toUpperCase()}`;

/** Sorted identities of the untouched 52-card deck: every hand must rebuild exactly this. */
const DECK_IDS = createDeck().map(cardId).sort().join('|');

/**
 * Seat profiles for one hand: the roster rotates by hand index, so over the
 * run every seat — including Hint's own — is driven by every profile.
 */
function profilesForHand(handIndex: number): readonly BigTwoProfileId[] {
	return [0, 1, 2, 3].map((seat) => ROSTER[(seat + handIndex) % ROSTER.length]!);
}

interface TraceStep {
	seat: SeatIndex;
	profile: BigTwoProfileId;
	action: BigTwoAction;
}

function describeAction(action: BigTwoAction): string {
	return action.type === 'pass' ? 'pass' : `play ${action.cards.map(cardLabel).join(' ')}`;
}

/** One line per accepted action; included verbatim in every failure message. */
function formatTrace(trace: readonly TraceStep[]): string {
	return trace.length === 0
		? '(empty)'
		: trace
				.map(
					(step, index) =>
						`${index + 1} ${step.profile}@${step.seat} ${describeAction(step.action)}`,
				)
				.join('\n');
}

/**
 * Independent score from remaining counts: each loser pays 1/card for 1–9
 * cards left, 2/card for 10–12 and 3/card for 13; the winner collects the pot.
 */
function independentDeltas(remaining: readonly number[], winner: SeatIndex): number[] {
	let pot = 0;
	const deltas = remaining.map((count, seat) => {
		if (seat === winner) return 0;
		const points = count <= 9 ? count : count <= 12 ? count * 2 : count * 3;
		pot += points;
		return -points;
	});
	deltas[winner] = pot;
	return deltas;
}

interface HandOutcome {
	readonly result: BigTwoResult;
	readonly trace: readonly TraceStep[];
	readonly actions: number;
}

/**
 * Drive one seeded hand to completion through the public API only. Any
 * violated invariant — rejected suggestion, unconserved deck, deadlock,
 * missing winner, wrong score — throws with the seed and the compact trace.
 */
function runHand(seed: number): HandOutcome {
	const trace: TraceStep[] = [];
	const played: Card[] = [];
	let state = createBigTwoHand(mulberry32(seed));
	const profiles = profilesForHand(seed - 1);
	function fail(message: string): never {
		throw new Error(
			`seed ${seed}: ${message}\ntrace (${trace.length} actions):\n${formatTrace(trace)}`,
		);
	}
	/** Engine calls must never let an unexpected throw escape without the step context. */
	function guard<T>(label: string, thunk: () => T): T {
		try {
			return thunk();
		} catch (error) {
			fail(`${label} threw: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	let actions = 0;
	while (state.result === null) {
		actions += 1;
		if (actions > MAX_ACTIONS) fail(`exceeded ${MAX_ACTIONS} actions — deadlock`);
		const seat = state.trick.turn as SeatIndex;
		const profile = profiles[seat]!;
		const label = `action ${actions}: ${profile}@${seat}`;
		const view = guard(`${label} viewFor`, () => viewFor(state, seat));
		const action = guard(`${label} suggestAction`, () => suggestAction(view, profile));
		if (action === null) fail(`${label} got no suggestion`);
		const applied = guard(`${label} applyAction`, () => applyAction(state, seat, action));
		if (!applied.ok) {
			fail(`${label} ${describeAction(action)} rejected: ${applied.reason}`);
		}
		trace.push({ seat, profile, action });
		// Track accepted plays externally; never read engine internals for the ledger.
		if (action.type === 'play') played.push(...action.cards);
		state = applied.state;
		const ids = [...state.hands.flat(), ...played].map(cardId).sort().join('|');
		if (ids !== DECK_IDS) fail(`action ${actions}: deck not conserved (lost or duplicated cards)`);
	}
	if (state.trick.outSeat === null) fail('hand ended without an out seat');
	const { result } = state;
	if (result === null) fail('hand ended without a result');
	const remaining = state.hands.map((hand) => hand.length);
	const emptySeats = remaining.filter((count) => count === 0).length;
	if (
		emptySeats !== 1 ||
		remaining[result.winner] !== 0 ||
		state.trick.outSeat !== result.winner ||
		result.remaining.some((count, seat) => count !== remaining[seat])
	) {
		fail(`expected exactly one winner at the out seat: empty seats ${emptySeats}`);
	}
	const computed = independentDeltas(remaining, result.winner);
	const scored = `computed [${computed.join(', ')}] vs result [${result.deltas.join(', ')}]`;
	if (JSON.stringify(computed) !== JSON.stringify(result.deltas)) fail(`score mismatch: ${scored}`);
	if (computed.reduce((sum, delta) => sum + delta, 0) !== 0) fail(`not zero-sum: ${scored}`);
	if (Math.min(...computed) < -39) fail(`single-seat loss exceeds 39: ${scored}`);
	return { result, trace, actions };
}

describe('big-two full-hand simulation', () => {
	for (let group = 0; group < HAND_COUNT / HANDS_PER_TEST; group += 1) {
		const first = group * HANDS_PER_TEST + 1;
		const last = first + HANDS_PER_TEST - 1;
		test(`drives seeds ${first}–${last} to a single winner with accepted moves and exact zero-sum scores`, () => {
			for (let seed = first; seed <= last; seed += 1) {
				const outcome = runHand(seed);
				expect(outcome.actions, `seed ${seed}`).toBeLessThanOrEqual(MAX_ACTIONS);
			}
		});
	}

	for (const seed of REPLAY_SEEDS) {
		test(`replaying seed ${seed} reproduces the exact trace and result`, () => {
			const first = runHand(seed);
			const second = runHand(seed);
			let diffAt = -1;
			const common = Math.min(first.trace.length, second.trace.length);
			for (let i = 0; i < common; i += 1) {
				if (JSON.stringify(first.trace[i]) !== JSON.stringify(second.trace[i])) {
					diffAt = i;
					break;
				}
			}
			const divergence =
				diffAt === -1
					? `no differing step within the common prefix (${common} actions)`
					: `first differing step ${diffAt + 1}`;
			const context =
				`seed ${seed} replay: ${divergence}\n` +
				`results: first ${JSON.stringify(first.result)} vs second ${JSON.stringify(second.result)}\n` +
				`first trace:\n${formatTrace(first.trace)}\n` +
				`second trace:\n${formatTrace(second.trace)}`;
			expect(second.trace, `${context}\ntrace mismatch`).toEqual(first.trace);
			expect(second.result, `${context}\nresult mismatch`).toEqual(first.result);
		});
	}

	test('suggestAction with hint returns the same action twice for the same view', () => {
		const recorded = runHand(11);
		const opening = createBigTwoHand(mulberry32(11));
		const openingView = viewFor(opening, opening.trick.turn as SeatIndex);
		expect(suggestAction(openingView, 'hint')).toEqual(suggestAction(openingView, 'hint'));

		// Rebuild a mid-hand state by replaying the recorded trace's first half,
		// then confirm the hint suggestion is stable on that view too.
		let state = createBigTwoHand(mulberry32(11));
		const half = Math.floor(recorded.trace.length / 2);
		for (const step of recorded.trace.slice(0, half)) {
			const applied = applyAction(state, step.seat, step.action);
			if (!applied.ok) throw new Error(`seed 11 replay step rejected: ${applied.reason}`);
			state = applied.state;
		}
		const view = viewFor(state, state.trick.turn as SeatIndex);
		expect(suggestAction(view, 'hint')).toEqual(suggestAction(view, 'hint'));
	});
});
