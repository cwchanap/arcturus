import type { Card } from '../cards';
import type { TrickRejection } from '../shedding/trick';

/** Fight the Landlord is played by exactly three seats. */
export type LandlordSeat = 0 | 1 | 2;

/** Local joker colors; both jokers exist exactly once per deal. */
export type LandlordJoker = 'black' | 'red';

/**
 * Local card: ordinary cards keep the shared rank/suit structure, jokers are
 * local payloads. All cards handed out by the engine are frozen canonical
 * instances from the module-local 54-card table.
 */
export type LandlordCard = Readonly<Card> | { readonly joker: LandlordJoker };

/** Supported combo categories (house rules centralized in rules.ts). */
export type LandlordComboCategory =
	| 'single'
	| 'pair'
	| 'triple'
	| 'triple-single'
	| 'triple-pair'
	| 'straight'
	| 'pair-run'
	| 'airplane'
	| 'airplane-singles'
	| 'airplane-pairs'
	| 'four-two-singles'
	| 'four-two-pairs'
	| 'bomb'
	| 'rocket';

/**
 * Evaluated combo. `count` is the total selected card count (it fixes the
 * follow length), `coreRank` is the highest strength of the main group or run
 * (3..17; the only comparison key within a category) and `runLength` is the
 * number of consecutive ranks in the main run (0 for group combos). Wings
 * never influence strength.
 */
export interface LandlordCombo {
	readonly category: LandlordComboCategory;
	readonly count: number;
	readonly coreRank: number;
	readonly runLength: number;
}

/** A played card set plus its evaluated combo; cards are canonical order. */
export interface LandlordPlay {
	readonly cards: readonly LandlordCard[];
	readonly combo: LandlordCombo;
}

/**
 * One legal rank-pattern entry as shared by listing (Task 2) and exact
 * minimum-play analysis (Task 4). `counts` is the 15-element rank-count
 * vector indexed by strength - 3 for strengths 3..17; `key` is the
 * deterministic rank-count key string for that vector.
 */
export interface LandlordComboEntry {
	readonly cards: readonly LandlordCard[];
	readonly combo: LandlordCombo;
	readonly counts: readonly number[];
	readonly key: string;
}

export type LandlordWinningSide = 'landlord' | 'farmers';

export type LandlordSpringKind = 'none' | 'spring' | 'anti-spring';

/** Terminal result: roles, outcome, counters and signed zero-sum seat deltas. */
export interface LandlordResult {
	readonly landlordSeat: LandlordSeat;
	readonly outSeat: LandlordSeat;
	readonly winningSide: LandlordWinningSide;
	readonly remaining: readonly number[];
	readonly winningBid: number;
	readonly bombCount: number;
	readonly springKind: LandlordSpringKind;
	readonly finalMultiplier: number;
	readonly deltas: readonly number[];
}

/** One recorded bidding action, pass included. */
export interface LandlordBidRecord {
	readonly seat: LandlordSeat;
	readonly value: 0 | 1 | 2 | 3;
}

/** Per-seat hands, stored in canonical order. */
export type LandlordHands = readonly [
	readonly LandlordCard[],
	readonly LandlordCard[],
	readonly LandlordCard[],
];

/** Bidding: three hidden hands, current high bid 0..3 and the bid history. */
export interface LandlordBiddingState {
	readonly phase: 'bidding';
	readonly dealNumber: number;
	readonly startingSeat: LandlordSeat;
	readonly turn: LandlordSeat;
	readonly highBid: number;
	readonly highBidder: LandlordSeat | null;
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly hands: LandlordHands;
	/** Hidden until the landlord is awarded; authoritative but not public. */
	readonly kitty: readonly LandlordCard[];
}

/** Explicit terminal for a deal where all three seats passed; redeal next. */
export interface LandlordAllPassedState {
	readonly phase: 'all-passed';
	readonly dealNumber: number;
	readonly startingSeat: LandlordSeat;
	/** Terminal: no seat may act. */
	readonly turn: null;
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly hands: LandlordHands;
	readonly kitty: readonly LandlordCard[];
}

/** Trick play after award: landlord leads, multiplier runs capped at 32. */
export interface LandlordPlayingState {
	readonly phase: 'playing';
	readonly dealNumber: number;
	readonly startingSeat: LandlordSeat;
	readonly landlordSeat: LandlordSeat;
	readonly winningBid: number;
	/** The completed auction that produced the landlord. */
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly hands: LandlordHands;
	/** The three kitty cards, publicly revealed at award time. */
	readonly revealedKitty: readonly LandlordCard[];
	readonly trick: LandlordTrickView;
	/** Standalone bombs and rockets only. */
	readonly bombCount: number;
	/** Accepted non-pass plays per side; landlord vs combined farmers. */
	readonly landlordPlays: number;
	readonly farmerPlays: number;
	readonly multiplier: number;
}

/** Terminal play state; the shared trick retains the last winning play. */
export interface LandlordResultState {
	readonly phase: 'result';
	readonly dealNumber: number;
	readonly startingSeat: LandlordSeat;
	readonly landlordSeat: LandlordSeat;
	readonly winningBid: number;
	/** The completed auction that produced the landlord. */
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly hands: LandlordHands;
	readonly revealedKitty: readonly LandlordCard[];
	readonly trick: LandlordTrickView;
	readonly bombCount: number;
	readonly landlordPlays: number;
	readonly farmerPlays: number;
	/** Pre-spring running play multiplier; result.finalMultiplier adds the terminal spring/anti-spring double. */
	readonly multiplier: number;
	readonly result: LandlordResult;
}

