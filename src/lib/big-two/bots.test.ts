import { describe, expect, test } from 'bun:test';
import { createShuffledDeck, type Card, type Rank } from '../cards';
import { checkAction } from './game';
import { listCombos, compareCards, evaluateCombo } from './rules';
import { computeMinPlays, decompose, suggestAction, TUNING } from './bots';
import type { BigTwoAction, BigTwoTurnView } from './types';

const d = (rank: Rank) => ({ rank, suit: 'diamonds' }) as Card;
const c = (rank: Rank) => ({ rank, suit: 'clubs' }) as Card;
const h = (rank: Rank) => ({ rank, suit: 'hearts' }) as Card;
const s = (rank: Rank) => ({ rank, suit: 'spades' }) as Card;

function sameCard(a: Card, b: Card): boolean {
	return a.rank === b.rank && a.suit === b.suit;
}

/**
 * A decision view for seat 0: free lead unless lead cards are given (played by
 * seat 1), with overridable public opponent counts and first-play flag.
 */
function seatView(
	hand: readonly Card[],
	options: {
		lead?: readonly Card[];
		oppCounts?: readonly [number, number, number];
		firstPlay?: boolean;
	} = {},
): BigTwoTurnView {
	// Default opponent counts: seat 1 already spent its lead cards, seats 2–3
	// still hold full hands.
	const [seat1, seat2, seat3] = options.oppCounts ?? [13 - (options.lead?.length ?? 0), 13, 13];
	const lead = options.lead ? { seat: 1, play: evaluateCombo(options.lead) } : null;
	return {
		seat: 0,
		hand,
		remaining: [hand.length, seat1, seat2, seat3],
		firstPlay: options.firstPlay ?? false,
		// With a lead (seat 1, turn 0) seats 2–3 passed: exactly two passes; a
		// null lead (free lead) always has zero passes.
		trick: { seatCount: 4, turn: 0, lead, passes: options.lead ? 2 : 0, outSeat: null },
	};
}

/** Assert a suggested play equals the expected card set (canonical order). */
function expectPlay(action: BigTwoAction | null, expected: readonly Card[]): void {
	expect(action).toEqual({ type: 'play', cards: [...expected].sort(compareCards) });
}

/** Production minimum-play memo, read at the full-hand mask. */
function minPlaysOf(hand: readonly Card[]): number {
	return computeMinPlays(listCombos(hand), hand.length).get((1 << hand.length) - 1)!;
}

/** Assert groups cover every hand card exactly once — disjoint, nothing dropped. */
function expectExactCover(
	groups: readonly { readonly cards: readonly Card[] }[],
	hand: readonly Card[],
): void {
	const played = groups.flatMap((group) => [...group.cards]);
	expect(played.length).toBe(hand.length);
	expect(new Set(played.map((card) => `${card.rank}-${card.suit}`)).size).toBe(hand.length);
	for (const card of hand) {
		expect(played.some((used) => sameCard(used, card))).toBe(true);
	}
}

/**
 * Independent brute-force oracle: enumerate EVERY set partition of the hand
 * (Bell(7) = 877 for the largest hands used here) and keep the smallest
 * number of groups over partitions whose groups are all valid. Group
 * validity is test-local and shares no code with the production path:
 * 1/2/3-card groups by rank equality, five-card groups via evaluateCombo in
 * a try/catch. Neither listCombos nor computeMinPlays is called.
 */
function oracleMinPlays(hand: readonly Card[]): number {
	const cards = [...hand].sort(compareCards);
	const groups: Card[][] = [];
	let best = Number.POSITIVE_INFINITY;
	const isValidGroup = (group: readonly Card[]): boolean => {
		if (group.length === 5) {
			try {
				evaluateCombo(group);
				return true;
			} catch {
				return false;
			}
		}
		return (
			(group.length === 1 || group.length === 2 || group.length === 3) &&
			group.every((card) => card.rank === group[0]!.rank)
		);
	};
	const enumerate = (index: number): void => {
		if (index === cards.length) {
			if (groups.every(isValidGroup)) best = Math.min(best, groups.length);
			return;
		}
		// Each card joins an existing group or starts a new one; every group is
		// non-empty by construction, so each set partition is visited exactly once.
		for (const group of groups) {
			group.push(cards[index]!);
			enumerate(index + 1);
			group.pop();
		}
		groups.push([cards[index]!]);
		enumerate(index + 1);
		groups.pop();
	};
	enumerate(0);
	return best;
}

