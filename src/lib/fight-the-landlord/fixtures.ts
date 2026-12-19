/**
 * Deterministic engine fixtures shared by the Fight the Landlord test suites
 * (HPA-1066): a reproducible LCG, scripted bidding and sweep drivers, and the
 * scenario searches behind the spring and capped-spring hands. Not a test
 * file — Bun's test discovery must not pick it up.
 */

import { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
import { cardStrength, evaluateCombo, rankCountsOf } from './rules';
import type {
	LandlordAction,
	LandlordBiddingState,
	LandlordComboEntry,
	LandlordHandState,
	LandlordPlayingState,
	LandlordPlayingView,
	LandlordResultState,
	LandlordSeat,
} from './types';

export const SEATS: readonly LandlordSeat[] = [0, 1, 2];

/** Zero-argument LCG so fixtures stay reproducible. */
export function makeRandom(seed = 42): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

export function applyOk(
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
export function toPlaying(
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

export type ChooseEntry = (entries: readonly LandlordComboEntry[]) => LandlordComboEntry;

/**
 * Sweep chooser: while non-protected cards remain, play the biggest entry
 * that avoids them; once only protected cards remain, spend bombs and the
 * rocket. `protectedStrengths` holds strengths (3..17) kept intact until the
 * endgame.
 */
export function sweepChoose(protectedStrengths: ReadonlySet<number>): ChooseEntry {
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

export interface DrivenResult {
	state: LandlordResultState;
	bombPlays: number;
	plays: number;
}

/**
 * Drive a finished game: `actor` plays (chosen on free leads) and passes
 * otherwise; every other seat always passes. Asserts checkAction and
 * applyAction agreement for every action along the way.
 */
export function driveToResult(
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
export function scenarioSearch<T>(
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
 * Deterministic landlord spring fixture: a seat holding exactly one quad plus
 * both jokers bids 3 and sweeps while both farmers pass, so a bomb and the
 * rocket double (bid 3 -> 12) before the spring double (24).
 */
export function springFixture(): { landlordSeat: LandlordSeat; driven: DrivenResult } {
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

/**
 * Deterministic capped-spring fixture (the game.test.ts scenario "spring
 * double is capped at 32 even after bomb/rocket doublings"): a seat with at
 * least two quads plus both jokers bids 3 and sweeps, so three doublings and
 * the spring would multiply past the ×32 cap.
 */
export function cappedSpringFixture(): DrivenResult {
	return scenarioSearch(
		'capped spring with three doublings',
		(seedValue) => {
			const dealt = createLandlordHand(makeRandom(seedValue));
			const seat = SEATS.find((candidate) => {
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
