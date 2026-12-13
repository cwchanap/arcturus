import { describe, expect, test } from 'bun:test';
import type { Rank, Suit } from '../cards';
import { LANDLORD_DECK, beats, cardId, cardStrength, evaluateCombo, rankCountsOf } from './rules';
import { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
import * as publicApi from './index';
import type {
	LandlordAction,
	LandlordAllPassedView,
	LandlordBidRecord,
	LandlordBiddingState,
	LandlordBiddingView,
	LandlordCard,
	LandlordComboEntry,
	LandlordHandState,
	LandlordJoker,
	LandlordPlayingState,
	LandlordPlayingView,
	LandlordResultState,
	LandlordResultView,
	LandlordSeat,
	LandlordTurnView,
} from './types';

const SEATS: readonly LandlordSeat[] = [0, 1, 2];

/** Caller-owned plain card payload (deliberately not a canonical instance). */
const c = (rank: Rank, suit: Suit): LandlordCard => ({ rank, suit });
const j = (joker: LandlordJoker): LandlordCard => ({ joker });

/** Zero-argument LCG so fixtures stay reproducible. */
function makeRandom(seed = 42): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

/** Untyped garbage payload for rejection-path tests. */
const raw = (value: unknown): LandlordAction => value as LandlordAction;

const idOf = (card: unknown) => cardId(card) as string;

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
 * the landlord bids. Works for every landlord/starting-seat combination.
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
 * Sweep chooser: while non-protected cards remain, play the biggest entry
 * that avoids them; once only protected cards remain, spend bombs and the
 * rocket. `protectedStrengths` holds strengths (3..17) kept intact until the
 * endgame.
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
 * Drive a finished game: `actor` plays (chosen on free leads) and passes
 * otherwise; every other seat always passes. Asserts checkAction and
 * applyAction agreement for every action along the way.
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
		const view = viewFor(state, seat) as LandlordPlayingView;
		let action: LandlordAction;
		if (seat === actor && view.trick.lead === null) {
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

/** Deterministic scenario search: first seed whose scripted attempt succeeds. */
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

const comboKey = (entry: LandlordComboEntry) => entry.key;

/** Expected deltas computed independently of scoreRound. */
const expectedDeltas = (landlordSeat: LandlordSeat, multiplier: number, landlordWins: boolean) =>
	SEATS.map((seat) => {
		if (seat === landlordSeat) return landlordWins ? 2 * multiplier : -2 * multiplier;
		return landlordWins ? -multiplier : multiplier;
	});

/**
 * Deterministic landlord spring fixture: a seat holding exactly one quad plus
 * both jokers bids 3 and sweeps while both farmers pass, so a bomb and the
 * rocket double (bid 3 -> 12) before the spring double (24).
 */
function springFixture(): { landlordSeat: LandlordSeat; driven: DrivenResult } {
	return scenarioSearch('landlord spring with bomb and rocket', (seedValue) => {
		const dealt = createLandlordHand(makeRandom(seedValue));
		const seat = SEATS.find((candidate) => {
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

function landlordLeadEntry(
	playing: LandlordPlayingState,
	pick: 'lowest' | 'highest',
): LandlordComboEntry {
	const analysis = analyzeTurn(viewFor(playing, playing.landlordSeat));
	if (analysis.phase !== 'playing') throw new Error('landlord has no analysis');
	const singles = analysis.legal.filter((entry) => entry.combo.category === 'single');
	if (singles.length === 0) throw new Error('no single available');
	singles.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
	return pick === 'lowest' ? singles[0] : singles[singles.length - 1];
}

describe('createLandlordHand', () => {
	test('requires a function RNG and a positive integer deal number', () => {
		expect(() => createLandlordHand(undefined as unknown as () => number)).toThrow(TypeError);
		expect(() => createLandlordHand('nope' as unknown as () => number)).toThrow(TypeError);
		expect(() => createLandlordHand(makeRandom(), 0)).toThrow(RangeError);
		expect(() => createLandlordHand(makeRandom(), -3)).toThrow(RangeError);
		expect(() => createLandlordHand(makeRandom(), 1.5)).toThrow(RangeError);
		expect(() => createLandlordHand(makeRandom(), Number.NaN)).toThrow(RangeError);
		// 2**53 is an integer but cannot increment, so redeals would reuse it.
		expect(() => createLandlordHand(makeRandom(), 2 ** 53)).toThrow(RangeError);
		expect(createLandlordHand(makeRandom()).dealNumber).toBe(1);
		expect(createLandlordHand(makeRandom(), 5).dealNumber).toBe(5);
	});

	test('deals 17+17+17+3 distinct cards covering the 54-card deck', () => {
		const state = createLandlordHand(makeRandom(7));
		expect(state.hands[0]).toHaveLength(17);
		expect(state.hands[1]).toHaveLength(17);
		expect(state.hands[2]).toHaveLength(17);
		expect(state.kitty).toHaveLength(3);
		const dealt = [...state.hands[0], ...state.hands[1], ...state.hands[2], ...state.kitty];
		const ids = dealt.map(idOf);
		expect(new Set(ids).size).toBe(54);
		expect(new Set(ids)).toEqual(new Set(LANDLORD_DECK.map(idOf)));
	});

	test('hands and kitty are canonically sorted frozen canonical instances', () => {
		const state = createLandlordHand(makeRandom(7));
		const deckIndex = new Map(LANDLORD_DECK.map((card, index) => [idOf(card), index]));
		for (const container of [...state.hands, state.kitty]) {
			const ids = container.map(idOf);
			const sorted = [...ids].sort((a, b) => deckIndex.get(a)! - deckIndex.get(b)!);
			expect(ids).toEqual(sorted);
			for (const card of container) {
				expect(Object.isFrozen(card)).toBe(true);
				expect(LANDLORD_DECK.includes(card)).toBe(true);
			}
		}
		expect(Object.isFrozen(state.hands[0])).toBe(true);
		expect(Object.isFrozen(state.kitty)).toBe(true);
	});

	test('is deterministic per seed and deal number, with stream-chosen starting seat', () => {
		const a = createLandlordHand(makeRandom(21));
		const b = createLandlordHand(makeRandom(21));
		expect(JSON.stringify(a)).toBe(JSON.stringify(b));
		expect(JSON.stringify(a)).not.toBe(JSON.stringify(createLandlordHand(makeRandom(22))));

		const draws: number[] = [];
		const inner = makeRandom(9);
		const random = () => {
			const value = inner();
			draws.push(value);
			return value;
		};
		const state = createLandlordHand(random);
		// 53 shuffle draws + 1 starting-seat draw, consumed in that order.
		expect(draws).toHaveLength(54);
		expect(state.startingSeat).toBe(Math.min(2, Math.floor(draws[53] * 3)) as LandlordSeat);
		expect(SEATS).toContain(state.startingSeat);
		expect(state.turn).toBe(state.startingSeat);
		expect(state.highBid).toBe(0);
		expect(state.highBidder).toBeNull();
		expect(state.phase).toBe('bidding');
	});

	test('rejects out-of-range RNG draws in both the shuffle and the seat draw', () => {
		expect(() => createLandlordHand(() => 1)).toThrow(RangeError);
		expect(() => createLandlordHand(() => -0.5)).toThrow(RangeError);
		expect(() => createLandlordHand(() => Number.NaN)).toThrow(RangeError);
		let calls = 0;
		expect(() => createLandlordHand(() => (calls++ < 53 ? 0 : 1))).toThrow(RangeError);
	});

	test('authoritative containers are frozen; view mutations never leak', () => {
		const state = createLandlordHand(makeRandom(3));
		expect(() => (state.hands[0] as LandlordCard[]).push(state.hands[1][0])).toThrow();
		expect(() =>
			(state.bidHistory as unknown as LandlordAction[]).push({ type: 'pass' }),
		).toThrow();

		const view = viewFor(state, 0) as LandlordBiddingView;
		(view.hand as LandlordCard[]).push(j('red'));
		(view.remaining as number[])[0] = 99;
		(view.bidHistory as LandlordBidRecord[]).push({ seat: 0, value: 3 });
		const fresh = viewFor(state, 0) as LandlordBiddingView;
		expect(fresh.hand).toHaveLength(17);
		expect(fresh.remaining[0]).toBe(17);
		expect(fresh.bidHistory).toHaveLength(0);
		expect(state.bidHistory).toHaveLength(0);
	});
});

describe('bidding', () => {
	test('bidding views expose own cards and public counts, never kitty or roles', () => {
		const state = createLandlordHand(makeRandom(5));
		for (const seat of SEATS) {
			const view = viewFor(state, seat);
			const keys = Object.keys(view);
			expect(keys).not.toContain('kitty');
			expect(keys).not.toContain('landlordSeat');
			expect(keys).not.toContain('revealedKitty');
			expect(keys).not.toContain('trick');
			expect(view.hand).toEqual(state.hands[seat]);
			expect(view.remaining).toEqual([17, 17, 17]);
			expect(view.turn).toBe(state.startingSeat);
		}
	});

	test('analysis lists ascending legal bids including 0, and hides them off-turn', () => {
		const initial = createLandlordHand(makeRandom(5));
		const starter = viewFor(initial, initial.startingSeat);
		expect(analyzeTurn(starter)).toEqual({ phase: 'bidding', bids: [0, 1, 2, 3] });
		const other = SEATS.find((seat) => seat !== initial.startingSeat)!;
		expect(analyzeTurn(viewFor(initial, other))).toEqual({ phase: 'inactive' });

		const after = applyOk(initial, initial.startingSeat, { type: 'bid', value: 2 });
		const next = ((initial.startingSeat + 1) % 3) as LandlordSeat;
		expect(analyzeTurn(viewFor(after, next))).toEqual({ phase: 'bidding', bids: [0, 3] });
	});

	test('bids act once per seat, clockwise from the starting seat', () => {
		const state = createLandlordHand(makeRandom(6));
		let current: LandlordHandState = state;
		const order = SEATS.map((offset) => ((state.startingSeat + offset) % 3) as LandlordSeat);
		const values: number[] = [1, 0, 2];
		for (let i = 0; i < 3; i += 1) {
			expect(current.phase).toBe('bidding');
			expect((current as LandlordBiddingState).turn).toBe(order[i]);
			const result = applyAction(current, order[i], {
				type: 'bid',
				value: values[i] as 0 | 1 | 2 | 3,
			});
			expect(result.ok).toBe(true);
			current = (result as { ok: true; state: LandlordHandState }).state;
		}
		const playing = current as LandlordPlayingState;
		expect(playing.phase).toBe('playing');
		expect(playing.landlordSeat).toBe(order[2]);
		expect(playing.winningBid).toBe(2);
		expect(playing.multiplier).toBe(2);
	});

	test('a positive bid must strictly exceed the high bid; 0 always legal', () => {
		const state = createLandlordHand(makeRandom(6));
		const first = state.startingSeat;
		const next = ((first + 1) % 3) as LandlordSeat;
		let current = applyOk(state, first, { type: 'bid', value: 2 });
		for (const value of [2, 1, -1, 4, 2.5]) {
			const result = applyAction(current, next, { type: 'bid', value: value as 0 | 1 | 2 | 3 });
			expect(result).toEqual({ ok: false, reason: 'invalid-bid' });
		}
		current = applyOk(current, next, { type: 'bid', value: 0 });
		const last = ((first + 2) % 3) as LandlordSeat;
		expect(applyOk(current, last, { type: 'bid', value: 3 }).phase).toBe('playing');
	});

	test('rejections leave the state byte-identical', () => {
		const state = createLandlordHand(makeRandom(6));
		const actor = state.startingSeat;
		const before = JSON.stringify(state);
		for (const action of [
			{ type: 'bid', value: -1 },
			{ type: 'bid', value: 1.5 },
			{ type: 'bid', value: 4 },
			{ type: 'bid', value: '2' },
			{ type: 'pass' },
			{ type: 'play', cards: [state.hands[actor][0]] },
			raw(null),
			raw('bid'),
			raw({ type: 'raise', value: 2 }),
		] as LandlordAction[]) {
			expect(applyAction(state, actor, action).ok).toBe(false);
		}
		const other = ((actor + 1) % 3) as LandlordSeat;
		expect(applyAction(state, other, { type: 'bid', value: 1 })).toEqual({
			ok: false,
			reason: 'not-your-turn',
		});
		for (const badSeat of [-1, 3, 1.5]) {
			expect(applyAction(state, badSeat as LandlordSeat, { type: 'bid', value: 1 })).toEqual({
				ok: false,
				reason: 'not-your-turn',
			});
		}
		expect(JSON.stringify(state)).toBe(before);
	});

	test('checkAction matches applyAction on bidding rejections and acceptances', () => {
		const state = createLandlordHand(makeRandom(8));
		const actor = state.startingSeat;
		const view = viewFor(state, actor);
		const cases: LandlordAction[] = [
			{ type: 'bid', value: 0 },
			{ type: 'bid', value: 3 },
			{ type: 'bid', value: 2 },
			{ type: 'pass' },
			{ type: 'play', cards: [] },
			raw(null),
			raw(undefined),
			raw({ type: 'bid', value: 7 }),
		];
		for (const action of cases) {
			const checked = checkAction(view, action);
			const applied = applyAction(state, actor, action);
			expect(checked.ok).toBe(applied.ok);
			if (!checked.ok) {
				expect((applied as { ok: false; reason: string }).reason).toBe(checked.reason);
			}
			if (checked.ok) expect(checked.combo).toBeNull();
		}
	});

	test('bid 3 awards immediately with the kitty merged, revealed and led', () => {
		const state = createLandlordHand(makeRandom(9));
		const landlord = state.startingSeat;
		const handBefore = state.hands[landlord];
		const kittyIds = state.kitty.map(idOf);
		const playing = toPlaying(state, landlord, 3);
		expect(playing.landlordSeat).toBe(landlord);
		expect(playing.winningBid).toBe(3);
		expect(playing.multiplier).toBe(3);
		expect(playing.bombCount).toBe(0);
		expect(playing.landlordPlays).toBe(0);
		expect(playing.farmerPlays).toBe(0);
		expect(playing.hands[landlord]).toHaveLength(20);
		const mergedIds = [...handBefore, ...state.kitty].map(idOf);
		mergedIds.sort(
			(a, b) =>
				LANDLORD_DECK.findIndex((card) => idOf(card) === a) -
				LANDLORD_DECK.findIndex((card) => idOf(card) === b),
		);
		expect(playing.hands[landlord].map(idOf)).toEqual(mergedIds);
		expect(playing.revealedKitty.map(idOf)).toEqual(kittyIds);
		expect(playing.trick).toEqual({
			seatCount: 3,
			turn: landlord,
			lead: null,
			passes: 0,
			outSeat: null,
		});
		for (const seat of SEATS) {
			const view = viewFor(playing, seat);
			if (view.phase !== 'playing') throw new Error(`expected playing view for seat ${seat}`);
			expect(view.hand).toHaveLength(seat === landlord ? 20 : 17);
			expect(view.revealedKitty.map(idOf)).toEqual(kittyIds);
			expect(view.landlordSeat).toBe(landlord);
		}
	});
});

describe('bid history after award', () => {
	test('immediate bid of 3 is retained in playing and result states and views', () => {
		const state = createLandlordHand(makeRandom(9));
		const landlord = state.startingSeat;
		const playing = toPlaying(state, landlord, 3);
		const expected: LandlordBidRecord[] = [{ seat: landlord, value: 3 }];
		expect(playing.bidHistory).toEqual(expected);
		const driven = driveToResult(playing, landlord, sweepChoose(new Set()));
		expect(driven.state.bidHistory).toEqual(expected);
		for (const seat of SEATS) {
			expect((viewFor(playing, seat) as LandlordPlayingView).bidHistory).toEqual(expected);
			expect((viewFor(driven.state, seat) as LandlordResultView).bidHistory).toEqual(expected);
		}
	});

	test('a three-action auction retains all three records through playing and result', () => {
		const state = createLandlordHand(makeRandom(6));
		const start = state.startingSeat;
		const playing = toPlaying(state, start, 1);
		const expected: LandlordBidRecord[] = [
			{ seat: start, value: 1 },
			{ seat: ((start + 1) % 3) as LandlordSeat, value: 0 },
			{ seat: ((start + 2) % 3) as LandlordSeat, value: 0 },
		];
		expect(playing.bidHistory).toEqual(expected);
		const driven = driveToResult(playing, start, sweepChoose(new Set()));
		expect(driven.state.bidHistory).toEqual(expected);
		for (const seat of SEATS) {
			expect((viewFor(playing, seat) as LandlordPlayingView).bidHistory).toEqual(expected);
			expect((viewFor(driven.state, seat) as LandlordResultView).bidHistory).toEqual(expected);
		}
	});

	test('view bidHistory is an independent snapshot in playing and result', () => {
		const state = createLandlordHand(makeRandom(6));
		const start = state.startingSeat;
		const playing = toPlaying(state, start, 1);
		const playingView = viewFor(playing, start) as LandlordPlayingView;
		(playingView.bidHistory as LandlordBidRecord[]).push({ seat: start, value: 3 });
		(playingView.bidHistory[0] as { value: number }).value = 3;
		expect(playing.bidHistory).toHaveLength(3);
		expect(playing.bidHistory[0]).toEqual({ seat: start, value: 1 });
		const fresh = viewFor(playing, start) as LandlordPlayingView;
		expect(fresh.bidHistory).toEqual(playing.bidHistory);
		const driven = driveToResult(playing, start, sweepChoose(new Set()));
		const resultView = viewFor(driven.state, start) as LandlordResultView;
		expect(resultView.bidHistory).toHaveLength(3);
		(resultView.bidHistory as LandlordBidRecord[]).length = 0;
		expect(driven.state.bidHistory).toHaveLength(3);
		expect((viewFor(driven.state, start) as LandlordResultView).bidHistory).toHaveLength(3);
	});
});

describe('all-passed deals and redeals', () => {
	function allPass(state: LandlordBiddingState): LandlordHandState {
		let current: LandlordHandState = state;
		for (let offset = 0; offset < 3; offset += 1) {
			const seat = ((state.startingSeat + offset) % 3) as LandlordSeat;
			current = applyOk(current, seat, { type: 'bid', value: 0 });
		}
		return current;
	}

	test('third pass returns all-passed with history retained and no turn/result', () => {
		const state = createLandlordHand(makeRandom(10));
		const passed = allPass(state);
		expect(passed.phase).toBe('all-passed');
		expect(passed.dealNumber).toBe(state.dealNumber);
		expect((passed as Extract<LandlordHandState, { phase: 'all-passed' }>).turn).toBeNull();
		expect((passed as Extract<LandlordHandState, { phase: 'all-passed' }>).bidHistory).toEqual([
			{ seat: state.startingSeat, value: 0 },
			{ seat: ((state.startingSeat + 1) % 3) as LandlordSeat, value: 0 },
			{ seat: ((state.startingSeat + 2) % 3) as LandlordSeat, value: 0 },
		]);
		for (const seat of SEATS) {
			const view = viewFor(passed, seat) as LandlordAllPassedView;
			const keys = Object.keys(view);
			expect(view.turn).toBeNull();
			expect(keys).not.toContain('kitty');
			expect(keys).not.toContain('landlordSeat');
			expect(keys).not.toContain('revealedKitty');
			expect(keys).not.toContain('trick');
			expect(keys).not.toContain('result');
			expect(view.bidHistory).toHaveLength(3);
			expect(analyzeTurn(view)).toEqual({ phase: 'inactive' });
		}
	});

	test('further actions on all-passed are rejected with deal-over, state unchanged', () => {
		const passed = allPass(createLandlordHand(makeRandom(10)));
		const before = JSON.stringify(passed);
		for (const seat of SEATS) {
			for (const action of [
				{ type: 'bid', value: 1 },
				{ type: 'pass' },
				{ type: 'play', cards: [] },
				raw(null),
			] as LandlordAction[]) {
				expect(applyAction(passed, seat, action)).toEqual({ ok: false, reason: 'deal-over' });
			}
		}
		expect(JSON.stringify(passed)).toBe(before);
	});

	test('an explicit same-stream redeal resets history and picks its own seat', () => {
		const random = makeRandom(11);
		const first = allPass(createLandlordHand(random));
		expect(first.phase).toBe('all-passed');
		const second = createLandlordHand(random, first.dealNumber + 1);
		expect(second.phase).toBe('bidding');
		expect(second.dealNumber).toBe(2);
		expect(second.bidHistory).toHaveLength(0);
		expect(second.highBid).toBe(0);
		expect(second.highBidder).toBeNull();
		expect(SEATS).toContain(second.startingSeat);
		// Deterministic stream continuity: an independent replay agrees exactly.
		const replay = makeRandom(11);
		allPass(createLandlordHand(replay));
		const replayed = createLandlordHand(replay, 2);
		expect(JSON.stringify(second)).toBe(JSON.stringify(replayed));
	});

	test('repeated all-pass deals chain without recursion, then a deal succeeds', () => {
		const random = makeRandom(12);
		let dealNumber = 1;
		for (let i = 0; i < 2; i += 1) {
			const passed = allPass(createLandlordHand(random, dealNumber));
			expect(passed.phase).toBe('all-passed');
			expect(passed.dealNumber).toBe(dealNumber);
			dealNumber += 1;
		}
		const third = createLandlordHand(random, dealNumber);
		let current: LandlordHandState = third;
		current = applyOk(current, third.startingSeat, { type: 'bid', value: 1 });
		current = applyOk(current, ((third.startingSeat + 1) % 3) as LandlordSeat, {
			type: 'bid',
			value: 0,
		});
		current = applyOk(current, ((third.startingSeat + 2) % 3) as LandlordSeat, {
			type: 'bid',
			value: 0,
		});
		expect(current.phase).toBe('playing');
	});
});

describe('trick play', () => {
	test('free lead: pass is illegal, analysis has canPass false and all combos legal', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(13)), 0, 1);
		const view = viewFor(playing, playing.landlordSeat);
		expect(checkAction(view, { type: 'pass' })).toEqual({
			ok: false,
			reason: 'cannot-pass-on-lead',
		});
		expect(applyAction(playing, playing.landlordSeat, { type: 'pass' })).toEqual({
			ok: false,
			reason: 'cannot-pass-on-lead',
		});
		const analysis = analyzeTurn(view);
		if (analysis.phase !== 'playing') throw new Error('no analysis');
		expect(analysis.canPass).toBe(false);
		expect(analysis.legal.map(comboKey)).toEqual(analysis.combos.map(comboKey));
	});

	test('two passes reset the lead and return the turn to its author', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(13)), 0, 1);
		const landlord = playing.landlordSeat;
		const entry = landlordLeadEntry(playing, 'lowest');
		let current = applyOk(playing, landlord, { type: 'play', cards: entry.cards });
		expect((current as LandlordPlayingState).trick.lead?.seat).toBe(landlord);
		expect((current as LandlordPlayingState).trick.passes).toBe(0);
		const second = ((landlord + 1) % 3) as LandlordSeat;
		const third = ((landlord + 2) % 3) as LandlordSeat;
		current = applyOk(current, second, { type: 'pass' });
		expect((current as LandlordPlayingState).trick.passes).toBe(1);
		current = applyOk(current, third, { type: 'pass' });
		const reset = current as LandlordPlayingState;
		expect(reset.trick.lead).toBeNull();
		expect(reset.trick.passes).toBe(0);
		expect(reset.trick.turn).toBe(landlord);
		// Passes are not plays: exactly the landlord's lead counted.
		expect(reset.landlordPlays).toBe(1);
		expect(reset.farmerPlays).toBe(0);
	});

	test('lower follow and wrong phase/turn/payload rejections leave state unchanged', () => {
		scenarioSearch('lower-single follow', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const landlord = playing.landlordSeat;
			const lead = landlordLeadEntry(playing, 'highest');
			const current = applyOk(playing, landlord, { type: 'play', cards: lead.cards });
			const follower = ((landlord + 1) % 3) as LandlordSeat;
			const view = viewFor(current, follower);
			const analysis = analyzeTurn(view);
			if (analysis.phase !== 'playing') return null;
			const lower = analysis.combos.find(
				(entry) => entry.combo.category === 'single' && entry.combo.coreRank < lead.combo.coreRank,
			);
			if (!lower) return null;
			expect(checkAction(view, { type: 'play', cards: lower.cards })).toEqual({
				ok: false,
				reason: 'does-not-beat',
			});
			const before = JSON.stringify(current);
			expect(applyAction(current, follower, { type: 'play', cards: lower.cards })).toEqual({
				ok: false,
				reason: 'does-not-beat',
			});
			expect(applyAction(current, ((follower + 1) % 3) as LandlordSeat, { type: 'pass' })).toEqual({
				ok: false,
				reason: 'not-your-turn',
			});
			expect(applyAction(current, follower, { type: 'bid', value: 1 })).toEqual({
				ok: false,
				reason: 'wrong-phase',
			});
			expect(applyAction(current, follower, raw(null))).toEqual({
				ok: false,
				reason: 'invalid-action',
			});
			expect(JSON.stringify(current)).toBe(before);
			return seedValue;
		});
	});

	test('malformed selections report invalid-selection, never invalid-combo', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(14)), 0, 1);
		const landlord = playing.landlordSeat;
		const handSize = playing.hands[landlord].length;
		const view = viewFor(playing, landlord);
		const other = playing.hands[((landlord + 1) % 3) as LandlordSeat];
		for (const cards of [
			[],
			[playing.hands[landlord][0], playing.hands[landlord][0]],
			[other[0]],
			[c(2, 'bananas' as Suit)],
			[42],
			'nope',
		] as unknown[]) {
			const action = raw({ type: 'play', cards });
			expect(checkAction(view, action)).toEqual({ ok: false, reason: 'invalid-selection' });
			expect(applyAction(playing, landlord, action)).toEqual({
				ok: false,
				reason: 'invalid-selection',
			});
		}
		// Owned but unclassifiable: three distinct ranks is no combo.
		const distinct: LandlordCard[] = [];
		const used = new Set<number>();
		for (const card of playing.hands[landlord]) {
			const strength = cardStrength(card);
			if (!used.has(strength)) {
				used.add(strength);
				distinct.push(card);
			}
			if (distinct.length === 3) break;
		}
		expect(applyAction(playing, landlord, { type: 'play', cards: distinct })).toEqual({
			ok: false,
			reason: 'invalid-combo',
		});
		expect(playing.hands[landlord]).toHaveLength(handSize);
	});

	test('analysis legal subset equals the shared beats filter over combos', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(14)), 0, 1);
		const landlord = playing.landlordSeat;
		const lead = landlordLeadEntry(playing, 'lowest');
		const current = applyOk(playing, landlord, { type: 'play', cards: lead.cards });
		const follower = ((landlord + 1) % 3) as LandlordSeat;
		const view = viewFor(current, follower) as LandlordPlayingView;
		const analysis = analyzeTurn(view);
		if (analysis.phase !== 'playing') throw new Error('no analysis');
		expect(analysis.canPass).toBe(true);
		const incumbent = view.trick.lead!.play;
		const manual = analysis.combos
			.filter((entry) => beats({ cards: entry.cards, combo: entry.combo }, incumbent))
			.map(comboKey);
		expect(analysis.legal.map(comboKey)).toEqual(manual);
		for (const entry of analysis.legal) {
			expect(checkAction(view, { type: 'play', cards: entry.cards }).ok).toBe(true);
		}
	});

	test('a bomb beats an incumbent of a different length and doubles the multiplier', () => {
		scenarioSearch('cross-length bomb follow', (seedValue) => {
			const dealt = createLandlordHand(makeRandom(seedValue));
			const counts = rankCountsOf(dealt.hands[0]);
			const quadIndex = counts.indexOf(4);
			if (quadIndex < 0) return null;
			const quadStrength = quadIndex + 3;
			const playing = toPlaying(dealt, 0, 1);
			const analysis = analyzeTurn(viewFor(playing, 0));
			if (analysis.phase !== 'playing') return null;
			const lead = analysis.legal.find(
				(entry) =>
					entry.combo.category === 'single' &&
					entry.cards.every((card) => cardStrength(card) !== quadStrength),
			);
			const bomb = analysis.legal.find(
				(entry) => entry.combo.category === 'bomb' && entry.combo.coreRank === quadStrength,
			);
			if (!lead || !bomb) return null;
			let current = applyOk(playing, 0, { type: 'play', cards: lead.cards });
			const followAnalysis = analyzeTurn(viewFor(current, 1));
			if (followAnalysis.phase !== 'playing') return null;
			const overtake = followAnalysis.legal.find(
				(entry) => entry.combo.category === 'single' && entry.combo.coreRank > lead.combo.coreRank,
			);
			if (!overtake) return null;
			current = applyOk(current, 1, { type: 'play', cards: overtake.cards });
			current = applyOk(current, 2, { type: 'pass' });
			// Landlord bombs the single: a 4-card play over a 1-card incumbent.
			const checked = checkAction(viewFor(current, 0), { type: 'play', cards: bomb.cards });
			expect(checked).toEqual({ ok: true, combo: bomb.combo });
			current = applyOk(current, 0, { type: 'play', cards: bomb.cards });
			const state = current as LandlordPlayingState;
			expect(state.bombCount).toBe(1);
			expect(state.multiplier).toBe(2);
			expect(state.trick.lead?.play.combo.category).toBe('bomb');
			expect(state.trick.lead?.seat).toBe(0);
			expect(state.trick.passes).toBe(0);
			expect(state.trick.turn).toBe(1);
			return seedValue;
		});
	});

	test('alternate owned suits are accepted even when not the canonical representative', () => {
		scenarioSearch('alternate-suit follow', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const landlord = playing.landlordSeat;
			const lead = landlordLeadEntry(playing, 'lowest');
			const current = applyOk(playing, landlord, { type: 'play', cards: lead.cards });
			const follower = ((landlord + 1) % 3) as LandlordSeat;
			const byRank = new Map<number, LandlordCard[]>();
			for (const card of playing.hands[follower]) {
				if ('joker' in card) continue;
				const strength = cardStrength(card);
				byRank.set(strength, [...(byRank.get(strength) ?? []), card]);
			}
			for (const [strength, cards] of byRank) {
				if (cards.length < 2 || strength <= lead.combo.coreRank) continue;
				const canonical = [...cards].sort(
					(a, b) =>
						LANDLORD_DECK.findIndex((deckCard) => deckCard === a) -
						LANDLORD_DECK.findIndex((deckCard) => deckCard === b),
				)[0];
				const alt = cards[cards.length - 1];
				if (alt === canonical) continue; // need the non-first suit copy
				// Caller-owned plain object with the same identity as the alt copy.
				const callerOwned = {
					rank: (alt as { rank: Rank }).rank,
					suit: (alt as { suit: Suit }).suit,
				} as LandlordCard;
				expect(
					checkAction(viewFor(current, follower), { type: 'play', cards: [callerOwned] }),
				).toEqual({
					ok: true,
					combo: { category: 'single', count: 1, coreRank: strength, runLength: 0 },
				});
				const state = applyOk(current, follower, {
					type: 'play',
					cards: [callerOwned],
				}) as LandlordPlayingState;
				// The caller object was never retained; state holds the canonical instance.
				expect(state.trick.lead?.play.cards[0]).toBe(alt);
				expect(state.trick.lead?.play.cards[0]).not.toBe(callerOwned);
				expect(state.hands[follower].some((card) => card === alt)).toBe(false);
				return seedValue;
			}
			return null;
		});
	});

	test('equal-rank pairs never beat each other', () => {
		scenarioSearch('equal-pair comparison', (seedValue) => {
			const dealt = createLandlordHand(makeRandom(seedValue));
			const counts0 = rankCountsOf(dealt.hands[0]);
			const counts1 = rankCountsOf(dealt.hands[1]);
			const shared = counts0.findIndex((count, index) => count === 2 && counts1[index] === 2);
			if (shared < 0) return null;
			const playing = toPlaying(dealt, 0, 1);
			const analysis = analyzeTurn(viewFor(playing, 0));
			if (analysis.phase !== 'playing') return null;
			const pair = analysis.legal.find(
				(entry) => entry.combo.category === 'pair' && entry.combo.coreRank === shared + 3,
			);
			if (!pair) return null;
			const current = applyOk(playing, 0, { type: 'play', cards: pair.cards });
			const view = viewFor(current, 1);
			const reply = analyzeTurn(view);
			if (reply.phase !== 'playing') return null;
			const equalPair = reply.combos.find(
				(entry) => entry.combo.category === 'pair' && entry.combo.coreRank === shared + 3,
			);
			if (!equalPair) return null;
			expect(checkAction(view, { type: 'play', cards: equalPair.cards })).toEqual({
				ok: false,
				reason: 'does-not-beat',
			});
			expect(applyAction(current, 1, { type: 'play', cards: equalPair.cards })).toEqual({
				ok: false,
				reason: 'does-not-beat',
			});
			return seedValue;
		});
	});
});