export type LandlordHandState =
	LandlordBiddingState | LandlordAllPassedState | LandlordPlayingState | LandlordResultState;

/** A seat bids (0 = pass during bidding), passes trick play, or plays cards. */
export type LandlordAction =
	| { readonly type: 'bid'; readonly value: 0 | 1 | 2 | 3 }
	| { readonly type: 'pass' }
	| { readonly type: 'play'; readonly cards: readonly LandlordCard[] };

/**
 * Rejections extend the shared trick rejections (terminal play is
 * 'hand-over', the all-passed deal ends with 'deal-over') without remapping
 * them.
 */
export type LandlordRejection =
	| TrickRejection
	| 'deal-over'
	| 'wrong-phase'
	| 'invalid-action'
	| 'invalid-bid'
	| 'invalid-selection'
	| 'invalid-combo';

/**
 * Readonly decision-view projection of a trick lead: the evaluated play stays
 * visible, but its seat and cards are frozen so no state or view consumer
 * can rewrite authoritative state through the trick.
 */
export interface LandlordTrickLead {
	readonly seat: number;
	readonly play: LandlordPlay;
}

/**
 * Readonly projection of the shared TrickState used both by hand states and
 * views. Any TrickState (mutable fields) is assignable to this, so game code
 * needs no conversion — while consumers of a LandlordTrickView cannot mutate
 * any field, down to the lead's cards.
 */
export interface LandlordTrickView {
	readonly seatCount: number;
	readonly turn: number;
	readonly lead: LandlordTrickLead | null;
	readonly passes: number;
	readonly outSeat: number | null;
}

/** Bidding view: own cards, counts, high bid and complete bid history. */
export interface LandlordBiddingView {
	readonly phase: 'bidding';
	readonly seat: LandlordSeat;
	readonly dealNumber: number;
	readonly hand: readonly LandlordCard[];
	readonly remaining: readonly number[];
	readonly turn: LandlordSeat;
	readonly startingSeat: LandlordSeat;
	readonly highBid: number;
	readonly highBidder: LandlordSeat | null;
	readonly bidHistory: readonly LandlordBidRecord[];
}

/** All-passed view: no turn, no roles, no kitty, no result. */
export interface LandlordAllPassedView {
	readonly phase: 'all-passed';
	readonly seat: LandlordSeat;
	readonly dealNumber: number;
	readonly hand: readonly LandlordCard[];
	readonly remaining: readonly number[];
	readonly startingSeat: LandlordSeat;
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly turn: null;
}

/** Trick-play view: roles, public kitty, trick, multiplier and counters. */
export interface LandlordPlayingView {
	readonly phase: 'playing';
	readonly seat: LandlordSeat;
	readonly dealNumber: number;
	readonly hand: readonly LandlordCard[];
	readonly remaining: readonly number[];
	readonly turn: LandlordSeat;
	readonly startingSeat: LandlordSeat;
	readonly landlordSeat: LandlordSeat;
	readonly winningBid: number;
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly revealedKitty: readonly LandlordCard[];
	readonly trick: LandlordTrickView;
	readonly bombCount: number;
	readonly landlordPlays: number;
	readonly farmerPlays: number;
	readonly multiplier: number;
}

/** Result view: the playing context plus the final result and no turn. */
export interface LandlordResultView {
	readonly phase: 'result';
	readonly seat: LandlordSeat;
	readonly dealNumber: number;
	readonly hand: readonly LandlordCard[];
	readonly remaining: readonly number[];
	readonly turn: null;
	readonly startingSeat: LandlordSeat;
	readonly landlordSeat: LandlordSeat;
	readonly winningBid: number;
	readonly bidHistory: readonly LandlordBidRecord[];
	readonly revealedKitty: readonly LandlordCard[];
	readonly trick: LandlordTrickView;
	readonly bombCount: number;
	readonly landlordPlays: number;
	readonly farmerPlays: number;
	/** Pre-spring running play multiplier; result.finalMultiplier adds the terminal spring/anti-spring double. */
	readonly multiplier: number;
	readonly result: LandlordResult;
}

export type LandlordTurnView =
	LandlordBiddingView | LandlordAllPassedView | LandlordPlayingView | LandlordResultView;

/** Result of validating an action against a view; combo is null for bid/pass. */
export type LandlordCheckResult =
	| { readonly ok: true; readonly combo: LandlordCombo | null }
	| { readonly ok: false; readonly reason: LandlordRejection };

/** Result of applying an action; success carries the new hand state. */
export type LandlordApplyResult =
	| { readonly ok: true; readonly state: LandlordHandState }
	| { readonly ok: false; readonly reason: LandlordRejection };

/** Decision analysis: legal bids while bidding, legal combos while playing. */
export type LandlordTurnAnalysis =
	| { readonly phase: 'bidding'; readonly bids: readonly (0 | 1 | 2 | 3)[] }
	| {
			readonly phase: 'playing';
			readonly combos: readonly LandlordComboEntry[];
			readonly legal: readonly LandlordComboEntry[];
			readonly canPass: boolean;
	  }
	| { readonly phase: 'inactive' };
