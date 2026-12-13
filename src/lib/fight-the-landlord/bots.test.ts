/**
 * Deterministic bot tests: exact minPlays against an independent partition
 * oracle, pinned bid thresholds and both tuning knobs, every ordered play
 * step (finish, farmer partner pass, threat/pressure, ordinary lead/follow),
 * bomb/rocket conservation, determinism, view immutability and frozen tuning.
 */

import { describe, expect, test } from 'bun:test';
import { checkAction } from './game';
import { LANDLORD_DECK, cardStrength, evaluateCombo, rankCountsOf } from './rules';
import { TUNING, minPlays, suggestAction } from './bots';
import type { LandlordProfileId, LandlordTuning } from './bots';
import type {
	LandlordAction,
	LandlordAllPassedView,
	LandlordBiddingView,
	LandlordCard,
	LandlordPlayingView,
	LandlordResultView,
	LandlordSeat,
	LandlordTrickLead,
	LandlordTurnView,
} from './types';

/** Canonical cards of a strength (3..14, 15 = 2, 16/17 = jokers). */
const of = (strength: number, count = 1): LandlordCard[] =>
	LANDLORD_DECK.filter((card) => cardStrength(card) === strength).slice(0, count);

/** Fixture hand from [strength, count] groups. */
const hand = (...groups: Array<[number] | [number, number]>): LandlordCard[] =>
	groups.flatMap(([strength, count]) => of(strength, count ?? 1));

const strengths = (cards: readonly LandlordCard[]): number[] => cards.map(cardStrength);

/** 15-slot rank-count vector from [index, count] pairs. */
const vector = (entries: Array<[number, number]>): number[] => {
	const counts = new Array<number>(15).fill(0);
	for (const [index, count] of entries) counts[index] = count;
	return counts;
};

/** Deterministic LCG so fixtures never depend on ambient randomness. */
const makeRandom = (seed: number): (() => number) => {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
};

interface PlayOptions {
	seat: LandlordSeat;
	landlordSeat?: LandlordSeat;
	hand: readonly LandlordCard[];
	remaining?: readonly number[];
	leadSeat?: number;
	leadCards?: readonly LandlordCard[];
	turn?: number;
	passes?: number;
}

/** Playing-phase decision view with an optional incumbent lead. */
const playView = (options: PlayOptions): LandlordPlayingView => {
	let lead: LandlordTrickLead | null = null;
	if (options.leadCards && options.leadCards.length > 0) {
		const play = evaluateCombo(options.leadCards);
		if (!play) throw new Error('fixture lead must classify as a combo');
		lead = { seat: options.leadSeat ?? 0, play };
	}
	const turn = options.turn ?? options.seat;
	// Consecutive passes before the acting seat: one fewer than its offset
	// after the lead, wrapping to 2 for the lead author (trick full circle).
	const passes = options.passes ?? (lead ? (((options.seat - lead.seat + 3) % 3) - 1 + 3) % 3 : 0);
	return {
		phase: 'playing',
		seat: options.seat,
		dealNumber: 1,
		hand: [...options.hand],
		remaining: [...(options.remaining ?? [17, 17, 17])],
		turn: turn as LandlordSeat,
		startingSeat: 0,
		landlordSeat: options.landlordSeat ?? 0,
		winningBid: 1,
		bidHistory: [],
		revealedKitty: [],
		trick: { seatCount: 3, turn, lead, passes, outSeat: null },
		bombCount: 0,
		landlordPlays: 0,
		farmerPlays: 0,
		multiplier: 1,
	};
};

/** Bidding-phase decision view for seat 0. */
const bidView = (cards: readonly LandlordCard[], highBid = 0): LandlordBiddingView => ({
	phase: 'bidding',
	seat: 0,
	dealNumber: 1,
	hand: [...cards],
	remaining: [cards.length, 17, 17],
	turn: 0,
	startingSeat: 0,
	highBid,
	highBidder: highBid > 0 ? 1 : null,
	bidHistory: [],
});

const expectPlay = (action: LandlordAction | null, expectedStrengths: number[]): void => {
	if (!action || action.type !== 'play') {
		throw new Error(`expected a play, got ${JSON.stringify(action)}`);
	}
	expect(strengths(action.cards)).toEqual(expectedStrengths);
};

const expectPass = (action: LandlordAction | null): void => {
	expect(action).toEqual({ type: 'pass' });
};

const expectBid = (action: LandlordAction | null, value: 0 | 1 | 2 | 3): void => {
	expect(action).toEqual({ type: 'bid', value });
};