describe('counters, multiplier and terminal scoring', () => {
	test('bid 3 + bomb + rocket with spring: multiplier 24, deltas +48/-24/-24', () => {
		const { landlordSeat, driven } = springFixture();
		const result = driven.state.result;
		expect(result.winningSide).toBe('landlord');
		expect(result.outSeat).toBe(landlordSeat);
		expect(result.winningBid).toBe(3);
		expect(result.springKind).toBe('spring');
		expect(result.bombCount).toBe(2);
		// The protected sweep spends the quad first, so the terminal winning play is the rocket.
		expect(driven.state.trick.lead?.play.combo.category).toBe('rocket');
		// 3 -> 6 (bomb) -> 12 (rocket) -> 24 (spring).
		// Top-level multiplier is the pre-spring running play multiplier;
		// result.finalMultiplier adds the terminal spring double.
		expect(driven.state.multiplier).toBe(12);
		expect(result.finalMultiplier).toBe(24);
		expect([...result.deltas]).toEqual(expectedDeltas(landlordSeat, 24, true));
		expect(driven.state.farmerPlays).toBe(0);
		expect(driven.state.landlordPlays).toBe(driven.plays);
		expect(driven.state.hands[landlordSeat]).toHaveLength(0);
	});

	test('spring double is capped at 32 even after bomb/rocket doublings', () => {
		const found = scenarioSearch(
			'capped spring with three doublings',
			(seedValue) => {
				const dealt = createLandlordHand(makeRandom(seedValue));
				const seat = SEATS.find((candidate) => {
					const counts = rankCountsOf(dealt.hands[candidate]);
					return (
						counts.filter((count) => count === 4).length >= 2 &&
						counts[13] === 1 &&
						counts[14] === 1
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
		);
		const result = found.value.state.result;
		// 3 -> 6 -> 12 -> 24 (three doublings) -> 48 -> cap 32 (spring).
		expect(result.finalMultiplier).toBe(32);
		// The terminal winning play is the rocket: its doubling is included before the spring
		// double, and the ×32 cap still holds (3 * 2^4 * 2 = 96 would exceed it).
		expect(found.value.state.trick.lead?.play.combo.category).toBe('rocket');
		expect([...result.deltas]).toEqual(expectedDeltas(result.landlordSeat, 32, true));
		expect(Math.max(...result.deltas.map(Math.abs))).toBe(64);
	});

	test('anti-spring: farmer wins after exactly one landlord play, both farmers paid', () => {
		const found = scenarioSearch('anti-spring farmer win', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const lead = landlordLeadEntry(playing, 'lowest');
			let current = applyOk(playing, 0, { type: 'play', cards: lead.cards });
			const followAnalysis = analyzeTurn(viewFor(current, 1));
			if (followAnalysis.phase !== 'playing') return null;
			const overtake = followAnalysis.legal.find(
				(entry) => entry.combo.category === 'single' && entry.combo.coreRank > lead.combo.coreRank,
			);
			if (!overtake) return null;
			current = applyOk(current, 1, { type: 'play', cards: overtake.cards });
			const driven = driveToResult(current as LandlordPlayingState, 1, sweepChoose(new Set()));
			if (driven.state.result.winningSide !== 'farmers') return null;
			if (driven.state.result.springKind !== 'anti-spring') return null;
			if (driven.state.landlordPlays !== 1) return null;
			return driven;
		});
		const { state } = found.value;
		const result = state.result;
		expect(result.landlordSeat).toBe(0);
		expect(result.outSeat).toBe(1);
		expect(result.winningBid).toBe(1);
		expect(state.landlordPlays).toBe(1);
		// m starts at the winning bid, doubles per bomb/rocket, then anti-spring doubles once.
		let m = 1;
		for (let i = 0; i < found.value.bombPlays; i += 1) m = Math.min(32, m * 2);
		m = Math.min(32, m * 2);
		expect(result.finalMultiplier).toBe(m);
		expect([...result.deltas]).toEqual(expectedDeltas(0, m, false));
		// Both farmers are paid even if the partner still holds cards.
		const partner = 2 as LandlordSeat;
		expect(state.hands[partner].length).toBeGreaterThan(0);
		expect(result.remaining[partner]).toBe(state.hands[partner].length);
		expect(result.deltas[partner]).toBe(result.deltas[1]);
	});

	test('landlord win without spring when farmers played once', () => {
		const found = scenarioSearch('landlord win without spring', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const lead = landlordLeadEntry(playing, 'lowest');
			let current = applyOk(playing, 0, { type: 'play', cards: lead.cards });
			const followAnalysis = analyzeTurn(viewFor(current, 1));
			if (followAnalysis.phase !== 'playing') return null;
			const overtake = followAnalysis.legal.find(
				(entry) => entry.combo.category === 'single' && entry.combo.coreRank > lead.combo.coreRank,
			);
			if (!overtake) return null;
			current = applyOk(current, 1, { type: 'play', cards: overtake.cards });
			current = applyOk(current, 2, { type: 'pass' });
			// Landlord retakes the lead with a higher single (never a bomb).
			const retake = analyzeTurn(viewFor(current, 0));
			if (retake.phase !== 'playing') return null;
			const higher = retake.legal.find(
				(entry) =>
					entry.combo.category === 'single' && entry.combo.coreRank > overtake.combo.coreRank,
			);
			if (!higher) return null;
			current = applyOk(current, 0, { type: 'play', cards: higher.cards });
			const driven = driveToResult(current as LandlordPlayingState, 0, sweepChoose(new Set()));
			if (driven.state.result.winningSide !== 'landlord') return null;
			if (driven.state.result.springKind !== 'none') return null;
			return driven;
		});
		const { state } = found.value;
		const result = state.result;
		expect(result.winningSide).toBe('landlord');
		expect(state.farmerPlays).toBe(1);
		expect(state.landlordPlays).toBeGreaterThanOrEqual(2);
		let m = 1;
		for (let i = 0; i < found.value.bombPlays; i += 1) m = Math.min(32, m * 2);
		expect(result.finalMultiplier).toBe(m);
		expect([...result.deltas]).toEqual(expectedDeltas(0, m, true));
	});

	test('farmer win without anti-spring when landlord played twice', () => {
		const found = scenarioSearch('farmer win without anti-spring', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 2);
			const analysis = analyzeTurn(viewFor(playing, 0));
			if (analysis.phase !== 'playing') return null;
			const singles = analysis.legal
				.filter((entry) => entry.combo.category === 'single')
				.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
			if (singles.length < 2) return null;
			let current = applyOk(playing, 0, { type: 'play', cards: singles[0].cards });
			// Both farmers pass; the lead returns to the landlord.
			current = applyOk(current, 1, { type: 'pass' });
			current = applyOk(current, 2, { type: 'pass' });
			current = applyOk(current, 0, { type: 'play', cards: singles[1].cards });
			const followAnalysis = analyzeTurn(viewFor(current, 1));
			if (followAnalysis.phase !== 'playing') return null;
			const overtake = followAnalysis.legal.find(
				(entry) =>
					entry.combo.category === 'single' && entry.combo.coreRank > singles[1].combo.coreRank,
			);
			if (!overtake) return null;
			current = applyOk(current, 1, { type: 'play', cards: overtake.cards });
			current = applyOk(current, 2, { type: 'pass' });
			current = applyOk(current, 0, { type: 'pass' });
			const driven = driveToResult(current as LandlordPlayingState, 1, sweepChoose(new Set()));
			if (driven.state.result.winningSide !== 'farmers') return null;
			if (driven.state.result.springKind !== 'none') return null;
			if (driven.state.landlordPlays !== 2) return null;
			return driven;
		});
		const { state } = found.value;
		const result = state.result;
		expect(result.winningSide).toBe('farmers');
		expect(result.winningBid).toBe(2);
		expect(state.landlordPlays).toBe(2);
		let m = 2;
		for (let i = 0; i < found.value.bombPlays; i += 1) m = Math.min(32, m * 2);
		expect(result.finalMultiplier).toBe(m);
		expect([...result.deltas]).toEqual(expectedDeltas(0, m, false));
	});

	test('anti-spring: farmer seat 2 wins after exactly one landlord play', () => {
		const found = scenarioSearch('anti-spring farmer 2 win', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const lead = landlordLeadEntry(playing, 'lowest');
			let current = applyOk(playing, 0, { type: 'play', cards: lead.cards });
			current = applyOk(current, 1, { type: 'pass' });
			const followAnalysis = analyzeTurn(viewFor(current, 2));
			if (followAnalysis.phase !== 'playing') return null;
			const overtake = followAnalysis.legal.find(
				(entry) => entry.combo.category === 'single' && entry.combo.coreRank > lead.combo.coreRank,
			);
			if (!overtake) return null;
			current = applyOk(current, 2, { type: 'play', cards: overtake.cards });
			const driven = driveToResult(current as LandlordPlayingState, 2, sweepChoose(new Set()));
			if (driven.state.result.winningSide !== 'farmers') return null;
			if (driven.state.result.springKind !== 'anti-spring') return null;
			if (driven.state.landlordPlays !== 1) return null;
			return driven;
		});
		const { state } = found.value;
		const result = state.result;
		expect(result.landlordSeat).toBe(0);
		expect(result.outSeat).toBe(2);
		expect(result.winningSide).toBe('farmers');
		expect(result.springKind).toBe('anti-spring');
		let m = 1;
		for (let i = 0; i < found.value.bombPlays; i += 1) m = Math.min(32, m * 2);
		m = Math.min(32, m * 2);
		expect(result.finalMultiplier).toBe(m);
		expect([...result.deltas]).toEqual(expectedDeltas(0, m, false));
		expect(result.deltas[0] + result.deltas[1] + result.deltas[2]).toBe(0);
	});

	test('farmer seat 2 wins without anti-spring when landlord played twice', () => {
		const found = scenarioSearch(
			'farmer 2 win no anti-spring',
			(seedValue) => {
				const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 2);
				const analysis = analyzeTurn(viewFor(playing, 0));
				if (analysis.phase !== 'playing') return null;
				const singles = analysis.legal
					.filter((entry) => entry.combo.category === 'single')
					.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
				if (singles.length < 2) return null;
				let current = applyOk(playing, 0, { type: 'play', cards: singles[0].cards });
				current = applyOk(current, 1, { type: 'pass' });
				const firstFollow = analyzeTurn(viewFor(current, 2));
				if (firstFollow.phase !== 'playing') return null;
				const overtake = firstFollow.legal.find(
					(entry) =>
						entry.combo.category === 'single' && entry.combo.coreRank > singles[0].combo.coreRank,
				);
				if (!overtake) return null;
				current = applyOk(current, 2, { type: 'play', cards: overtake.cards });
				const retake = analyzeTurn(viewFor(current, 0));
				if (retake.phase !== 'playing') return null;
				const higher = retake.legal.find(
					(entry) =>
						entry.combo.category === 'single' && entry.combo.coreRank > overtake.combo.coreRank,
				);
				if (!higher) return null;
				current = applyOk(current, 0, { type: 'play', cards: higher.cards });
				current = applyOk(current, 1, { type: 'pass' });
				const secondFollow = analyzeTurn(viewFor(current, 2));
				if (secondFollow.phase !== 'playing') return null;
				const overtake2 = secondFollow.legal.find(
					(entry) =>
						entry.combo.category === 'single' && entry.combo.coreRank > higher.combo.coreRank,
				);
				if (!overtake2) return null;
				current = applyOk(current, 2, { type: 'play', cards: overtake2.cards });
				current = applyOk(current, 0, { type: 'pass' });
				current = applyOk(current, 1, { type: 'pass' });
				const driven = driveToResult(current as LandlordPlayingState, 2, sweepChoose(new Set()));
				if (driven.state.result.winningSide !== 'farmers') return null;
				if (driven.state.result.springKind !== 'none') return null;
				if (driven.state.landlordPlays !== 2) return null;
				return driven;
			},
			20000,
		);
		const { state } = found.value;
		const result = state.result;
		expect(result.landlordSeat).toBe(0);
		expect(result.outSeat).toBe(2);
		expect(result.winningSide).toBe('farmers');
		expect(result.springKind).toBe('none');
		expect(state.landlordPlays).toBe(2);
		let m = 2;
		for (let i = 0; i < found.value.bombPlays; i += 1) m = Math.min(32, m * 2);
		expect(result.finalMultiplier).toBe(m);
		expect([...result.deltas]).toEqual(expectedDeltas(0, m, false));
		expect(result.deltas[0] + result.deltas[1] + result.deltas[2]).toBe(0);
	});

	test('four-two combos contain a quad but never double', () => {
		scenarioSearch('four-two no doubling', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const analysis = analyzeTurn(viewFor(playing, 0));
			if (analysis.phase !== 'playing') return null;
			const fourTwo = analysis.legal.find(
				(entry) =>
					entry.combo.category === 'four-two-singles' || entry.combo.category === 'four-two-pairs',
			);
			if (!fourTwo) return null;
			const state = applyOk(playing, 0, {
				type: 'play',
				cards: fourTwo.cards,
			}) as LandlordPlayingState;
			expect(state.bombCount).toBe(0);
			expect(state.multiplier).toBe(1);
			expect(state.trick.lead?.play.combo.category).toBe(fourTwo.combo.category);
			const driven = driveToResult(state, 0, sweepChoose(new Set()));
			expect(driven.state.result.winningSide).toBe('landlord');
			return seedValue;
		});
	});

	test('jokers as airplane-singles wings are not a rocket and never double', () => {
		scenarioSearch('joker-wing airplane', (seedValue) => {
			const playing = toPlaying(createLandlordHand(makeRandom(seedValue)), 0, 1);
			const analysis = analyzeTurn(viewFor(playing, 0));
			if (analysis.phase !== 'playing') return null;
			const winged = analysis.legal.find(
				(entry) =>
					entry.combo.category === 'airplane-singles' &&
					entry.cards.some((card) => idOf(card) === 'joker:red') &&
					entry.cards.some((card) => idOf(card) === 'joker:black'),
			);
			if (!winged) return null;
			const state = applyOk(playing, 0, {
				type: 'play',
				cards: winged.cards,
			}) as LandlordPlayingState;
			expect(state.bombCount).toBe(0);
			expect(state.multiplier).toBe(1);
			expect(state.trick.lead?.play.combo.category).toBe('airplane-singles');
			const driven = driveToResult(state, 0, sweepChoose(new Set()));
			expect(driven.state.result.winningSide).toBe('landlord');
			return seedValue;
		});
	});
});

