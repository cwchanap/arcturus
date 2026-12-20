/**
 * Deterministic engine fixtures shared by the Fight the Landlord test suites
 * (HPA-1066): a reproducible LCG, scripted bidding and sweep drivers, and the
 * scenario searches behind the spring and capped-spring hands. Not a test
 * file — Bun's test discovery must not pick it up.
 */

import { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
import { suggestAction, type LandlordProfileId } from './bots';
import { LANDLORD_DECK, cardStrength, evaluateCombo, rankCountsOf } from './rules';
import type {
	LandlordAction,
	LandlordBiddingState,
	LandlordCard,
	LandlordHands,
	LandlordComboEntry,
	LandlordHandState,
	LandlordPlayingState,
	LandlordPlayingView,
	LandlordResultState,
	LandlordSeat,
	LandlordTurnView,
} from './types';

export const SEATS: readonly LandlordSeat[] = [0, 1, 2];

/** The rival profiles the table client pins, mirrored for scripted sims. */
export const CLIENT_BOT_PROFILES: Readonly<Record<Exclude<LandlordSeat, 0>, LandlordProfileId>> = {
	1: 'tight-aggressive',
	2: 'loose-aggressive',
};

/** Zero-argument LCG so fixtures stay reproducible. */
export function makeRandom(seed = 42): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
}

const byCanonicalIndex = (a: LandlordCard, b: LandlordCard): number =>
	LANDLORD_DECK.indexOf(a) - LANDLORD_DECK.indexOf(b);

/**
 * An RNG closure whose first 53 draws make the engine's Fisher–Yates shuffle
 * produce exactly `target`, whose 54th draw picks startingSeat 0, and which
 * then falls back to a plain LCG so any later redeal stays deterministic.
 * The draws are computed by forward simulation (ruling R12): for i from the
 * last index down, j is where the card that must land at final position i
 * currently sits, the draw is (j + 0.5) / (i + 1), then the swap runs. Throws
 * when `target` is not a reachable permutation under the shuffle's draw order,
 * so an engine shuffle change fails loudly instead of drifting.
 */
export function dealRngFor(target: readonly LandlordCard[]): () => number {
	if (target.length !== LANDLORD_DECK.length) {
		throw new RangeError('dealRngFor: target must hold exactly 54 cards');
	}
	const arr = [...LANDLORD_DECK];
	const draws: number[] = [];
	for (let i = arr.length - 1; i >= 1; i -= 1) {
		const j = arr.indexOf(target[i]!);
		if (j < 0 || j > i) throw new Error('dealRngFor: target is not a reachable permutation');
		draws.push((j + 0.5) / (i + 1));
		[arr[i], arr[j]] = [arr[j], arr[i]];
	}
	draws.push(1 / 6); // floor(1/6 × 3) = 0 → startingSeat 0
	const lcg = makeRandom(97);
	let index = 0;
	return () => (index < draws.length ? draws[index++]! : lcg());
}

/** The constructed capped-spring deal (ruling R12): seat 0's 17 cards plus
 *  the kitty hold both jokers, the 3 and 4 quads, a pair of 2s and the
 *  J-Q-K-A pair-run, while each Farmer's 17 cards hold no quad and no joker,
 *  so every seat-0 lead is unanswerable and the Farmers pass every trick.
 *  `deck` is the exact permutation `shuffleLandlordDeck` must produce:
 *  slices [0,17) seat 0, [17,34) farmer 1, [34,51) farmer 2, [51,54) kitty;
 *  `hands`/`kitty` are the canonical-sorted results the engine must return. */