/**
 * Independent partition oracle (memoized brute force): enumerate every
 * physical subset of the hand covering the lowest occupied rank, classify
 * each distinct rank-count vector with evaluateCombo, and take the exact
 * minimum. Candidate generation is independent of listCombos/minPlays; only
 * the shared classifier is reused.
 */
function oracleMinPlays(cards: readonly LandlordCard[], memo = new Map<string, number>()): number {
	if (cards.length === 0) return 0;
	const counts = rankCountsOf(cards);
	const key = counts.join(',');
	const cached = memo.get(key);
	if (cached !== undefined) return cached;
	const low = counts.findIndex((count) => count > 0);
	let best = Number.POSITIVE_INFINITY;
	const seenVectors = new Set<string>();
	for (let mask = 1; mask < 1 << cards.length; mask += 1) {
		const subset: LandlordCard[] = [];
		const subsetCounts = new Array<number>(counts.length).fill(0);
		const residual: LandlordCard[] = [];
		for (let i = 0; i < cards.length; i += 1) {
			if (mask & (1 << i)) {
				subset.push(cards[i]);
				subsetCounts[cardStrength(cards[i]) - 3] += 1;
			} else {
				residual.push(cards[i]);
			}
		}
		if (subsetCounts[low] === 0) continue;
		const vectorKey = subsetCounts.join(',');
		if (seenVectors.has(vectorKey)) continue;
		seenVectors.add(vectorKey);
		if (!evaluateCombo(subset)) continue;
		best = Math.min(best, 1 + oracleMinPlays(residual, memo));
	}
	if (!Number.isFinite(best)) throw new Error('oracle found no partition');
	memo.set(key, best);
	return best;
}

describe('minPlays (exact rank-count decomposition)', () => {
	test('empty hand costs 0 and a single card costs 1', () => {
		expect(minPlays(vector([]))).toBe(0);
		expect(minPlays(vector([[0, 1]]))).toBe(1);
		expect(minPlays(vector([[14, 1]]))).toBe(1);
	});

	test('greedy counterexample: 3 4 5 6 777 888 99 costs exactly 2', () => {
		expect(
			minPlays(
				vector([
					[0, 1],
					[1, 1],
					[2, 1],
					[3, 1],
					[4, 3],
					[5, 3],
					[6, 2],
				]),
			),
		).toBe(2);
	});

	test('bombs-only partition and wing-heavy quad hands', () => {
		expect(
			minPlays(
				vector([
					[0, 4],
					[1, 4],
				]),
			),
		).toBe(2); // two quads never need more than two plays
		expect(
			minPlays(
				vector([
					[0, 4],
					[1, 1],
					[2, 1],
				]),
			),
		).toBe(1); // quad as four-two-singles
		expect(
			minPlays(
				vector([
					[0, 4],
					[1, 4],
					[2, 4],
					[3, 1],
				]),
			),
		).toBe(3);
		expect(
			minPlays(
				vector([
					[0, 2],
					[1, 2],
					[2, 2],
					[3, 2],
					[4, 2],
				]),
			),
		).toBe(1); // pair-run
	});

	test('rejects malformed rank-count vectors', () => {
		expect(() => minPlays([1, 2, 3])).toThrow(RangeError);
		expect(() => minPlays(vector([[0, 5]]))).toThrow(RangeError);
		expect(() => minPlays(vector([[13, 2]]))).toThrow(RangeError);
	});

	test('agrees with an independent partition oracle on fixed small hands', () => {
		const memo = new Map<string, number>();
		const fixtures: readonly LandlordCard[][] = [
			hand([3, 2], [4, 2], [5, 2], [6, 2], [7, 2]),
			hand([3, 4], [4, 4]),
			hand([3, 4], [4]),
			hand([3, 4], [4, 4], [5, 4], [6]),
			hand([3, 3], [4], [5], [6], [7], [8], [9]),
			hand([13], [14]),
			hand([3, 3], [7, 3], [8, 3], [9, 2]),
		];
		for (const cards of fixtures) {
			const label = JSON.stringify(strengths(cards));
			const exact = minPlays(rankCountsOf(cards));
			if (exact !== oracleMinPlays(cards, memo)) {
				throw new Error(`oracle mismatch for ${label}: ${exact}`);
			}
			expect(exact).toBe(oracleMinPlays(cards, memo));
		}
	});

	test('agrees with the oracle on seeded random small hands', () => {
		const random = makeRandom(20261212);
		const memo = new Map<string, number>();
		for (let sample = 0; sample < 36; sample += 1) {
			const size = 4 + (sample % 6); // 4..9 cards
			const deck = [...LANDLORD_DECK];
			for (let i = deck.length - 1; i > 0; i -= 1) {
				const swap = Math.floor(random() * (i + 1));
				[deck[i], deck[swap]] = [deck[swap], deck[i]];
			}
			const cards = deck.slice(0, size);
			expect(minPlays(rankCountsOf(cards))).toBe(oracleMinPlays(cards, memo));
		}
	});
});

