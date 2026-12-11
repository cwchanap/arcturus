import { describe, expect, test } from 'bun:test';
import { createShuffledDeck, type Card, type Rank, type Suit } from '../cards';
import { checkAction } from './game';
import { listCombos, compareCards, evaluateCombo } from './rules';
import { computeMinPlays, suggestAction, TUNING } from './bots';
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
	const [seat1, seat2, seat3] = options.oppCounts ?? [13, 13, 13];
	const lead = options.lead ? { seat: 1, play: evaluateCombo(options.lead) } : null;
	return {
		seat: 0,
		hand,
		remaining: [hand.length, seat1, seat2, seat3],
		firstPlay: options.firstPlay ?? false,
		trick: { seatCount: 4, turn: 0, lead, passes: 0, outSeat: null },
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

/** Independent brute-force oracle: enumerate every partition, keep the smallest. */
function oracleMinPlays(hand: readonly Card[]): number {
	const canonical = [...hand].sort(compareCards);
	const combos = listCombos(canonical);
	const memo = new Map<string, number>();
	const minPlays = (cards: readonly Card[]): number => {
		if (cards.length === 0) return 0;
		const key = cards
			.map((card) => `${card.rank}-${card.suit}`)
			.sort()
			.join('|');
		const cached = memo.get(key);
		if (cached !== undefined) return cached;
		const lowest = cards[0]!;
		let best = Number.POSITIVE_INFINITY;
		for (const entry of combos) {
			if (!entry.cards.some((card) => sameCard(card, lowest))) continue;
			if (!entry.cards.every((card) => cards.some((owned) => sameCard(card, owned)))) continue;
			const rest = cards.filter((card) => !entry.cards.some((played) => sameCard(played, card)));
			best = Math.min(best, 1 + minPlays(rest));
		}
		memo.set(key, best);
		return best;
	};
	return minPlays(canonical);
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
});

describe('minimum-play cost', () => {
	test('matches an independent brute-force partition oracle on fixed hands', () => {
		const hands: readonly Card[][] = [
			// Quad of aces with several kicker choices and a small pair.
			[s(14), h(14), d(14), c(14), s(13), c(2), c(3), d(3)],
			// Quad of aces, triple of 2s, and a king: the optimal line pairs the
			// quad with the king, not a 2.
			[s(14), h(14), d(14), c(14), c(2), h(2), d(2), s(13)],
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
		expect(minPlaysOf([s(14), h(14), d(14), c(14), c(2), h(2), d(2), s(13)])).toBe(2);
	});

	test('seeded random small hands match the oracle', () => {
		const sizes = [5, 6, 7, 8];
		for (let seed = 1; seed <= 12; seed += 1) {
			const deck = createShuffledDeck(mulberry32(seed));
			const hand = deck.slice(0, sizes[seed % sizes.length]!);
			expect(minPlaysOf(hand)).toBe(oracleMinPlays(hand));
		}
	});

	test('the fixture is genuinely greedy-suboptimal', () => {
		const hand = [s(14), h(14), d(14), c(14), c(2), h(2), d(2), s(13)];
		// The greedy line spends a 2 as the quad's kicker and strands the king.
		expect(greedyPlayCount(hand)).toBe(3);
		expect(oracleMinPlays(hand)).toBe(2);
		expect(minPlaysOf(hand)).toBe(2);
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
});

describe('ordinary play', () => {
	test('the cheapest preserving beat is played on an ordinary follow', () => {
		const view = seatView([s(8), h(11), c(3), d(3)], { lead: [c(5)] });
		expectPlay(suggestAction(view, 'hint'), [s(8)]);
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