/** Naive greedy: always play the strongest largest-count combo (stable order tail). */
function greedyPlayCount(hand: readonly Card[]): number {
	let remaining = [...hand].sort(compareCards);
	let plays = 0;
	while (remaining.length > 0) {
		const combos = listCombos(remaining);
		const chosen = combos[combos.length - 1]!;
		plays += 1;
		remaining = remaining.filter((card) => !chosen.cards.some((played) => sameCard(played, card)));
	}
	return plays;
}

/** Test-local mulberry32, the seeded pattern from slots' ReelManager tests. */
function mulberry32(seed: number): () => number {
	let a = seed;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe('TUNING', () => {
	test('pins the five profile tunings', () => {
		expect(TUNING).toEqual({
			'tight-aggressive': { holdControl: 1, followCeiling: 14 },
			'loose-aggressive': { holdControl: 0, followCeiling: 14 },
			'tight-passive': { holdControl: 1, followCeiling: 10 },
			'loose-passive': { holdControl: 1, followCeiling: 12 },
			hint: { holdControl: 1, followCeiling: 14 },
		});
	});

	test('TUNING and each record are frozen: mutations throw and cannot retune a bot', () => {
		expect(Object.isFrozen(TUNING)).toBe(true);
		for (const record of Object.values(TUNING)) expect(Object.isFrozen(record)).toBe(true);
		expect(() => {
			// @ts-expect-error the readonly TUNING type refuses direct retuning
			TUNING.hint.followCeiling = 2;
		}).toThrow();
		// The failed write left every profile at its pinned value.
		expect(TUNING.hint.followCeiling).toBe(14);
	});
});

describe('minimum-play cost', () => {
	test('matches an independent brute-force partition oracle on fixed hands', () => {
		const hands: readonly Card[][] = [
			// Quad of aces with a king kicker choice and a small pair.
			[s(14), h(14), d(14), c(14), s(13), c(3), d(3)],
			// Triple aces, triple 2s and a king: no five-card combo covers all seven
			// cards, so the optimum is three plays — e.g. the two triples plus the king.
			[s(14), h(14), d(14), c(2), h(2), d(2), s(13)],
			// Suited run: flush-or-straight choices with a leftover pair.
			[d(3), d(4), d(5), d(6), d(7), d(8), d(9)],
			// Quad plus a pair: quad+kicker collapses to one play only via a kicker.
			[s(5), h(5), d(5), c(5), s(9), h(9)],
			// Six-card flush with a leftover single.
			[h(3), h(5), h(7), h(9), h(11), h(13)],
			// A pair of 2s that is better kept together than broken.
			[s(2), h(2), c(3), d(3), c(4)],
		];
		for (const hand of hands) {
			expect(minPlaysOf(hand)).toBe(oracleMinPlays(hand));
		}
	});

	test('seeded random small hands match the oracle', () => {
		const sizes = [5, 6, 7];
		for (let seed = 1; seed <= 12; seed += 1) {
			const deck = createShuffledDeck(mulberry32(seed));
			const hand = deck.slice(0, sizes[seed % sizes.length]!);
			expect(minPlaysOf(hand)).toBe(oracleMinPlays(hand));
		}
	});

	test('the fixture is genuinely greedy-suboptimal', () => {
		const hand = [s(14), h(14), d(14), c(14), c(2), h(2), s(13)];
		// The greedy line spends a 2 as the quad's kicker and strands the king.
		expect(greedyPlayCount(hand)).toBe(3);
		expect(oracleMinPlays(hand)).toBe(2);
		expect(minPlaysOf(hand)).toBe(2);
	});

	test('rejects hand sizes over the 13-card mask budget before allocation', () => {
		expect(() => computeMinPlays([], 14)).toThrow(RangeError);
	});
});

describe('decompose', () => {
	test('splits the four-ace fixture into a pair then a five-card group', () => {
		const hand = [s(14), h(14), d(14), c(14), c(2), h(2), s(13)];
		const groups = decompose(listCombos(hand), hand.length);
		expect(groups.map((group) => group.combo.count)).toEqual([2, 5]);
		expect(groups[0]!.combo.category).toBe('pair');
		expect(groups[0]!.cards.every((card) => card.rank === 2)).toBe(true);
		expect(groups[1]!.combo.category).toBe('four-of-kind');
		expect(groups[1]!.cards.map((card) => card.rank)).toEqual([13, 14, 14, 14, 14]);
		expectExactCover(groups, hand);
	});

	test('overlapping suited-run combos resolve to one disjoint exact cover', () => {
		// Every straight, flush and straight flush in this run overlaps the
		// others; the optimal partition is still three disjoint groups, and the
		// engine returns exactly this partition in this order: the single 3♦,
		// then the single 4♦, then the straight flush 5♦–9♦.
		const hand = [d(3), d(4), d(5), d(6), d(7), d(8), d(9)];
		const groups = decompose(listCombos(hand), hand.length);
		expect(groups.length).toBe(minPlaysOf(hand));
		expect(groups.map((group) => group.combo.category)).toEqual([
			'single',
			'single',
			'straight-flush',
		]);
		expect(groups[0]!.cards).toEqual([d(3)]);
		expect(groups[1]!.cards).toEqual([d(4)]);
		expect(groups[2]!.cards).toEqual([d(5), d(6), d(7), d(8), d(9)]);
		const counts = groups.map((group) => group.combo.count);
		expect(counts).toEqual([...counts].sort((a, b) => a - b));
		expectExactCover(groups, hand);
	});

	test('an empty hand decomposes to no groups', () => {
		expect(decompose([], 0)).toEqual([]);
	});

	test('an unsatisfiable hand size throws RangeError', () => {
		expect(() => decompose([], 1)).toThrow(RangeError);
	});
});

describe('canonical ties and permutation independence', () => {
	test('strength ties resolve to the weakest canonical card IDs', () => {
		// Under a 2-card threat the eight hearts lead a flush; every candidate
		// ties on residual cost, count and key, so canonical IDs pick the lowest.
		const hand = [h(3), h(4), h(5), h(7), h(8), h(9), h(10), h(13)];
		expectPlay(suggestAction(seatView(hand, { oppCounts: [2, 13, 13] }), 'hint'), [
			h(3),
			h(4),
			h(5),
			h(7),
			h(8),
		]);
	});

	test('permuting the hand order does not change the suggestion', () => {
		const hand = [d(3), c(3), d(4), d(5), d(6), d(7), c(4)];
		const first = suggestAction(seatView(hand), 'hint');
		const reversed = suggestAction(seatView([...hand].reverse()), 'hint');
		const rotated = suggestAction(seatView([...hand.slice(4), ...hand.slice(0, 4)]), 'hint');
		expect(reversed).toEqual(first);
		expect(rotated).toEqual(first);
	});
});

describe('mandated 3♦ opener', () => {
	test('the first lead plays the largest legal combo containing 3♦', () => {
		const hand = [d(3), c(3), d(4), d(5), d(6), d(7), c(4)];
		expectPlay(suggestAction(seatView(hand, { firstPlay: true }), 'hint'), [
			// The plain 4♣ straight is the weakest equivalent of the 4♦ straight flush.
			d(3),
			c(4),
			d(5),
			d(6),
			d(7),
		]);
	});

	test('a five-card 3♦ opener beats smaller triples', () => {
		const hand = [d(3), c(3), h(3), s(9), h(9), d(9), s(2)];
		expectPlay(suggestAction(seatView(hand, { firstPlay: true }), 'tight-passive'), [
			d(3),
			c(3),
			h(3),
			d(9),
			h(9),
		]);
	});
});

describe('holdControl knob', () => {
	test('flipping only holdControl changes a lead with both preserving options', () => {
		const view = seatView([s(2), h(2), s(13), h(13)]);
		// Shark (holdControl 1) prefers the non-control pair of kings…
		expectPlay(suggestAction(view, 'tight-aggressive'), [h(13), s(13)]);
		// …while Maniac (holdControl 0) spends the control pair of 2s.
		expectPlay(suggestAction(view, 'loose-aggressive'), [h(2), s(2)]);
	});

	test('a forced lead with only control moves falls back to them, never pass', () => {
		// Straight flush plus quad kings over a queen: every card is load-bearing,
		// so the only partition-preserving moves are the two control five-card
		// plays, and the weaker quad+kicker wins for holdControl 0 and 1 alike.
		const view = seatView([d(3), d(4), d(5), d(6), d(7), s(13), h(13), d(13), c(13), s(12)]);
		const expected = [s(12), d(13), c(13), h(13), s(13)];
		expectPlay(suggestAction(view, 'tight-aggressive'), expected);
		expectPlay(suggestAction(view, 'loose-aggressive'), expected);
	});
});

describe('followCeiling knob', () => {
	test('a preserving non-control single J passes at ceiling 10 and plays at 14', () => {
		const view = seatView([s(11), s(4), h(4), d(4)], { lead: [d(9)] });
		expect(suggestAction(view, 'tight-passive')).toEqual({ type: 'pass' });
		expectPlay(suggestAction(view, 'hint'), [s(11)]);
	});

	test('Station plays a preserving non-control Q but passes a K at ceiling 12', () => {
		expectPlay(
			suggestAction(seatView([s(12), s(4), h(4), d(4)], { lead: [d(9)] }), 'loose-passive'),
			[s(12)],
		);
		expect(
			suggestAction(seatView([s(13), s(4), h(4), d(4)], { lead: [d(9)] }), 'loose-passive'),
		).toEqual({
			type: 'pass',
		});
	});

	test('Rock plays a preserving J-high non-control straight despite ceiling 10', () => {
		const view = seatView([s(7), d(8), h(9), c(10), s(11), h(3), d(3)], {
			lead: [d(3), c(4), h(5), s(6), d(7)],
		});
		expectPlay(suggestAction(view, 'tight-passive'), [s(7), d(8), h(9), c(10), s(11)]);
	});

	test('Rock plays a preserving J-high non-control flush despite ceiling 10', () => {
		const view = seatView([h(3), h(5), h(7), h(9), h(11), s(4), c(4)], {
			// A gapped diamond run is a plain flush lead, not a straight flush.
			lead: [d(3), d(4), d(5), d(6), d(8)],
		});
		expectPlay(suggestAction(view, 'tight-passive'), [h(3), h(5), h(7), h(9), h(11)]);
	});

	test('Hint follows preserving Ace singles, pairs, and triples', () => {
		expectPlay(suggestAction(seatView([d(14), s(4), h(4), d(4)], { lead: [s(13)] }), 'hint'), [
			d(14),
		]);
		expectPlay(
			// A low pair plus a lone 9 keeps the Ace pair partition-preserving.
			suggestAction(seatView([d(14), c(14), s(4), c(4), d(9)], { lead: [s(13), h(13)] }), 'hint'),
			[d(14), c(14)],
		);
		expectPlay(
			suggestAction(
				seatView([d(14), c(14), h(14), s(5), h(5), d(5)], { lead: [s(13), h(13), d(13)] }),
				'hint',
			),
			[d(14), c(14), h(14)],
		);
	});
});

describe('strong five-card incumbents', () => {
	test.each([
		{
			name: 'full house',
			lead: [s(14), h(14), d(14), s(13), h(13)],
			hand: [s(2), h(2), d(2), c(3), d(3), s(6)],
			expected: [d(3), c(3), d(2), h(2), s(2)],
		},
		{
			name: 'quad',
			lead: [s(9), h(9), d(9), c(9), h(6)],
			hand: [s(2), h(2), d(2), c(2), s(13), c(3), d(3)],
			expected: [s(13), d(2), c(2), h(2), s(2)],
		},
		{
			name: 'straight flush',
			lead: [s(3), s(4), s(5), s(6), s(7)],
			hand: [h(4), h(5), h(6), h(7), h(8), c(3), d(3)],
			expected: [h(4), h(5), h(6), h(7), h(8)],
		},
	])(
		'every holdControl profile beats a $name incumbent with a preserving control play',
		({ lead, hand, expected }) => {
			const view = seatView(hand, { lead });
			for (const profile of [
				'tight-aggressive',
				'tight-passive',
				'loose-passive',
				'hint',
			] as const) {
				expectPlay(suggestAction(view, profile), expected);
			}
		},
	);

	test('the same profiles hold a full house against a straight or a 2-flush lead', () => {
		const hand = [s(14), h(14), d(14), s(13), h(13), c(2)];
		// A plain straight is not a strong incumbent…
		const straight = seatView(hand, { lead: [d(3), c(4), h(5), s(6), d(7)] });
		// …and neither is a flush that merely contains a 2.
		const twoFlush = seatView(hand, { lead: [d(2), d(4), d(6), d(8), d(10)] });
		for (const view of [straight, twoFlush]) {
			for (const profile of [
				'tight-aggressive',
				'tight-passive',
				'loose-passive',
				'hint',
			] as const) {
				expect(suggestAction(view, profile)).toEqual({ type: 'pass' });
			}
			expectPlay(suggestAction(view, 'loose-aggressive'), [d(14), h(14), s(14), h(13), s(13)]);
		}
	});

	test('a 2-containing flush is a control lead candidate that holdControl declines', () => {
		// Two disjoint preserving five-card leads: a plain straight and a flush
		// that merely contains a 2 — control, but never a strong incumbent.
		const hand = [c(4), h(5), s(6), c(7), h(8), d(2), d(5), d(7), d(9), d(11)];
		// holdControl 1 prefers the non-control straight…
		expectPlay(suggestAction(seatView(hand), 'tight-aggressive'), [c(4), h(5), s(6), c(7), h(8)]);
		// …while holdControl 0 spends the 2-containing flush as control.
		expectPlay(suggestAction(seatView(hand), 'loose-aggressive'), [d(2), d(5), d(7), d(9), d(11)]);
	});

	test('the profiles hold a 2 on an ordinary short follow', () => {
		const view = seatView([s(2), s(5), h(5), d(5)], { lead: [d(9)] });
		for (const profile of ['tight-aggressive', 'tight-passive', 'loose-passive', 'hint'] as const) {
			expect(suggestAction(view, profile)).toEqual({ type: 'pass' });
		}
		expectPlay(suggestAction(view, 'loose-aggressive'), [s(2)]);
	});
});

describe('finish and threat priorities', () => {
	// Six disjoint pairs whose only five-card combo is the diamond flush.
	const pairsWithDiamondFlushHand = [
		d(3),
		c(3),
		d(5),
		h(5),
		d(7),
		s(7),
		d(9),
		c(9),
		d(11),
		h(11),
		h(13),
		s(13),
	];

	test('an immediate win overrides both knobs', () => {
		// A five-card quad+kicker empties the hand even though Rock would hold it.
		expectPlay(
			suggestAction(
				seatView([d(2), c(2), h(2), s(2), s(13)], { lead: [d(3), c(4), h(5), s(6), d(7)] }),
				'tight-passive',
			),
			[d(2), c(2), h(2), s(2), s(13)],
		);
		// A last single 2 wins despite being control and above Rock's ceiling.
		expectPlay(suggestAction(seatView([s(2)], { lead: [s(13)] }), 'tight-passive'), [s(2)]);
	});

	test('a 1-card threat overrides the ceiling on a follow', () => {
		const view = seatView([s(12), h(13), c(3)], { lead: [d(11)], oppCounts: [3, 1, 13] });
		// Rock would pass a Q under its ceiling, but must now play the strongest beat.
		expectPlay(suggestAction(view, 'tight-passive'), [h(13)]);
	});

	test('a 2-card threat overrides holdControl on a lead', () => {
		const hand = [s(14), h(14), d(14), s(13), h(13), c(4)];
		expectPlay(suggestAction(seatView(hand, { oppCounts: [2, 13, 13] }), 'tight-passive'), [
			d(14),
			h(14),
			s(14),
			h(13),
			s(13),
		]);
		// Without a threat the same hand spends the junk 4 and holds the control cards.
		expectPlay(suggestAction(seatView(hand), 'tight-passive'), [c(4)]);
	});

	test('a 1-card threat free lead with only singles plays the strongest control single', () => {
		expectPlay(
			suggestAction(seatView([d(4), c(9), h(13), s(2)], { oppCounts: [1, 13, 13] }), 'hint'),
			[s(2)],
		);
	});

	test('a 2-card threat free lead without larger combos plays the strongest pair', () => {
		expectPlay(
			suggestAction(seatView([d(13), h(13), h(2), s(2)], { oppCounts: [2, 13, 13] }), 'hint'),
			[h(2), s(2)],
		);
	});

	test('a threat free lead minimizes residual plays before preferring larger counts', () => {
		// The five-diamond flush leaves five stranded singles plus the K pair (six
		// residual plays); any pair leaves the other five pairs intact (five).
		expectPlay(
			suggestAction(seatView(pairsWithDiamondFlushHand, { oppCounts: [1, 13, 13] }), 'hint'),
			[d(3), c(3)],
		);
	});

	test('a second threatened opponent can raise the threat count beyond pairs', () => {
		// At threat 1 a pair wins on cost, but seat 1 at one card and seat 2 at
		// two cards make only 3+-card plays eligible.
		expectPlay(
			suggestAction(seatView(pairsWithDiamondFlushHand, { oppCounts: [1, 2, 13] }), 'hint'),
			[d(3), d(5), d(7), d(9), d(11)],
		);
	});
});

describe('ordinary play', () => {
	test('the cheapest preserving beat is played on an ordinary follow', () => {
		const view = seatView([s(8), h(11), c(3), d(3)], { lead: [c(5)] });
		expectPlay(suggestAction(view, 'hint'), [s(8)]);
	});

	test('a pair follow whose only legal beat is the 2 pair is passed, holding the 2s', () => {
		// Pair 2s + two junk singles (no 3♦: the opening already happened): playing
		// the 2 pair is partition-preserving, but it is control and above every
		// ceiling, so holdControl profiles pass.
		const view = seatView([s(2), h(2), d(5), c(4)], { lead: [d(13), h(13)] });
		for (const profile of ['tight-aggressive', 'tight-passive', 'loose-passive', 'hint'] as const) {
			expect(suggestAction(view, profile)).toEqual({ type: 'pass' });
		}
		expectPlay(suggestAction(view, 'loose-aggressive'), [h(2), s(2)]);
	});

	test('a triple follow whose only legal beat is the 2 triple is passed, holding the 2s', () => {
		const view = seatView([s(2), h(2), d(2), c(4)], { lead: [d(13), h(13), s(13)] });
		for (const profile of ['tight-aggressive', 'tight-passive', 'loose-passive', 'hint'] as const) {
			expect(suggestAction(view, profile)).toEqual({ type: 'pass' });
		}
		expectPlay(suggestAction(view, 'loose-aggressive'), [d(2), h(2), s(2)]);
	});

	test('a legal beat that would break the optimal partition is passed by every profile', () => {
		// Pair of jacks plus a junk single over a single 9: each lone jack beats,
		// but playing one leaves two singles and costs an extra play, so the
		// partition filter must hold both jacks together and pass. Removing the
		// filter would play the jack instead.
		const view = seatView([s(11), h(11), c(4)], { lead: [d(9)] });
		for (const profile of [
			'tight-aggressive',
			'loose-aggressive',
			'tight-passive',
			'loose-passive',
			'hint',
		] as const) {
			expect(suggestAction(view, profile)).toEqual({ type: 'pass' });
		}
	});

	test('ordinary leads and follows never break the optimal partition', () => {
		const without = (hand: readonly Card[], action: BigTwoAction | null): readonly Card[] => {
			if (action?.type !== 'play') return hand;
			return hand.filter((card) => !action.cards.some((played) => sameCard(played, card)));
		};

		const leadHand = [d(3), c(4), h(5), s(6), d(7), s(13), h(13), c(2)];
		const leadAction = suggestAction(seatView(leadHand), 'hint');
		expectPlay(leadAction, [d(3), c(4), h(5), s(6), d(7)]);
		expect(minPlaysOf(without(leadHand, leadAction))).toBe(minPlaysOf(leadHand) - 1);

		const followHand = [s(13), h(13), d(3), c(4), h(5), s(6), d(7)];
		const followView = seatView(followHand, { lead: [d(9), c(9)] });
		const followAction = suggestAction(followView, 'hint');
		expectPlay(followAction, [h(13), s(13)]);
		expect(minPlaysOf(without(followHand, followAction))).toBe(minPlaysOf(followHand) - 1);
	});

	test('passes when nothing qualifies, and the pass is engine-legal', () => {
		const view = seatView([s(4), h(5), d(6), c(7)], { lead: [s(14)] });
		const action = suggestAction(view, 'hint');
		expect(action).toEqual({ type: 'pass' });
		expect(checkAction(view, action!).ok).toBe(true);
	});
});

describe('determinism and purity', () => {
	test('returns no action for inactive views', () => {
		const idle = seatView([c(3), d(3)]);
		expect(suggestAction({ ...idle, trick: { ...idle.trick, turn: 1 } }, 'hint')).toBeNull();
		expect(suggestAction({ ...idle, trick: { ...idle.trick, outSeat: 2 } }, 'hint')).toBeNull();
	});

	test('a returned pass is frozen: mutating it throws and later suggestions still pass', () => {
		const view = seatView([s(4), h(5), d(6), c(7)], { lead: [s(14)] });
		const first = suggestAction(view, 'hint');
		expect(first).toEqual({ type: 'pass' });
		expect(Object.isFrozen(first)).toBe(true);
		expect(() => {
			(first as { type: string }).type = 'play';
		}).toThrow();
		expect(suggestAction(view, 'hint')).toEqual({ type: 'pass' });
	});

	test('the same hint on the same view is identical', () => {
		const view = seatView([d(3), c(3), d(4), d(5), d(6), d(7), c(4)], { firstPlay: true });
		expect(suggestAction(view, 'hint')).toEqual(suggestAction(view, 'hint'));
	});

	test('a returned action never shares card objects with the view hand', () => {
		const view = seatView([d(3), c(4)], { firstPlay: true });
		const action = suggestAction(view, 'hint');
		if (action?.type !== 'play') throw new Error('expected a play');
		action.cards[0]!.rank = 14;
		expect(view.hand[0]).toEqual(d(3));
	});

	test('bots stay deterministic and offline with type-only poker access', async () => {
		const source = await Bun.file(new URL('./bots.ts', import.meta.url)).text();
		for (const banned of [
			'Math.random',
			'fetch(',
			'localStorage',
			'XMLHttpRequest',
			'process.env',
			"from '../ai",
			"from '../wallet",
		]) {
			expect(source).not.toContain(banned);
		}
		// The Hold'em engine appears exactly once, as a type-only import.
		expect(source.match(/\.\.\/poker/g)).toEqual(['../poker']);
		expect(source).toContain("import type { AIPersonality } from '../poker/types'");
	});
});
