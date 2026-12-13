export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
	rank: Rank;
	suit: Suit;
}

const SUITS: readonly Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export function createDeck(): Card[] {
	return SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
}

export function shuffleDeck<T>(deck: readonly T[], random: () => number = Math.random): T[] {
	const shuffled = [...deck];
	for (let i = shuffled.length - 1; i > 0; i--) {
		const draw = random();
		if (!Number.isFinite(draw) || draw < 0 || draw >= 1) {
			throw new RangeError('random must return a number in [0, 1)');
		}
		const j = Math.floor(draw * (i + 1));
		[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
	}
	return shuffled;
}

export function createShuffledDeck(random: () => number = Math.random): Card[] {
	return shuffleDeck(createDeck(), random);
}