describe('bidding', () => {
	const ALL: readonly LandlordProfileId[] = Object.keys(TUNING) as LandlordProfileId[];

	test('threshold sweep: 3/5/9/13 scores map to bids 0/1/2/3 for Shark', () => {
		expectBid(suggestAction(bidView(hand([3])), 'tight-aggressive'), 0); // score 3
		expectBid(suggestAction(bidView(hand([15])), 'tight-aggressive'), 1); // score 5
		expectBid(suggestAction(bidView(hand([16], [14, 3])), 'tight-aggressive'), 2); // score 9
		expectBid(suggestAction(bidView(hand([17], [16], [14])), 'tight-aggressive'), 3); // 13
		expectBid(suggestAction(bidView(hand([17], [16], [15])), 'tight-aggressive'), 3); // 14
	});

	test('bidBias moves targets at the 5 and 13 boundaries, ceiling never applies', () => {
		// Single 2: score 5 -> Shark/Hint/Maniac bid 1; Rock/Station (bias -1, score 4) bid 0.
		const single2 = bidView(hand([15]));
		expectBid(suggestAction(single2, 'tight-aggressive'), 1);
		expectBid(suggestAction(single2, 'hint'), 1);
		expectBid(suggestAction(single2, 'loose-aggressive'), 1);
		expectBid(suggestAction(single2, 'tight-passive'), 0);
		expectBid(suggestAction(single2, 'loose-passive'), 0);
		// Rocket pair: score 12 -> Maniac (+1 = 13) bids 3, everyone else 2.
		const rocket = bidView(hand([17], [16]));
		expectBid(suggestAction(rocket, 'loose-aggressive'), 3);
		expectBid(suggestAction(rocket, 'tight-aggressive'), 2);
		expectBid(suggestAction(rocket, 'hint'), 2);
		// Equal bias profiles with different ceilings bid identically: bidding is
		// ceiling-free. Rock (12) and Station (14) differ only in followCeiling.
		for (const cards of [hand([15]), hand([17], [16]), hand([17], [16], [15])]) {
			expect(suggestAction(bidView(cards), 'tight-passive')).toEqual(
				suggestAction(bidView(cards), 'loose-passive'),
			);
		}
	});

	test('weak hands never raise merely to avoid a redeal', () => {
		expectBid(suggestAction(bidView(hand([3])), 'hint'), 0);
		expectBid(suggestAction(bidView(hand([3]), 1), 'hint'), 0);
		expectBid(suggestAction(bidView(hand([15]), 2), 'hint'), 0); // target 1 <= high bid
	});

	test('strong hands bid 3 over an existing high bid', () => {
		expectBid(suggestAction(bidView(hand([17], [16], [15]), 2), 'hint'), 3);
	});

	test('every profile returns a legal bid', () => {
		const views = [
			bidView(hand([3])),
			bidView(hand([15])),
			bidView(hand([15]), 2),
			bidView(hand([17], [16], [15]), 2),
		];
		for (const profile of ALL) {
			for (const view of views) {
				const action = suggestAction(view, profile);
				expect(action).not.toBeNull();
				expect(checkAction(view, action as LandlordAction).ok).toBe(true);
			}
		}
	});
});