describe('terminal views and post-result rejection', () => {
	test('terminal states reject invalid seats before the seat guard', () => {
		const { driven } = springFixture();
		const deal = createLandlordHand(makeRandom(10));
		let passed: LandlordHandState = deal;
		for (let offset = 0; offset < 3; offset += 1) {
			passed = applyOk(passed, ((deal.startingSeat + offset) % 3) as LandlordSeat, {
				type: 'bid',
				value: 0,
			});
		}
		expect(passed.phase).toBe('all-passed');
		for (const badSeat of [-1, 3, 1.5]) {
			expect(applyAction(driven.state, badSeat as LandlordSeat, { type: 'pass' })).toEqual({
				ok: false,
				reason: 'hand-over',
			});
			expect(applyAction(passed, badSeat as LandlordSeat, { type: 'bid', value: 1 })).toEqual({
				ok: false,
				reason: 'deal-over',
			});
		}
	});

	test('result views have null turn, no legal actions, and hand-over for any action', () => {
		const { landlordSeat, driven } = springFixture();
		const state = driven.state;
		const result = state.result;
		expect(result.outSeat).toBe(landlordSeat);
		// The shared trick preserves the winning lead and the out seat.
		expect(state.trick.outSeat).toBe(landlordSeat);
		expect(state.trick.lead?.seat).toBe(landlordSeat);
		expect(state.trick.lead!.play.cards.length).toBeGreaterThan(0);
		for (const seat of SEATS) {
			const view = viewFor(state, seat);
			expect(view.turn).toBeNull();
			expect(view.phase).toBe('result');
			expect(analyzeTurn(view)).toEqual({ phase: 'inactive' });
			for (const action of [
				{ type: 'pass' },
				{ type: 'bid', value: 1 },
				{ type: 'play', cards: [] },
				raw(null),
			] as LandlordAction[]) {
				expect(checkAction(view, action)).toEqual({ ok: false, reason: 'hand-over' });
				expect(applyAction(state, seat, action)).toEqual({ ok: false, reason: 'hand-over' });
			}
		}
	});
});