export const CAPPED_SPRING_DEAL: {
	readonly deck: readonly LandlordCard[];
	readonly hands: LandlordHands;
	readonly kitty: readonly LandlordCard[];
} = (() => {
	const atStrength = (strength: number): readonly LandlordCard[] =>
		LANDLORD_DECK.filter((card) => cardStrength(card) === strength);
	// Landlord's 20 cards: two quads, pairs J Q K A, a pair of 2s, the jokers.
	const landlordSet = [
		...atStrength(3),
		...atStrength(4),
		...atStrength(11).slice(0, 2),
		...atStrength(12).slice(0, 2),
		...atStrength(13).slice(0, 2),
		...atStrength(14).slice(0, 2),
		...atStrength(15).slice(0, 2),
		atStrength(16)[0]!,
		atStrength(17)[0]!,
	];
	const landlordSetIds = new Set(landlordSet);
	const rest = LANDLORD_DECK.filter((card) => !landlordSetIds.has(card));
	const farmer1: LandlordCard[] = [];
	const farmer2: LandlordCard[] = [];
	// Split every strength group in half: neither Farmer ever gets four of a
	// kind, so the Farmers hold no bomb.
	for (let start = 0; start < rest.length;) {
		const strength = cardStrength(rest[start]!);
		let end = start;
		while (end < rest.length && cardStrength(rest[end]!) === strength) end += 1;
		const half = (end - start) / 2;
		farmer1.push(...rest.slice(start, start + half));
		farmer2.push(...rest.slice(start + half, end));
		start = end;
	}
	const seat0 = landlordSet.slice(0, 17);
	const kitty = landlordSet.slice(17);
	const canonical = (cards: readonly LandlordCard[]): readonly LandlordCard[] =>
		Object.freeze([...cards].sort(byCanonicalIndex));
	return Object.freeze({
		deck: Object.freeze([...seat0, ...farmer1, ...farmer2, ...kitty]),
		hands: [canonical(seat0), canonical(farmer1), canonical(farmer2)] as LandlordHands,
		kitty: canonical(kitty),
	});
})();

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

/** One recorded client step: the acting seat, its action and the prior state. */
export interface ClientSimStep {
	readonly seat: LandlordSeat;
	readonly action: LandlordAction;
	/** The hand state BEFORE this step applied. */
	readonly before: LandlordHandState;
}

export interface ClientSimResult {
	/** The dealt bidding state (what `deal()` produced for this seed). */
	readonly deal: LandlordBiddingState;
	readonly steps: readonly ClientSimStep[];
	/** The terminal or stalled hand state after the last step. */
	readonly hand: LandlordHandState;
}

/**
 * Mirror of the table client's deterministic loop for client.test.ts: the
 * injected rng deals `createLandlordHand`, rival seats answer through
 * `suggestAction` on the client's pinned profiles, and seat 0 plays the
 * caller's script. Returns null when the script bails (scenario unavailable
 * for this seed) or any action is rejected, so a search simply tries the
 * next seed. The DOM test then replays `steps` one control event or bot
 * timer at a time, which reproduces this exact trace.
 */
export function simulateClientHand(
	/** A numeric seed for the shared LCG, or a ready-made RNG closure such as
	 *  `dealRngFor(...)` for a constructed deal. */
	seed: number | (() => number),
	seatZeroAction: (view: LandlordTurnView) => LandlordAction | null,
): ClientSimResult | null {
	let hand: LandlordHandState = createLandlordHand(
		typeof seed === 'number' ? makeRandom(seed) : seed,
	);
	const deal = hand;
	const steps: ClientSimStep[] = [];
	for (let guard = 0; guard < 400; guard += 1) {
		if (hand.phase !== 'bidding' && hand.phase !== 'playing') break;
		const seat: LandlordSeat =
			hand.phase === 'bidding' ? hand.turn : (hand.trick.turn as LandlordSeat);
		const view = viewFor(hand, seat);
		const action =
			seat === 0
				? seatZeroAction(view)
				: suggestAction(view, CLIENT_BOT_PROFILES[seat as Exclude<LandlordSeat, 0>]);
		if (action === null) return null;
		const applied = applyAction(hand, seat, action);
		if (!applied.ok) return null;
		steps.push({ seat, action, before: hand });
		hand = applied.state;
	}
	return { deal, steps, hand };
}