describe('ordered play policy', () => {
	test('1: finishing lead plays immediately', () => {
		expectPlay(
			suggestAction(playView({ seat: 0, hand: hand([7, 2]), remaining: [2, 17, 17] }), 'hint'),
			[7, 7],
		);
	});

	test('1: finishing overrides the partner rule via a rocket', () => {
		const view = playView({
			seat: 2,
			hand: hand([16], [17]),
			remaining: [17, 17, 2],
			leadSeat: 1,
			leadCards: hand([5, 2]),
		});
		expectPlay(suggestAction(view, 'hint'), [16, 17]);
	});

	test('1: finishing via a bomb against the landlord', () => {
		const view = playView({
			seat: 1,
			hand: hand([3, 4]),
			remaining: [17, 4, 17],
			leadSeat: 0,
			leadCards: hand([4, 2]),
		});
		expectPlay(suggestAction(view, 'hint'), [3, 3, 3, 3]);
	});

	test('1: finishing beats any threat logic', () => {
		const view = playView({ seat: 0, hand: hand([5]), remaining: [1, 1, 17] });
		expectPlay(suggestAction(view, 'hint'), [5]);
	});

	test('2: farmer passes a partner lead in both seat positions', () => {
		const second = playView({
			seat: 2,
			hand: hand([7], [8]),
			remaining: [17, 17, 2],
			leadSeat: 1,
			leadCards: hand([4]),
		});
		expectPass(suggestAction(second, 'hint'));
		const first = playView({
			seat: 1,
			hand: hand([8, 2], [5]),
			remaining: [17, 3, 17],
			leadSeat: 2,
			leadCards: hand([6, 2]),
		});
		expectPass(suggestAction(first, 'hint'));
	});

	test('2: partner pass even with the landlord at one card and a bomb in hand', () => {
		const view = playView({
			seat: 2,
			hand: hand([3, 4], [9]),
			remaining: [1, 17, 5],
			leadSeat: 1,
			leadCards: hand([4]),
		});
		expectPass(suggestAction(view, 'hint'));
	});

	test('3: pinned threat fixture - landlord bombs a non-lead threatened farmer', () => {
		// Landlord holds 3333+4; Farmer A leads AA with 10 cards left while
		// Farmer B holds 1 card. The bomb interrupts even though Farmer A led.
		const threat = playView({
			seat: 0,
			hand: hand([3, 4], [4]),
			remaining: [5, 10, 1],
			leadSeat: 1,
			leadCards: hand([14, 2]),
		});
		expectPlay(suggestAction(threat, 'hint'), [3, 3, 3, 3]);
		// Same view with Farmer B at 3 cards: no threat, no ordinary follow -> pass.
		const calm = playView({
			seat: 0,
			hand: hand([3, 4], [4]),
			remaining: [5, 10, 3],
			leadSeat: 1,
			leadCards: hand([14, 2]),
		});
		expectPass(suggestAction(calm, 'hint'));
	});

	test('3: threat override works for both farmer positions around the landlord', () => {
		const farmerBFirst = playView({
			seat: 0,
			hand: hand([3, 4], [4]),
			remaining: [5, 1, 10],
			leadSeat: 2,
			leadCards: hand([14, 2]),
		});
		expectPlay(suggestAction(farmerBFirst, 'hint'), [3, 3, 3, 3]);
		const landlordElsewhere = playView({
			seat: 1,
			landlordSeat: 1,
			hand: hand([3, 4], [4]),
			remaining: [1, 5, 10],
			leadSeat: 2,
			leadCards: hand([14, 2]),
		});
		expectPlay(suggestAction(landlordElsewhere, 'hint'), [3, 3, 3, 3]);
	});

	test('3: farmer bombs an enemy landlord lead under threat', () => {
		const view = playView({
			seat: 2,
			hand: hand([3, 4], [5, 2]),
			remaining: [2, 17, 6],
			leadSeat: 0,
			leadCards: hand([8, 2]),
		});
		expectPlay(suggestAction(view, 'hint'), [3, 3, 3, 3]);
	});

	test('3: farmer immediately after the landlord beats strongly; bombs need a real threat', () => {
		const pressure = playView({
			seat: 1,
			hand: hand([6, 2], [8, 2]),
			remaining: [4, 4, 17],
			leadSeat: 0,
			leadCards: hand([4, 2]),
		});
		expectPlay(suggestAction(pressure, 'hint'), [8, 8]);
		// Pressure alone never buys a bomb: no threat, no ordinary beat -> pass.
		const bombOnlyNoThreat = playView({
			seat: 1,
			hand: hand([3, 4], [5, 2]),
			remaining: [10, 6, 17],
			leadSeat: 0,
			leadCards: hand([8, 2]),
		});
		expectPass(suggestAction(bombOnlyNoThreat, 'hint'));
		// With the landlord short on cards the threat gate governs even here.
		const bombOnlyThreat = playView({
			seat: 1,
			hand: hand([3, 4], [5, 2]),
			remaining: [2, 6, 17],
			leadSeat: 0,
			leadCards: hand([8, 2]),
		});
		expectPlay(suggestAction(bombOnlyThreat, 'hint'), [3, 3, 3, 3]);
	});

	test('3: pressure preserves a held rocket and an intact bomb', () => {
		// Landlord leads a single 3; the next farmer holds both jokers + 5 + 9.
		// Either joker would consume part of the rocket: play 9 instead.
		const rocket = playView({
			seat: 1,
			hand: hand([16], [17], [5], [9]),
			remaining: [16, 4, 17],
			leadSeat: 0,
			leadCards: hand([3]),
		});
		expectPlay(suggestAction(rocket, 'hint'), [9]);
		// Landlord leads a single 3; the next farmer holds 2222 + 5 + 9. A lone
		// 2 would shatter the intact bomb: play 9 instead.
		const bomb = playView({
			seat: 1,
			hand: hand([15, 4], [5], [9]),
			remaining: [16, 6, 17],
			leadSeat: 0,
			leadCards: hand([3]),
		});
		expectPlay(suggestAction(bomb, 'hint'), [9]);
	});

	test('3: pressure passes rather than shattering a held rocket', () => {
		// Landlord leads a single K; the next farmer holds both jokers + pair
		// 3s. Only a joker beats K and either would break the rocket -> pass.
		const view = playView({
			seat: 1,
			hand: hand([16], [17], [3, 2]),
			remaining: [16, 4, 17],
			leadSeat: 0,
			leadCards: hand([13]),
		});
		expectPass(suggestAction(view, 'hint'));
	});

	test('3: seat further from the landlord follows cheapest under no threat', () => {
		const view = playView({
			seat: 2,
			hand: hand([6, 2], [8, 2]),
			remaining: [4, 17, 4],
			leadSeat: 0,
			leadCards: hand([4, 2]),
		});
		expectPlay(suggestAction(view, 'hint'), [6, 6]);
	});

	test('3: threat follow prefers a strong ordinary follow over any bomb', () => {
		const view = playView({
			seat: 2,
			hand: hand([3, 4], [6, 2]),
			remaining: [1, 17, 6],
			leadSeat: 0,
			leadCards: hand([4, 2]),
		});
		expectPlay(suggestAction(view, 'hint'), [6, 6]);
	});

	test('3: cheapest winning override is the lowest bomb, then the rocket', () => {
		const twoBombs = playView({
			seat: 0,
			hand: hand([3, 4], [4, 4], [5]),
			remaining: [9, 10, 1],
			leadSeat: 1,
			leadCards: hand([14, 2]),
		});
		expectPlay(suggestAction(twoBombs, 'hint'), [3, 3, 3, 3]);
		const rocketOnly = playView({
			seat: 0,
			hand: hand([3], [16], [17]),
			remaining: [3, 10, 1],
			leadSeat: 1,
			leadCards: hand([14, 2]),
		});
		expectPlay(suggestAction(rocketOnly, 'hint'), [16, 17]);
	});

	test('3: pass when a threatened enemy leads and nothing legal exists', () => {
		const view = playView({
			seat: 0,
			hand: hand([3, 2], [4]),
			remaining: [3, 10, 1],
			leadSeat: 1,
			leadCards: hand([14, 2]),
		});
		expectPass(suggestAction(view, 'hint'));
	});

	test('3: threat lead prefers a partition-preserving combo bigger than the threat', () => {
		const view = playView({
			seat: 0,
			hand: hand([5, 3], [7, 2], [9, 3]),
			remaining: [8, 2, 10],
		});
		expectPlay(suggestAction(view, 'hint'), [7, 7, 9, 9, 9]);
	});

	test('3: threat count uses the maximum remaining count among threatened enemies', () => {
		// Enemies hold 1 and 2 cards; threatCount = 2 so pairs do not qualify.
		const view = playView({ seat: 0, hand: hand([5, 2], [7, 2], [9]), remaining: [5, 1, 2] });
		expectPlay(suggestAction(view, 'hint'), [9]);
	});

	test('3: threat lead falls back to the strongest ordinary combo', () => {
		const view = playView({ seat: 0, hand: hand([5, 2], [7, 2], [9, 2]), remaining: [6, 2, 9] });
		expectPlay(suggestAction(view, 'hint'), [9, 9]);
	});

	test('3: threat lead keeps an intact bomb on an equal-cost tie', () => {
		// 333 444 5555 6 7 vs a 2-card enemy: 444 555 6 7 and 333 444 6 7 both
		// leave a residual costing 1, but only the latter keeps 5555 intact.
		const view = playView({
			seat: 0,
			hand: hand([3, 3], [4, 3], [5, 4], [6], [7]),
			remaining: [12, 2, 17],
		});
		expectPlay(suggestAction(view, 'hint'), [3, 3, 3, 4, 4, 4, 6, 7]);
	});

	test('4: free lead prefers the exact partition-preserving straight (greedy counterexample)', () => {
		const view = playView({
			seat: 0,
			hand: hand([3], [4], [5], [6], [7, 3], [8, 3], [9, 2]),
			remaining: [12, 17, 17],
		});
		expectPlay(suggestAction(view, 'hint'), [3, 4, 5, 6, 7, 8]);
	});

	test('4: quad-only hand leads the pair leaving the other bomb intact, never a bare bomb', () => {
		// 3333 + 4444 (minPlays 2): the four-two 3333+44 touches both bombs.
		// Pair 33 still partitions in two plays (4444+33 next) while leaving
		// 4444 intact, so fewest bombs spent must outweigh the bigger lead.
		// Residual cost stays minimal and no gratuitous standalone bomb is led.
		const view = playView({ seat: 0, hand: hand([3, 4], [4, 4]), remaining: [8, 17, 17] });
		expectPlay(suggestAction(view, 'hint'), [3, 3]);
	});

	test('4: rocket hand breaks only one bomb, never the rocket itself', () => {
		// 3333 4444 BJ RJ (minPlays 2): 3333+4+BJ breaks both bombs, while
		// 3333+BJ+RJ breaks one bomb but spends both jokers. Triple-single
		// 333+BJ breaks only the 3s bomb (4444 stays intact; residual
		// 4444+3+RJ) with a single joker, so bombs-then-control must win.
		const view = playView({
			seat: 0,
			hand: hand([3, 4], [4, 4], [16], [17]),
			remaining: [10, 17, 17],
		});
		expectPlay(suggestAction(view, 'hint'), [3, 3, 3, 16]);
	});

	test('4: a fully absorbed quad is not spent as four-two wings', () => {
		// 3333+4+5 consumes the quad whole, which spends the bomb just as
		// surely as shattering it. Single 4 keeps the partition at two
		// plays (3333+5+6) with 3333 intact.
		const view = playView({ seat: 0, hand: hand([3, 4], [4], [5], [6]), remaining: [7, 17, 17] });
		expectPlay(suggestAction(view, 'hint'), [4]);
	});

	test('4: whole-quad four-two does not outrank a safe preserving lead', () => {
		// 3333 6 8 10 Q AA: leading 3333+6+8 spends the bomb whole on the
		// first lead. The AA pair preserves the partition (residual cost 3)
		// with 3333 intact, so it must win over the larger four-two.
		const view = playView({
			seat: 0,
			hand: hand([3, 4], [6], [8], [10], [12], [14, 2]),
			remaining: [10, 17, 17],
		});
		expectPlay(suggestAction(view, 'hint'), [14, 14]);
	});

	test('4: free lead preserves an intact bomb over a larger breaking lead', () => {
		// 3333 + 5 (minPlays 2): single 5 leaves the bomb intact while
		// triple-single 333+5 breaks it with a larger count (4 > 1), so the
		// intact-bomb preference must outweigh the bigger lead. Without
		// breaksBomb the bot would pick 333+5 here.
		const view = playView({ seat: 0, hand: hand([3, 4], [5]), remaining: [5, 17, 17] });
		expectPlay(suggestAction(view, 'hint'), [5]);
	});

	test('5: follow preserves an intact bomb over a cheaper breaking beat', () => {
		// 5555 + 7 following a single 4 (tight-aggressive ceiling 15): both
		// singles keep the partition at two plays, but single 5 breaks the
		// held bomb while single 7 leaves 5555 intact, so conservation must
		// outweigh the cheaper core. Without breaksBomb the bot would pick
		// the 5 here.
		const view = playView({
			seat: 2,
			hand: hand([5, 4], [7]),
			remaining: [17, 12, 5],
			leadSeat: 0,
			leadCards: hand([4]),
		});
		expectPlay(suggestAction(view, 'tight-aggressive'), [7]);
	});

	test('4: 2s and jokers are conserved when a control-free lead exists', () => {
		const withTwo = playView({
			seat: 0,
			hand: hand([15], [5, 3], [7, 2], [9, 3]),
			remaining: [9, 12, 13],
		});
		expectPlay(suggestAction(withTwo, 'hint'), [5, 5, 5, 7, 7]);
		const withJoker = playView({ seat: 0, hand: hand([17], [5, 2]), remaining: [3, 17, 17] });
		expectPlay(suggestAction(withJoker, 'hint'), [5, 5]);
	});

	test('5: follow keeps the partition intact instead of the tempting cheap card', () => {
		// Straight + K: following low breaks the straight; the K keeps it.
		const view = playView({
			seat: 2,
			hand: hand([5], [6], [7], [8], [9], [13]),
			remaining: [10, 12, 6],
			leadSeat: 0,
			leadCards: hand([4]),
		});
		expectPlay(suggestAction(view, 'tight-aggressive'), [13]);
	});

	test('5: the follow ceiling gates ordinary beats independently', () => {
		const view = playView({
			seat: 2,
			hand: hand([14], [4]),
			remaining: [10, 17, 2],
			leadSeat: 0,
			leadCards: hand([13]),
		});
		expectPlay(suggestAction(view, 'tight-aggressive'), [14]); // ceiling 15 allows the ace
		expectPass(suggestAction(view, 'tight-passive')); // ceiling 12 forbids it
		const straight = playView({
			seat: 2,
			hand: hand([5], [6], [7], [8], [9], [13]),
			remaining: [10, 12, 6],
			leadSeat: 0,
			leadCards: hand([4]),
		});
		expectPass(suggestAction(straight, 'tight-passive')); // K above ceiling, rest non-preserving
	});

	test('5: control cards are conserved when a cheap preserving follow exists', () => {
		const view = playView({
			seat: 2,
			hand: hand([5], [7], [15]),
			remaining: [3, 17, 3],
			leadSeat: 0,
			leadCards: hand([3]),
		});
		expectPlay(suggestAction(view, 'hint'), [5]);
	});

	test('5: cheapest qualifying core wins among preserving follows', () => {
		const view = playView({
			seat: 2,
			hand: hand([5, 2], [7], [9]),
			remaining: [17, 17, 4],
			leadSeat: 0,
			leadCards: hand([3]),
		});
		expectPlay(suggestAction(view, 'hint'), [7]);
	});

	test('5: weak non-preserving options pass and bombs stay conserved', () => {
		const view = playView({
			seat: 2,
			hand: hand([3, 4], [5], [6]),
			remaining: [10, 17, 6],
			leadSeat: 0,
			leadCards: hand([4]),
		});
		expectPass(suggestAction(view, 'hint'));
	});

	test('5: pressure bypasses the ceiling; the second farmer stays quiet or cheapest', () => {
		const options = { hand: hand([13, 2], [15, 2]), leadSeat: 0, leadCards: hand([11, 2]) };
		const pressure = playView({ seat: 1, remaining: [4, 4, 17], ...options });
		expectPlay(suggestAction(pressure, 'tight-passive'), [13, 13]); // ceiling 12 bypassed; non-control KK preferred over control 22s
		const quiet = playView({ seat: 2, remaining: [4, 17, 4], ...options });
		expectPass(suggestAction(quiet, 'tight-passive')); // both pairs above ceiling 12
		expectPlay(suggestAction(quiet, 'tight-aggressive'), [13, 13]); // Shark: cheapest preserving
	});

	test('following with nothing legal passes', () => {
		const view = playView({
			seat: 2,
			hand: hand([3], [4]),
			remaining: [10, 17, 2],
			leadSeat: 0,
			leadCards: hand([15]),
		});
		expectPass(suggestAction(view, 'hint'));
	});
});