describe('snapshot isolation', () => {
	test('every mutable view container is an independent copy', () => {
		const found = scenarioSearch('snapshot playing fixture', (seedValue) => {
			const dealt = createLandlordHand(makeRandom(seedValue));
			const seat = SEATS.find((candidate) => rankCountsOf(dealt.hands[candidate]).indexOf(4) >= 0);
			return seat === undefined ? null : { dealt, seat };
		});
		const playing = toPlaying(found.value.dealt, found.value.seat, 1);
		const landlord = playing.landlordSeat;
		const analysis = analyzeTurn(viewFor(playing, landlord));
		if (analysis.phase !== 'playing') throw new Error('no analysis');
		const lead = analysis.legal[0];
		const state = applyOk(playing, landlord, {
			type: 'play',
			cards: lead.cards,
		}) as LandlordPlayingState;

		const landlordView = viewFor(state, landlord) as LandlordPlayingView;
		const farmerView = viewFor(state, ((landlord + 1) % 3) as LandlordSeat) as LandlordPlayingView;
		(landlordView.hand as LandlordCard[]).push(j('red'));
		(landlordView.remaining as number[])[0] = 0;
		(landlordView.revealedKitty as LandlordCard[]).push(j('black'));
		(landlordView.trick.lead!.play.cards as LandlordCard[]).push(j('black'));
		(landlordView.trick.lead!.play.combo as { coreRank: number }).coreRank = 99;
		(landlordView.trick.lead!.play.combo as { category: string }).category = 'rocket';
		(landlordView.trick.lead as { seat: number }).seat = 2;
		(farmerView.hand as LandlordCard[]).length = 0;

		// Fresh views and the authoritative state are untouched by view mutations.
		const fresh = viewFor(state, landlord) as LandlordPlayingView;
		expect(fresh.hand).toHaveLength(state.hands[landlord].length);
		expect(fresh.remaining).toEqual(state.hands.map((hand) => hand.length));
		expect(fresh.revealedKitty).toHaveLength(3);
		expect(fresh.trick.turn).toBe(state.trick.turn);
		expect(fresh.trick.passes).toBe(state.trick.passes);
		expect(fresh.trick.lead?.seat).toBe(state.trick.lead?.seat);
		expect(fresh.trick.lead!.play.combo.coreRank).not.toBe(99);
		expect(fresh.trick.lead!.play.combo.category).not.toBe('rocket');
		expect(fresh.trick.lead!.play.cards).toHaveLength(state.trick.lead!.play.cards.length);

		// Drive to a result and mutate every result-view container.
		const driven = driveToResult(state, landlord, sweepChoose(new Set()));
		const resultView = viewFor(driven.state, landlord) as LandlordResultView;
		(resultView.result.deltas as number[])[0] = 999;
		(resultView.result.remaining as number[])[0] = 0;
		(resultView.result as { outSeat: number }).outSeat = 2;
		const freshResult = viewFor(driven.state, landlord) as LandlordResultView;
		expect(freshResult.result.deltas).toEqual(driven.state.result.deltas);
		expect(freshResult.result.remaining).toEqual(driven.state.result.remaining);
		expect(freshResult.result.outSeat).toBe(driven.state.result.outSeat);
	});

	test('states are frozen and never retain caller-owned card objects', () => {
		const playing = toPlaying(createLandlordHand(makeRandom(15)), 0, 1);
		expect(Object.isFrozen(playing)).toBe(true);
		expect(Object.isFrozen(playing.hands)).toBe(true);
		expect(Object.isFrozen(playing.hands[0])).toBe(true);
		expect(Object.isFrozen(playing.revealedKitty)).toBe(true);
		expect(() => (playing.hands[0] as LandlordCard[]).pop()).toThrow();

		const landlord = playing.landlordSeat;
		const analysis = analyzeTurn(viewFor(playing, landlord));
		if (analysis.phase !== 'playing') throw new Error('no analysis');
		const entry = analysis.legal[0];
		// Rebuild the same selection from caller-owned plain objects.
		const callerCards = entry.cards.map((card) =>
			'joker' in card ? { joker: card.joker } : { rank: card.rank, suit: card.suit },
		) as LandlordCard[];
		const state = applyOk(playing, landlord, {
			type: 'play',
			cards: callerCards,
		}) as LandlordPlayingState;
		const retained = [
			...state.hands[0],
			...state.hands[1],
			...state.hands[2],
			...(state.trick.lead?.play.cards ?? []),
		];
		for (const card of retained) {
			expect(Object.isFrozen(card)).toBe(true);
			expect(LANDLORD_DECK.includes(card)).toBe(true);
		}
		expect(state.trick.lead?.play.cards.some((card) => callerCards.includes(card))).toBe(false);
	});
});

describe('public surface', () => {
	test('index exports the design §4.4 functions', () => {
		const api = publicApi as unknown as Record<string, unknown>;
		for (const name of [
			'createLandlordHand',
			'viewFor',
			'checkAction',
			'applyAction',
			'analyzeTurn',
			'evaluateCombo',
			'beats',
			'listCombos',
			'scoreRound',
			'suggestAction',
		]) {
			expect(typeof api[name]).toBe('function');
		}
		expect(api.TUNING).toBeTypeOf('object');
		expect(api.TUNING).not.toBeNull();
	});

	test('types round-trip through the public API', () => {
		const state: LandlordHandState = createLandlordHand(makeRandom(16));
		const bidding = state as LandlordBiddingState;
		const view: LandlordTurnView = viewFor(state, bidding.turn);
		const checked = checkAction(view, { type: 'bid', value: 0 });
		expect(checked.ok).toBe(true);
		if (checked.ok) expect(checked.combo).toBeNull();
		const applied = applyAction(state, bidding.turn, { type: 'bid', value: 0 });
		expect(applied.ok).toBe(true);
	});
});
