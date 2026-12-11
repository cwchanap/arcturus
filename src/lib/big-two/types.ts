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

/** A played card set together with its evaluated combo; cards are cloned results. */
export interface BigTwoPlay {
	readonly cards: readonly Readonly<Card>[];
	readonly combo: BigTwoCombo;
}

/** One legal subset found by listCombos; mask bit i refers to the canonical hand order. */
export interface BigTwoComboEntry {
	readonly mask: number;
	readonly cards: readonly Readonly<Card>[];
	readonly combo: BigTwoCombo;
}

/** Big Two rejections extend the shared trick rejections without remapping them. */
export type BigTwoRejection =
	TrickRejection | 'invalid-selection' | 'invalid-combo' | 'opening-card-required';

/** A seat either passes or submits a raw card selection for evaluation. */
export type BigTwoAction =
	{ readonly type: 'pass' } | { readonly type: 'play'; readonly cards: readonly Card[] };

/** Terminal result: winner seat, remaining counts, and signed zero-sum deltas. */
export interface BigTwoResult {
	readonly winner: SeatIndex;
	readonly remaining: readonly number[];
	readonly deltas: readonly number[];
}

/**
 * Readonly decision-view projection of a trick lead: the evaluated play stays
 * visible, but its seat and cards are frozen so no view consumer can rewrite
 * authoritative state through the view.
 */
export interface BigTwoTrickLead {
	readonly seat: number;
	readonly play: {
		readonly cards: readonly Readonly<Card>[];
		readonly combo: BigTwoCombo;
	};
}

/**
 * Readonly projection of the shared TrickState for Big Two outputs. Any
 * TrickState (mutable fields) is assignable to this, so game code needs no
 * conversion — while consumers of a BigTwoTrickView cannot mutate any field,
 * down to the lead's cards.
 */
export interface BigTwoTrickView {
	readonly seatCount: number;
	readonly turn: number;
	readonly lead: BigTwoTrickLead | null;
	readonly passes: number;
	readonly outSeat: number | null;
}

/** Complete Big Two hand state; transitions return new states, nothing mutates. */
export interface BigTwoHandState {
	/** Remaining cards per seat, each stored in canonical order. */
	readonly hands: readonly [
		readonly Readonly<Card>[],
		readonly Readonly<Card>[],
		readonly Readonly<Card>[],
		readonly Readonly<Card>[],
	];
	readonly trick: BigTwoTrickView;
	/** True until the first successful play of the entire hand; never resets afterwards. */
	readonly firstPlay: boolean;
	readonly result: BigTwoResult | null;
}

/** One seat's decision view: own cards plus public counts and trick state only. */
export interface BigTwoTurnView {
	readonly seat: SeatIndex;
	readonly hand: readonly Readonly<Card>[];
	readonly remaining: readonly number[];
	readonly firstPlay: boolean;
	readonly trick: BigTwoTrickView;
}

/** Result of validating an action against a view; combo is null for a legal pass. */
export type BigTwoCheckResult =
	| { readonly ok: true; readonly combo: BigTwoCombo | null }
	| { readonly ok: false; readonly reason: BigTwoRejection };

/** Result of applying an action; success carries the new hand state. */
export type BigTwoApplyResult =
	| { readonly ok: true; readonly state: BigTwoHandState }
	| { readonly ok: false; readonly reason: BigTwoRejection };

/** Decision analysis: every owned combo plus the legal subset and pass availability. */
export interface BigTwoTurnAnalysis {
	readonly combos: readonly BigTwoComboEntry[];
	readonly legal: readonly BigTwoComboEntry[];
	readonly canPass: boolean;
}