describe('determinism, safety and legality', () => {
	test('repeated Hint calls on an identical view are deterministic', () => {
		const view = playView({
			seat: 0,
			hand: hand([3], [4], [5], [6], [7, 3], [8, 3], [9, 2]),
			remaining: [12, 17, 17],
		});
		const first = suggestAction(view, 'hint');
		expect(first).not.toBeNull();
		for (let i = 0; i < 5; i += 1) {
			expect(suggestAction(view, 'hint')).toEqual(first);
		}
	});

	test('suggestAction never mutates the passed view', () => {
		const lead = playView({
			seat: 0,
			hand: hand([15], [5, 3], [7, 2], [9, 3]),
			remaining: [9, 12, 13],
		});
		const follow = playView({
			seat: 2,
			hand: hand([5, 2], [7], [9]),
			remaining: [17, 17, 4],
			leadSeat: 0,
			leadCards: hand([3]),
		});
		const bidding = bidView(hand([15]), 2);
		for (const view of [lead, follow, bidding]) {
			const snapshot = JSON.stringify(view);
			suggestAction(view, 'hint');
			suggestAction(view, 'loose-passive');
			expect(JSON.stringify(view)).toBe(snapshot);
		}
	});

	test('TUNING is deep-frozen and resists mutation', () => {
		expect(Object.isFrozen(TUNING)).toBe(true);
		for (const profile of Object.values(TUNING)) expect(Object.isFrozen(profile)).toBe(true);
		expect(() => {
			(TUNING.hint as { bidBias: number }).bidBias = 9;
		}).toThrow();
		expect(() => {
			(TUNING as Record<string, unknown>).extra = true;
		}).toThrow();
		expect(TUNING.hint.bidBias).toBe(0);
	});

	test('pinned tuning values match the design', () => {
		const expected: Record<LandlordProfileId, LandlordTuning> = {
			'tight-aggressive': { bidBias: 0, followCeiling: 15 },
			'loose-aggressive': { bidBias: 1, followCeiling: 17 },
			'tight-passive': { bidBias: -1, followCeiling: 12 },
			'loose-passive': { bidBias: -1, followCeiling: 14 },
			hint: { bidBias: 0, followCeiling: 15 },
		};
		expect(TUNING).toEqual(expected);
	});

	test('returns null for inactive and terminal views', () => {
		const cards = hand([3], [4], [5]);
		const bidding = bidView(cards);
		expect(suggestAction({ ...bidding, turn: 1 }, 'hint')).toBeNull();
		expect(suggestAction(playView({ seat: 0, hand: cards, turn: 1 }), 'hint')).toBeNull();
		const allPassed: LandlordAllPassedView = {
			phase: 'all-passed',
			seat: 0,
			dealNumber: 1,
			hand: [...cards],
			remaining: [3, 17, 17],
			startingSeat: 0,
			bidHistory: [],
			turn: null,
		};
		expect(suggestAction(allPassed, 'hint')).toBeNull();
		const playing = playView({ seat: 0, hand: cards });
		const result: LandlordResultView = {
			...playing,
			phase: 'result',
			turn: null,
			result: {
				landlordSeat: 0,
				outSeat: 1,
				winningSide: 'landlord',
				remaining: [0, 3, 17],
				winningBid: 3,
				bombCount: 0,
				springKind: 'none',
				finalMultiplier: 3,
				deltas: [6, -3, -3],
			},
		};
		expect(suggestAction(result, 'hint')).toBeNull();
	});

	test('rejects unknown or prototype-key profileId even on inactive views', () => {
		const active = bidView(hand([15]));
		const inactive: LandlordTurnView = { ...active, turn: 1 };
		for (const bad of ['unknown', 'constructor', 'toString', '__proto__', '']) {
			expect(() => suggestAction(active, bad as LandlordProfileId)).toThrow(RangeError);
			expect(() => suggestAction(inactive, bad as LandlordProfileId)).toThrow(RangeError);
		}
	});

	test('every profile produces a legal action on scripted views', () => {
		const profiles = Object.keys(TUNING) as LandlordProfileId[];
		const views: readonly LandlordTurnView[] = [
			playView({ seat: 0, hand: hand([15], [5, 3], [7, 2], [9, 3]), remaining: [9, 12, 13] }),
			playView({
				seat: 1,
				hand: hand([5, 2], [7], [9]),
				remaining: [17, 4, 17],
				leadSeat: 0,
				leadCards: hand([3]),
			}),
			playView({
				seat: 1,
				hand: hand([6, 2], [8, 2]),
				remaining: [4, 4, 17],
				leadSeat: 0,
				leadCards: hand([4, 2]),
			}),
			playView({
				seat: 2,
				hand: hand([5, 2], [7], [9]),
				remaining: [17, 17, 4],
				leadSeat: 0,
				leadCards: hand([3]),
			}),
			bidView(hand([15])),
			bidView(hand([17], [16], [15]), 2),
		];
		for (const profile of profiles) {
			for (const view of views) {
				const action = suggestAction(view, profile);
				expect(action).not.toBeNull();
				expect(checkAction(view, action as LandlordAction).ok).toBe(true);
			}
		}
	});

	test('wing-heavy 20-card decision completes with logged latency', () => {
		const cards = hand([3, 4], [4, 4], [5, 4], [6], [7, 3], [15], [14], [16], [17]);
		expect(cards).toHaveLength(20);
		const view = playView({ seat: 0, hand: cards, remaining: [20, 17, 17] });
		const started = performance.now();
		const action = suggestAction(view, 'hint');
		const elapsed = performance.now() - started;
		expect(action?.type).toBe('play');
		console.warn(`wing-heavy 20-card suggestAction: ${elapsed.toFixed(1)}ms`);
	});
});
