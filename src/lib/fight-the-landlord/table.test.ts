/**
 * Pure Fight the Landlord table transitions (HPA-1066): stake selection, an
 * active hand and a finished result are distinct phases carrying one numeric
 * balance. Real hands come from seeded deals driven through the public API;
 * the finished transition is additionally scripted through deterministic
 * engine states so each role/outcome row of the settlement table is asserted
 * verbatim at base stake 5, and the capped-spring multiplier reuses the
 * engine fixture from game.test.ts.
 */

import { describe, expect, test } from 'bun:test';
import type { Rank, Suit } from '../cards';
import { createTrick } from '../shedding/trick';
import { suggestAction } from './bots';
import { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
import { LANDLORD_DECK, cardStrength, evaluateCombo, rankCountsOf } from './rules';
import {
	STAKES,
	act,
	adoptBalance,
	createTable,
	deal,
	multiplierBreakdown,
	newHand,
	redeal,
	selectStake,
	stakeError,
	type Settlement,
	type TableSession,
} from './table';
import type {
	LandlordAction,
	LandlordBidRecord,
	LandlordBiddingState,
	LandlordCard,
	LandlordComboEntry,
	LandlordHandState,
	LandlordPlay,
	LandlordPlayingState,
	LandlordResultState,
	LandlordSeat,
} from './types';

/** Zero-argument LCG so fixtures stay reproducible (as in game.test.ts). */
function makeRandom(seed = 42): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

const SUIT_OF_GLYPH: Record<string, Suit> = {
	'♦': 'diamonds',
	'♣': 'clubs',
	'♥': 'hearts',
	'♠': 'spades',
};

/** Caller-owned plain card payload matching a canonical deck identity. */
function card(spec: string): LandlordCard {
	return { rank: Number.parseInt(spec, 10) as Rank, suit: SUIT_OF_GLYPH[spec.slice(-1)]! };
}

const hand = (specs: string): LandlordCard[] => specs.split(' ').map(card);
const play = (specs: string) => ({ type: 'play', cards: hand(specs) }) as const;
const PASS = { type: 'pass' } as const;

function applyOk(
	state: LandlordHandState,
	seat: LandlordSeat,
	action: LandlordAction,
): LandlordHandState {
	const result = applyAction(state, seat, action);
	if (!result.ok) throw new Error(`fixture action rejected: ${result.reason}`);
	return result.state;
}

/**
 * Drive bidding so `landlordSeat` wins with `bid`: every earlier seat passes,
 * the landlord bids (verbatim from game.test.ts).
 */
function toPlaying(
	state: LandlordBiddingState,
	landlordSeat: LandlordSeat,
	bid: 1 | 2 | 3,
): LandlordPlayingState {
	let current: LandlordHandState = state;
	for (let offset = 0; offset < 3; offset += 1) {
		if (current.phase !== 'bidding') break;
		const seat = ((state.startingSeat + offset) % 3) as LandlordSeat;
		current = applyOk(
			current,
			seat,
			seat === landlordSeat ? { type: 'bid', value: bid } : { type: 'bid', value: 0 },
		);
	}
	if (current.phase !== 'playing') throw new Error('fixture did not reach the playing phase');
	return current;
}

type ChooseEntry = (entries: readonly LandlordComboEntry[]) => LandlordComboEntry;

/**
 * Sweep chooser (verbatim from game.test.ts): while non-protected cards
 * remain, play the biggest entry that avoids them; once only protected cards
 * remain, spend bombs and the rocket.
 */
function sweepChoose(protectedStrengths: ReadonlySet<number>): ChooseEntry {
	return (entries) => {
		const clean = entries.filter((entry) =>
			entry.cards.every((card) => !protectedStrengths.has(cardStrength(card))),
		);
		const pool =
			clean.length > 0
				? [...clean]
				: entries.filter(
						(entry) => entry.combo.category === 'bomb' || entry.combo.category === 'rocket',
					);
		if (pool.length === 0) throw new Error('sweep stuck: no playable entry');
		pool.sort((a, b) => b.cards.length - a.cards.length);
		return pool[0];
	};
}

interface DrivenResult {
	state: LandlordResultState;
	bombPlays: number;
	plays: number;
}

/**
 * Drive a finished game (verbatim from game.test.ts): `actor` plays (chosen
 * on free leads) and passes otherwise; every other seat always passes.
 */
function driveToResult(
	playing: LandlordPlayingState,
	actor: LandlordSeat,
	choose: ChooseEntry,
): DrivenResult {
	let state: LandlordHandState = playing;
	let bombPlays = 0;
	let plays = 0;
	for (let guard = 0; guard < 400 && state.phase === 'playing'; guard += 1) {
		const seat = (state as LandlordPlayingState).trick.turn as LandlordSeat;
		const view = viewFor(state, seat);
		let action: LandlordAction;
		if (seat === actor && (view.phase === 'playing' ? view.trick.lead : null) === null) {
			const analysis = analyzeTurn(view);
			if (analysis.phase !== 'playing') throw new Error('driver: actor has no analysis');
			action = { type: 'play', cards: choose(analysis.legal).cards };
		} else {
			action = { type: 'pass' };
		}
		const checked = checkAction(view, action);
		if (!checked.ok) throw new Error(`driver action rejected: ${checked.reason}`);
		if (action.type === 'play') {
			plays += 1;
			const played = evaluateCombo(action.cards);
			if (played && (played.combo.category === 'bomb' || played.combo.category === 'rocket')) {
				bombPlays += 1;
			}
		}
		state = applyOk(state, seat, action);
	}
	if (state.phase !== 'result') throw new Error('driver did not reach the result');
	return { state, bombPlays, plays };
}

/** Deterministic scenario search (verbatim from game.test.ts). */
function scenarioSearch<T>(
	label: string,
	run: (seed: number) => T | null,
	maxSeeds = 6000,
): { seed: number; value: T } {
	for (let seed = 1; seed <= maxSeeds; seed += 1) {
		const value = run(seed);
		if (value !== null) return { seed, value };
	}
	throw new Error(`scenario seed not found: ${label}`);
}

/**
 * Deterministic landlord spring fixture (verbatim from game.test.ts): a seat
 * holding exactly one quad plus both jokers bids 3 and sweeps while both
 * farmers pass, so a bomb and the rocket double (bid 3 -> 12) before the
 * spring double (24).
 */
function springFixture(): { landlordSeat: LandlordSeat; driven: DrivenResult } {
	return scenarioSearch('landlord spring with bomb and rocket', (seedValue) => {
		const dealt = createLandlordHand(makeRandom(seedValue));
		const seat = ([0, 1, 2] as const).find((candidate) => {
			const counts = rankCountsOf(dealt.hands[candidate]);
			return (
				counts.filter((count) => count === 4).length === 1 && counts[13] === 1 && counts[14] === 1
			);
		});
		if (seat === undefined) return null;
		const playing = toPlaying(dealt, seat, 3);
		const quadStrength = rankCountsOf(playing.hands[seat]).indexOf(4) + 3;
		const driven = driveToResult(playing, seat, sweepChoose(new Set([quadStrength, 16, 17])));
		if (driven.state.result.bombCount !== 2) return null;
		if (driven.state.result.springKind !== 'spring') return null;
		return { landlordSeat: seat, driven };
	}).value;
}

/**
 * Deterministic capped-spring fixture (the game.test.ts scenario "spring
 * double is capped at 32 even after bomb/rocket doublings"): a seat with at
 * least two quads plus both jokers bids 3 and sweeps, so three doublings and
 * the spring would multiply past the ×32 cap.
 */
function cappedSpringFixture(): DrivenResult {
	return scenarioSearch(
		'capped spring with three doublings',
		(seedValue) => {
			const dealt = createLandlordHand(makeRandom(seedValue));
			const seat = ([0, 1, 2] as const).find((candidate) => {
				const counts = rankCountsOf(dealt.hands[candidate]);
				return (
					counts.filter((count) => count === 4).length >= 2 && counts[13] === 1 && counts[14] === 1
				);
			});
			if (seat === undefined) return null;
			const playing = toPlaying(dealt, seat, 3);
			const quads = rankCountsOf(playing.hands[seat]).filter((count) => count === 4).length;
			const protectedStrengths = new Set<number>([16, 17]);
			rankCountsOf(playing.hands[seat]).forEach((count, index) => {
				if (count === 4) protectedStrengths.add(index + 3);
			});
			const driven = driveToResult(playing, seat, sweepChoose(protectedStrengths));
			// Every protected quad plus the rocket doubles; nothing else can.
			if (driven.state.result.bombCount !== quads + 1) return null;
			if (driven.state.result.springKind !== 'spring') return null;
			if (driven.state.trick.lead?.play.combo.category !== 'rocket') return null;
			return driven;
		},
		20000,
	).value;
}

/** Scripted playing-phase session: disjoint hands, fresh landlord-led trick. */
function stubPlaying(
	handSpecs: readonly [string, string, string],
	landlordSeat: LandlordSeat,
	winningBid: number,
	balance = 640,
	stake = 5,
): TableSession {
	const hands = handSpecs.map(hand) as unknown as LandlordPlayingState['hands'];
	const bidHistory: LandlordBidRecord[] = ([0, 1, 2] as const).map((offset) => ({
		seat: ((landlordSeat + offset) % 3) as LandlordSeat,
		value: (offset === 0 ? winningBid : 0) as 0 | 1 | 2 | 3,
	}));
	const playing: LandlordPlayingState = {
		phase: 'playing',
		dealNumber: 1,
		startingSeat: landlordSeat,
		landlordSeat,
		winningBid,
		bidHistory,
		hands,
		revealedKitty: LANDLORD_DECK.slice(0, 3),
		trick: createTrick<LandlordPlay>(3, landlordSeat),
		bombCount: 0,
		landlordPlays: 0,
		farmerPlays: 0,
		multiplier: winningBid,
	};
	return { phase: 'playing', balance, stake, hand: playing };
}

type Move = readonly [LandlordSeat, LandlordAction];

/**
 * Apply scripted moves through the table API; every move but the last must
 * carry `settlement: null`, and the final one may settle exactly once.
 */
function drive(
	session: TableSession,
	moves: readonly Move[],
): { session: TableSession; settlement: Settlement | null } {
	let current = session;
	let settlement: Settlement | null = null;
	moves.forEach(([seat, action], index) => {
		const result = act(current, seat, action);
		if (!result.ok) throw new Error(`scripted move ${index} rejected: ${result.reason}`);
		if (index < moves.length - 1 && result.settlement !== null) {
			throw new Error('scripted move settled before the hand ended');
		}
		settlement = result.settlement;
		current = result.session;
	});
	return { session: current, settlement };
}

/** One finishing script over disjoint hands: the seat 0 Landlord sweeps at bid 2. */
const SWEEP_SCRIPT: {
	readonly specs: readonly [string, string, string];
	readonly moves: readonly Move[];
} = {
	specs: ['4♦ 6♦', '5♣ 8♣', '3♥'],
	moves: [
		[0, play('4♦')],
		[1, play('5♣')],
		[2, PASS],
		[0, play('6♦')],
	],
};

/** Run the sweep script through a stubbed playing session at stake 5. */
function sweepFinish(balance = 640): { session: TableSession; settlement: Settlement | null } {
	return drive(stubPlaying(SWEEP_SCRIPT.specs, 0, 2, balance, 5), SWEEP_SCRIPT.moves);
}

/** Spec seat roster: your Hint, then the Shark and the Maniac. */
const ROSTER = ['hint', 'tight-aggressive', 'loose-aggressive'] as const;

/** 54 plays with at most 2 passes between them fit far inside 200 actions. */
const MAX_ACTIONS = 200;

interface FinishedRun {
	readonly session: TableSession;
	readonly settlements: readonly Settlement[];
}

/**
 * Drive one seeded dealt hand to completion through the public table API:
 * the starting seat takes the hand at bid 3, then the spec rivals suggest for
 * every seat. Collects the settlements of every accepted action so the
 * single-finish invariant is checked by the caller.
 */
function playToFinish(seed: number, stake: number, balance: number): FinishedRun {
	const started = deal(selectStake(createTable(balance), stake), makeRandom(seed));
	if (!started.ok || started.session.phase !== 'playing') {
		throw new Error(`seeded deal failed: ${started.ok ? 'wrong phase' : started.reason}`);
	}
	let session = started.session;
	const opener = session.hand;
	if (opener.phase !== 'bidding') throw new Error('expected bidding after the deal');
	const bid = act(session, opener.turn, { type: 'bid', value: 3 });
	if (!bid.ok) throw new Error(`opening bid rejected: ${bid.reason}`);
	session = bid.session;
	const settlements: Settlement[] = [];
	for (let limit = 0; limit < MAX_ACTIONS; limit += 1) {
		if (session.phase !== 'playing') throw new Error('hand left play without a settlement');
		const state = session.hand;
		if (state.phase !== 'playing') throw new Error('expected trick play');
		const seat = state.trick.turn as LandlordSeat;
		const action = suggestAction(viewFor(state, seat), ROSTER[seat]);
		if (action === null) throw new Error('engine suggested nothing on an active turn');
		const result = act(session, seat, action);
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
	throw new Error('hand did not finish within 200 actions');
}

/** Dealt, stake-locked playing session with the opening bid already taken. */
function awardedSession(seed: number, stake = 5, balance = 640): TableSession {
	const started = deal(selectStake(createTable(balance), stake), makeRandom(seed));
	if (!started.ok || started.session.phase !== 'playing') {
		throw new Error(`seeded deal failed: ${started.ok ? 'wrong phase' : started.reason}`);
	}
	const opener = started.session.hand;
	if (opener.phase !== 'bidding') throw new Error('expected bidding after the deal');
	const bid = act(started.session, opener.turn, { type: 'bid', value: 3 });
	if (!bid.ok || bid.session.phase !== 'playing') throw new Error('bid 3 should award at once');
	return bid.session;
}

/** All-passed session after three consecutive bid-0 actions from the deal. */
function allPassedSession(seed: number, stake = 1, balance = 64): TableSession {
	const started = deal(selectStake(createTable(balance), stake), makeRandom(seed));
	if (!started.ok || started.session.phase !== 'playing') {
		throw new Error(`seeded deal failed: ${started.ok ? 'wrong phase' : started.reason}`);
	}
	let session = started.session;
	for (let step = 0; step < 3; step += 1) {
		const state = session.hand;
		if (state.phase !== 'bidding') throw new Error('expected bidding during the auction');
		const result = act(session, state.turn, { type: 'bid', value: 0 });
		if (!result.ok) throw new Error(`pass rejected: ${result.reason}`);
		expect(result.settlement).toBeNull();
		session = result.session;
	}
	if (session.hand.phase !== 'all-passed') throw new Error('expected all-passed after 3 passes');
	return session;
}

describe('STAKES', () => {
	test('pins the stake board', () => {
		expect([...STAKES]).toEqual([1, 5, 10]);
	});
});

describe('stakeError', () => {
	test('each stake is affordable exactly at 64×stake and one chip below is insufficient', () => {
		const prices = [64, 320, 640] as const;
		[...STAKES].forEach((stake, index) => {
			const price = prices[index]!;
			expect(stakeError(stake, price)).toBeNull();
			expect(stakeError(stake, price - 1)).toBe('insufficient-balance');
		});
	});

	test('stakes outside the board are invalid', () => {
		for (const stake of [0, 2, 3, 4, 50, -5, 2.5, Number.NaN]) {
			expect(stakeError(stake, 640)).toBe('invalid-stake');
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
		const session = createTable(320);
		expect(session.phase).toBe('selecting');
		expect(session.balance).toBe(320);
		expect(typeof session.balance).toBe('number');
		expect(session.stake).toBeNull();
	});
});

describe('selectStake', () => {
	test('stores an affordable stake and allows re-selection before dealing', () => {
		let session = createTable(500);
		session = selectStake(session, 1);
		expect(session.stake).toBe(1);
		session = selectStake(session, 5);
		expect(session.stake).toBe(5);
	});

	test('returns the session unchanged for invalid or unaffordable stakes', () => {
		const session = createTable(500);
		expect(selectStake(session, 2)).toBe(session);
		// 500 chips cover 64 × 5 but not 64 × 10.
		expect(selectStake(session, 10)).toBe(session);
		expect(selectStake(session, Number.NaN)).toBe(session);
	});

	test('does nothing outside the selection phase', () => {
		const playing = stubPlaying(SWEEP_SCRIPT.specs, 0, 2);
		expect(selectStake(playing, 10)).toBe(playing);
		const finished = sweepFinish().session;
		expect(finished.phase).toBe('finished');
		expect(selectStake(finished, 10)).toBe(finished);
	});
});

describe('deal', () => {
	test('deals a fresh bidding hand, locks the stake and leaves chips unchanged', () => {
		const selecting = selectStake(createTable(640), 5);
		const result = deal(selecting, makeRandom(1));
		if (!result.ok || result.session.phase !== 'playing') {
			throw new Error(`deal should succeed: ${result.ok ? 'wrong phase' : result.reason}`);
		}
		const session = result.session;
		expect(session.phase).toBe('playing');
		expect(session.balance).toBe(640);
		expect(session.stake).toBe(5);
		expect(session.hand.phase).toBe('bidding');
		expect(session.hand.dealNumber).toBe(1);
		// An active hand carries no settlement: abandonment debits nothing.
		expect('netDelta' in session).toBe(false);
		// The stake locks at Deal: later selection cannot change it.
		expect(selectStake(session, 10)).toBe(session);
	});

	test('requires a chosen stake', () => {
		const session = createTable(640);
		expect(deal(session, makeRandom(1))).toEqual({ ok: false, reason: 'stake-required' });
		expect(session.phase).toBe('selecting');
	});

	test('revalidates affordability at the final Deal check', () => {
		const result = deal({ phase: 'selecting', balance: 63, stake: 1 }, makeRandom(1));
		expect(result).toEqual({ ok: false, reason: 'insufficient-balance' });
	});
});

describe('act while bidding', () => {
	test('rejects out-of-turn bids and leaves the hand untouched', () => {
		const started = deal(selectStake(createTable(640), 1), makeRandom(11));
		if (!started.ok || started.session.phase !== 'playing') throw new Error('deal should succeed');
		const session = started.session;
		const state = session.hand;
		if (state.phase !== 'bidding') throw new Error('expected bidding after the deal');
		const nextSeat = ((state.turn + 1) % 3) as LandlordSeat;
		expect(act(session, nextSeat, { type: 'bid', value: 1 })).toEqual({
			ok: false,
			reason: 'not-your-turn',
		});
		expect(session.hand).toBe(state);
		expect(session.phase).toBe('playing');
	});

	test('rejects bids at or below the high bid, but passing stays legal', () => {
		const started = deal(selectStake(createTable(640), 1), makeRandom(12));
		if (!started.ok || started.session.phase !== 'playing') throw new Error('deal should succeed');
		let session = started.session;
		const opener = session.hand;
		if (opener.phase !== 'bidding') throw new Error('expected bidding after the deal');
		const bid = act(session, opener.turn, { type: 'bid', value: 2 });
		if (!bid.ok || bid.session.phase !== 'playing') throw new Error('bid 2 should be accepted');
		session = bid.session;
		const state = session.hand;
		if (state.phase !== 'bidding') throw new Error('bid 2 should not end the auction');
		expect(state.highBid).toBe(2);
		const turn = state.turn;
		expect(act(session, turn, { type: 'bid', value: 2 })).toEqual({
			ok: false,
			reason: 'invalid-bid',
		});
		expect(act(session, turn, { type: 'bid', value: 1 })).toEqual({
			ok: false,
			reason: 'invalid-bid',
		});
		expect(session.hand).toBe(state);
		const pass = act(session, turn, { type: 'bid', value: 0 });
		expect(pass.ok).toBe(true);
	});

	test('bid 3 ends bidding immediately and awards the kitty', () => {
		const started = deal(selectStake(createTable(640), 5), makeRandom(13));
		if (!started.ok || started.session.phase !== 'playing') throw new Error('deal should succeed');
		const session = started.session;
		const opener = session.hand;
		if (opener.phase !== 'bidding') throw new Error('expected bidding after the deal');
		const result = act(session, opener.turn, { type: 'bid', value: 3 });
		if (!result.ok || result.session.phase !== 'playing') throw new Error('bid 3 should award');
		const awarded = result.session.hand;
		if (awarded.phase !== 'playing') throw new Error('expected trick play after the award');
		expect(awarded.landlordSeat).toBe(opener.turn);
		expect(awarded.winningBid).toBe(3);
		expect(awarded.revealedKitty).toHaveLength(3);
		expect(awarded.hands[awarded.landlordSeat]).toHaveLength(20);
		// The award itself never settles.
		expect(result.settlement).toBeNull();
	});
});

describe('act into all-passed and redeal', () => {
	test('three passes end the deal with settlement null', () => {
		const session = allPassedSession(4);
		expect(session.hand.phase).toBe('all-passed');
		expect(session.balance).toBe(64);
		expect(session.stake).toBe(1);
	});

	test('redeal deals the next deal number at the same stake and balance', () => {
		const passed = allPassedSession(4);
		const before = passed.hand;
		if (before.phase !== 'all-passed') throw new Error('fixture must be all-passed');
		const result = redeal(passed, makeRandom(9));
		if (!result.ok) throw new Error(`redeal should succeed: ${result.reason}`);
		const session = result.session;
		expect(session.phase).toBe('playing');
		expect(session.balance).toBe(passed.balance);
		expect(session.stake).toBe(passed.stake);
		expect(session.hand.phase).toBe('bidding');
		expect(session.hand.dealNumber).toBe(before.dealNumber + 1);
		// The abandoned deal stays untouched.
		expect(passed.hand).toBe(before);
	});

	test('redeal is refused outside all-passed', () => {
		expect(redeal(createTable(640), makeRandom(1))).toEqual({
			ok: false,
			reason: 'no-all-passed-hand',
		});
		const bidding = deal(selectStake(createTable(640), 5), makeRandom(14));
		if (!bidding.ok || bidding.session.phase !== 'playing') throw new Error('deal should succeed');
		expect(redeal(bidding.session, makeRandom(1))).toEqual({
			ok: false,
			reason: 'no-all-passed-hand',
		});
		expect(redeal(awardedSession(15), makeRandom(1))).toEqual({
			ok: false,
			reason: 'no-all-passed-hand',
		});
		const finished = sweepFinish().session;
		expect(finished.phase).toBe('finished');
		expect(redeal(finished, makeRandom(1))).toEqual({ ok: false, reason: 'no-all-passed-hand' });
	});
});

describe('act during trick play', () => {
	test('rejects out-of-turn actions and leaves the hand untouched', () => {
		const session = awardedSession(16);
		const state = session.hand;
		if (state.phase !== 'playing') throw new Error('expected trick play');
		const nextSeat = ((state.trick.turn + 1) % 3) as LandlordSeat;
		expect(act(session, nextSeat, PASS)).toEqual({ ok: false, reason: 'not-your-turn' });
		expect(session.hand).toBe(state);
	});

	test('drives a real seeded hand to exactly one settlement at the dealt stake', () => {
		const { session, settlements } = playToFinish(1, 5, 640);
		if (session.phase !== 'finished') throw new Error('hand should finish with a settlement');
		expect(settlements.length).toBe(1);
		const settlement = settlements[0]!;
		const state = session.hand;
		if (state.phase !== 'result') throw new Error('finished hand must carry a result');
		const result = state.result;
		expect(result.deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
		expect(settlement.netDelta).toBe(result.deltas[0]! * 5);
		expect(settlement.balance).toBe(640 + settlement.netDelta);
		expect(session.netDelta).toBe(settlement.netDelta);
		expect(session.balance).toBe(settlement.balance);
		expect(session.stake).toBe(5);
	});

	interface Row {
		readonly label: string;
		readonly specs: readonly [string, string, string];
		readonly landlordSeat: LandlordSeat;
		readonly moves: readonly Move[];
		readonly winningSide: 'landlord' | 'farmers';
		readonly deltas: readonly number[];
		readonly netDelta: number;
	}

	// The design's settlement rows at base 5 with m = winningBid 2: the
	// Landlord settles ±10m chips and each Farmer ±5m.
	const ROWS: readonly Row[] = [
		{
			label: 'Landlord win',
			specs: SWEEP_SCRIPT.specs,
			landlordSeat: 0,
			moves: SWEEP_SCRIPT.moves,
			winningSide: 'landlord',
			deltas: [4, -2, -2],
			netDelta: 20,
		},
		{
			label: 'Landlord loss',
			specs: ['4♦ 6♦ 8♦', '7♣', '3♥'],
			landlordSeat: 0,
			moves: [
				[0, play('4♦')],
				[1, PASS],
				[2, PASS],
				[0, play('6♦')],
				[1, play('7♣')],
			],
			winningSide: 'farmers',
			deltas: [-4, 2, 2],
			netDelta: -20,
		},
		{
			label: 'Farmer win',
			specs: ['7♦', '4♥ 6♥ 8♥', '3♠ 9♠'],
			landlordSeat: 1,
			moves: [
				[1, play('4♥')],
				[2, PASS],
				[0, PASS],
				[1, play('6♥')],
				[2, PASS],
				[0, play('7♦')],
			],
			winningSide: 'farmers',
			deltas: [2, -4, 2],
			netDelta: 10,
		},
		{
			label: 'Farmer loss',
			specs: ['5♦ 8♦', '4♥ 9♥', '3♠'],
			landlordSeat: 1,
			moves: [
				[1, play('4♥')],
				[2, PASS],
				[0, play('5♦')],
				[1, play('9♥')],
			],
			winningSide: 'landlord',
			deltas: [-2, 4, -2],
			netDelta: -10,
		},
	];

	ROWS.forEach((row) => {
		test(`${row.label}: deltas ${row.deltas.join(' ')} settle at ${row.netDelta} chips`, () => {
			const started = stubPlaying(row.specs, row.landlordSeat, 2);
			const { session, settlement } = drive(started, row.moves);
			if (session.phase !== 'finished') throw new Error('scripted row did not finish');
			const state = session.hand;
			if (state.phase !== 'result') throw new Error('finished session lost its result');
			expect(state.result.winningSide).toBe(row.winningSide);
			expect(state.result.springKind).toBe('none');
			expect([...state.result.deltas]).toEqual(row.deltas);
			expect(settlement).toEqual({ netDelta: row.netDelta, balance: 640 + row.netDelta });
			expect(session.netDelta).toBe(row.netDelta);
			expect(session.balance).toBe(640 + row.netDelta);
			expect(session.stake).toBe(5);
		});
	});
});

describe('post-finish', () => {
	test('further actions are rejected and cannot settle the session again', () => {
		const finished = sweepFinish();
		if (finished.session.phase !== 'finished') throw new Error('stub hand frozen');
		const session = finished.session;
		expect(finished.settlement).toEqual({ netDelta: 20, balance: 660 });
		expect(act(session, 0, PASS)).toEqual({ ok: false, reason: 'no-active-hand' });
		expect(act(session, 2, play('3♣'))).toEqual({ ok: false, reason: 'no-active-hand' });
		expect(session.phase).toBe('finished');
		expect(session.netDelta).toBe(20);
		expect(session.balance).toBe(660);
	});
});

describe('newHand', () => {
	test('returns to stake selection carrying the post-hand balance', () => {
		const finished = sweepFinish().session;
		if (finished.phase !== 'finished') throw new Error('stub hand frozen');
		const selecting = newHand(finished);
		expect(selecting.phase).toBe('selecting');
		expect(selecting.balance).toBe(660);
		expect(selecting.stake).toBeNull();
		// The carried balance funds the next hand without any wallet call.
		const result = deal(selectStake(selecting, 1), makeRandom(1));
		if (!result.ok) throw new Error(`re-deal should succeed: ${result.reason}`);
		expect(result.session.balance).toBe(660);
	});

	test('abandoning a mid-hand deal keeps the balance and settles nothing', () => {
		const expected = { phase: 'selecting', balance: 640, stake: null };
		const bidding = deal(selectStake(createTable(640), 5), makeRandom(21));
		if (!bidding.ok || bidding.session.phase !== 'playing') throw new Error('deal should succeed');
		expect(newHand(bidding.session)).toEqual(expected);
		expect(newHand(awardedSession(22))).toEqual(expected);
		expect(newHand(allPassedSession(23, 5, 640))).toEqual(expected);
	});

	test('leaves stake selection alone', () => {
		const selecting = selectStake(createTable(640), 5);
		expect(newHand(selecting)).toBe(selecting);
	});
});

describe('adoptBalance', () => {
	test('replaces the balance and keeps a stake the new balance still covers', () => {
		const selecting = selectStake(createTable(640), 10);
		const adopted = adoptBalance(selecting, 700);
		expect(adopted.phase).toBe('selecting');
		expect(adopted.balance).toBe(700);
		expect(adopted.stake).toBe(10);
	});

	test('drops a stake the adopted balance can no longer cover', () => {
		const selecting = selectStake(createTable(640), 10);
		const adopted = adoptBalance(selecting, 639);
		expect(adopted.phase).toBe('selecting');
		expect(adopted.balance).toBe(639);
		expect(adopted.stake).toBeNull();
		expect(selectStake(adopted, 5).stake).toBe(5);
	});

	test('an adopted active hand stays active with its stake locked', () => {
		const playing = stubPlaying(['4♦ 6♦', '5♣', '3♥'], 0, 2, 640, 10);
		if (playing.phase !== 'playing') throw new Error('stub session must be active');
		const handBefore = playing.hand;
		const adopted = adoptBalance(playing, 500);
		if (adopted.phase !== 'playing') throw new Error('adoption must keep the hand active');
		expect(adopted.balance).toBe(500);
		expect(adopted.stake).toBe(10);
		expect(adopted.hand).toBe(handBefore);
	});

	test('an adopted finished hand keeps its result, netDelta and final hand', () => {
		const finished = sweepFinish().session;
		if (finished.phase !== 'finished') throw new Error('stub hand frozen');
		const adopted = adoptBalance(finished, 5000);
		if (adopted.phase !== 'finished') throw new Error('adoption must keep the hand finished');
		expect(adopted.balance).toBe(5000);
		expect(adopted.stake).toBe(5);
		expect(adopted.hand).toBe(finished.hand);
		expect(adopted.netDelta).toBe(20);
	});
});

describe('multiplierBreakdown', () => {
	test('is null before any positive bid, and shows the high bid alone while bidding', () => {
		const dealt = createLandlordHand(makeRandom(3));
		expect(multiplierBreakdown(viewFor(dealt, 0))).toBeNull();
		const started = deal(selectStake(createTable(640), 5), makeRandom(3));
		if (!started.ok || started.session.phase !== 'playing') throw new Error('deal should succeed');
		const opener = started.session.hand;
		if (opener.phase !== 'bidding') throw new Error('expected bidding after the deal');
		const bid = act(started.session, opener.turn, { type: 'bid', value: 2 });
		if (!bid.ok || bid.session.phase !== 'playing') throw new Error('bid 2 should be accepted');
		const state = bid.session.hand;
		if (state.phase !== 'bidding') throw new Error('bid 2 should not end the auction');
		expect(multiplierBreakdown(viewFor(state, 0))).toEqual({
			total: 2,
			bid: 2,
			bombFactor: 1,
			landlordFactor: 1,
			springFactor: 1,
			capped: false,
		});
	});

	test('is null after an all-pass', () => {
		const passed = allPassedSession(4);
		expect(multiplierBreakdown(viewFor(passed.hand, 0))).toBeNull();
	});

	test('×6 with the Landlord chip after you bid 3', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(1)), 0, 3);
		expect(playing.landlordSeat).toBe(0);
		expect(multiplierBreakdown(viewFor(playing, 0))).toEqual({
			total: 6,
			bid: 3,
			bombFactor: 1,
			landlordFactor: 2,
			springFactor: 1,
			capped: false,
		});
	});

	test('×3 with no Landlord chip as a Farmer', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(2)), 1, 3);
		expect(playing.landlordSeat).toBe(1);
		expect(multiplierBreakdown(viewFor(playing, 0))).toEqual({
			total: 3,
			bid: 3,
			bombFactor: 1,
			landlordFactor: 1,
			springFactor: 1,
			capped: false,
		});
	});

	test('×12 after one bomb as Landlord (the mockup chips)', () => {
		const playing = scenarioSearch('landlord quad at bid 3', (seedValue) => {
			const candidate = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 3);
			return rankCountsOf(candidate.hands[0]).some((count) => count === 4) ? candidate : null;
		}).value;
		const analysis = analyzeTurn(viewFor(playing, 0));
		if (analysis.phase !== 'playing') throw new Error('landlord has no play analysis');
		const bomb = analysis.legal.find((entry) => entry.combo.category === 'bomb');
		if (!bomb) throw new Error('fixture lost its quad');
		const acted = applyAction(playing, 0, { type: 'play', cards: bomb.cards });
		if (!acted.ok) throw new Error(`bomb play rejected: ${acted.reason}`);
		if (acted.state.phase !== 'playing') throw new Error('a first bomb cannot end the hand');
		expect(acted.state.multiplier).toBe(6);
		expect(multiplierBreakdown(viewFor(acted.state, 0))).toEqual({
			total: 12,
			bid: 3,
			bombFactor: 2,
			landlordFactor: 2,
			springFactor: 1,
			capped: false,
		});
	});

	test('the result adds the spring factor for either role', () => {
		const { landlordSeat, driven } = springFixture();
		const seat = ((landlordSeat + 1) % 3) as LandlordSeat;
		expect(multiplierBreakdown(viewFor(driven.state, seat))).toEqual({
			total: 24,
			bid: 3,
			bombFactor: 4,
			landlordFactor: 1,
			springFactor: 2,
			capped: false,
		});
		expect(multiplierBreakdown(viewFor(driven.state, landlordSeat))).toEqual({
			total: 48,
			bid: 3,
			bombFactor: 4,
			landlordFactor: 2,
			springFactor: 2,
			capped: false,
		});
	});

	test('the capped spring reads ×96 chips against a ×64 total with capped true', () => {
		const driven = cappedSpringFixture();
		const seat = driven.state.landlordSeat;
		const breakdown = multiplierBreakdown(viewFor(driven.state, seat));
		expect(breakdown).toEqual({
			total: 64,
			bid: 3,
			bombFactor: 8,
			landlordFactor: 2,
			springFactor: 2,
			capped: true,
		});
		// The chips multiply out past the engine's capped ×32 hand multiplier.
		if (!breakdown) throw new Error('capped spring must break down');
		expect(
			breakdown.bid * breakdown.bombFactor * breakdown.springFactor * breakdown.landlordFactor,
		).toBe(96);
	});
});
