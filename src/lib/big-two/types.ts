import type { Card } from '../cards';
import type { TrickRejection } from '../shedding/trick';

/** Big Two is played by exactly four seats; the shared trick core stays numeric. */
export type SeatIndex = 0 | 1 | 2 | 3;

/** Supported Big Two combo categories, ordered weakest to strongest. */
export type BigTwoComboCategory =
	| 'single'
	| 'pair'
	| 'triple'
	| 'straight'
	| 'flush'
	| 'full-house'
	| 'four-of-kind'
	| 'straight-flush';

/**
 * Evaluated combo: the category, the play's card count, and the Big Two
 * comparison key compared lexicographically within (category, count). The
 * key contents per category are documented in rules.ts.
 */
export interface BigTwoCombo {
	readonly category: BigTwoComboCategory;
	readonly count: number;
	readonly key: readonly number[];
}

/** A played card set together with its evaluated combo. */
export interface BigTwoPlay {
	cards: readonly Card[];
	combo: BigTwoCombo;
}

/** One legal subset found by listCombos; mask bit i refers to the canonical hand order. */
export interface BigTwoComboEntry {
	readonly mask: number;
	readonly cards: readonly Card[];
	readonly combo: BigTwoCombo;
}

/** Big Two rejections extend the shared trick rejections without remapping them. */
export type BigTwoRejection =
	TrickRejection | 'invalid-selection' | 'invalid-combo' | 'opening-card-required';
