/**
 * Fight the Landlord hand lifecycle: deterministic dealing, score bidding,
 * shared-trick play transitions, seat views, action validation and analysis.
 * Pure domain code: `createLandlordHand` is the only RNG consumer; every
 * transition is RNG-free and every returned state is a frozen snapshot whose
 * cards are shared frozen canonical instances.
 */

import { advanceTrick, checkTrickAction, createTrick } from '../shedding/trick';
import type { TrickAction, TrickState } from '../shedding/trick';
import {
	LANDLORD_DECK,
	beats,
	evaluateCombo,
	listCombos,
	normalizeOwnedSelection,
	removeCardsByIds,
	scoreRound,
	shuffleLandlordDeck,
} from './rules';
import type {
	LandlordAction,
	LandlordAllPassedState,
	LandlordAllPassedView,
	LandlordApplyResult,
	LandlordBidRecord,
	LandlordBiddingState,
	LandlordBiddingView,
	LandlordCard,
	LandlordCheckResult,
	LandlordCombo,
	LandlordHandState,
	LandlordHands,
	LandlordPlay,
	LandlordPlayingState,
	LandlordPlayingView,
	LandlordRejection,
	LandlordResult,
	LandlordResultState,
	LandlordResultView,
	LandlordSeat,
	LandlordSpringKind,
	LandlordTrickLead,
	LandlordTrickView,
	LandlordTurnAnalysis,
	LandlordTurnView,
	LandlordWinningSide,
} from './types';

const SEAT_COUNT = 3;
const HAND_SIZE = 17;
const KITTY_SIZE = 3;
const MAX_BID = 3;
const MULTIPLIER_CAP = 32;

/** Engine cards are always canonical instances, so identity is canonical order. */
const CANONICAL_INDEX: ReadonlyMap<LandlordCard, number> = new Map(
	LANDLORD_DECK.map((card, index) => [card, index]),
);

const byCanonicalOrder = (a: LandlordCard, b: LandlordCard): number =>
	(CANONICAL_INDEX.get(a) as number) - (CANONICAL_INDEX.get(b) as number);

/** Fresh frozen canonical-order array of shared canonical card instances. */
const canonicalSorted = (cards: readonly LandlordCard[]): readonly LandlordCard[] =>
	Object.freeze([...cards].sort(byCanonicalOrder));

function isSeat(value: unknown): value is LandlordSeat {
	return value === 0 || value === 1 || value === 2;
}

/**
 * Deal a fresh hand: three 17-card hands and the hidden 3-card kitty, all in
 * canonical order. The caller's RNG stream is consumed once for the shuffle
 * (53 draws) and once more for the starting seat; nothing else in this
 * module ever draws from it, so redeals with the same stream stay
 * deterministic.
 */
export function createLandlordHand(random: () => number, dealNumber = 1): LandlordBiddingState {
	if (typeof random !== 'function') throw new TypeError('random must be a function');
	if (!Number.isSafeInteger(dealNumber) || dealNumber < 1) {
		throw new RangeError('dealNumber must be a positive safe integer (>= 1)');
	}
	const deck = shuffleLandlordDeck(random);
	const hands: LandlordHands = Object.freeze([
		canonicalSorted(deck.slice(0, HAND_SIZE)),
		canonicalSorted(deck.slice(HAND_SIZE, 2 * HAND_SIZE)),
		canonicalSorted(deck.slice(2 * HAND_SIZE, 3 * HAND_SIZE)),
	]);
	const kitty = canonicalSorted(deck.slice(3 * HAND_SIZE, 3 * HAND_SIZE + KITTY_SIZE));
	// Same [0, 1) contract as the shuffle; reject rather than clamp a stray draw.
	const seatDraw = random();
	if (!Number.isFinite(seatDraw) || seatDraw < 0 || seatDraw >= 1) {
		throw new RangeError('random must return a number in [0, 1)');
	}
	const startingSeat = Math.floor(seatDraw * SEAT_COUNT) as LandlordSeat;
	const state: LandlordBiddingState = {
		phase: 'bidding',
		dealNumber,
		startingSeat,
		turn: startingSeat,
		highBid: 0,
		highBidder: null,
		bidHistory: Object.freeze([]),
		hands,
		kitty,
	};
	return Object.freeze(state);
}

/** Fresh unfrozen lead copy for views; cards stay shared canonical instances. */
function copyLead(lead: LandlordTrickLead): LandlordTrickLead {
	return {
		seat: lead.seat,
		play: { cards: [...lead.play.cards], combo: { ...lead.play.combo } },
	};
}

/** Fresh unfrozen trick projection for views; safe to mutate harmlessly. */
function copyTrick(trick: LandlordTrickView): LandlordTrickView {
	return {
		seatCount: trick.seatCount,
		turn: trick.turn,
		lead: trick.lead ? copyLead(trick.lead) : null,
		passes: trick.passes,
		outSeat: trick.outSeat,
	};
}

/** Frozen authoritative trick snapshot for hand states. */
function freezeTrick(trick: TrickState<LandlordPlay> | LandlordTrickView): LandlordTrickView {
	const copy = copyTrick(trick);
	if (copy.lead) {
		Object.freeze(copy.lead.play.cards);
		Object.freeze(copy.lead.play.combo);
		Object.freeze(copy.lead.play);
		Object.freeze(copy.lead);
	}
	return Object.freeze(copy);
}

/** Fresh result copy for views so delta arrays cannot be rewritten. */
function copyResult(result: LandlordResult): LandlordResult {
	return { ...result, remaining: [...result.remaining], deltas: [...result.deltas] };
}

/**
 * Independent seat snapshot: own cards and public information only. Every
 * mutable container is a fresh copy (mutating it never touches state or
 * future views) while cards stay shared frozen canonical instances. No
 * hidden kitty or roles before the award; the kitty is a historical public
 * reveal after it; terminal views have no active turn.
 */
export function viewFor(state: LandlordHandState, seat: LandlordSeat): LandlordTurnView {
	if (!isSeat(seat)) throw new RangeError('seat must be 0, 1 or 2');
	const hand = [...state.hands[seat]];
	const remaining = state.hands.map((hand) => hand.length);
	const startingSeat = state.startingSeat;
	const dealNumber = state.dealNumber;
	switch (state.phase) {
		case 'bidding': {
			const view: LandlordBiddingView = {
				phase: 'bidding',
				seat,
				dealNumber,
				hand,
				remaining,
				turn: state.turn,
				startingSeat,
				highBid: state.highBid,
				highBidder: state.highBidder,
				bidHistory: state.bidHistory.map((record) => ({ ...record })),
			};
			return view;
		}
		case 'all-passed': {
			const view: LandlordAllPassedView = {
				phase: 'all-passed',
				seat,
				dealNumber,
				hand,
				remaining,
				startingSeat,
				bidHistory: state.bidHistory.map((record) => ({ ...record })),
				turn: null,
			};
			return view;
		}
		case 'playing': {
			const view: LandlordPlayingView = {
				phase: 'playing',
				seat,
				dealNumber,
				hand,
				remaining,
				turn: state.trick.turn as LandlordSeat,
				startingSeat,
				landlordSeat: state.landlordSeat,
				winningBid: state.winningBid,
				bidHistory: state.bidHistory.map((record) => ({ ...record })),
				revealedKitty: [...state.revealedKitty],
				trick: copyTrick(state.trick),
				bombCount: state.bombCount,
				landlordPlays: state.landlordPlays,
				farmerPlays: state.farmerPlays,
				multiplier: state.multiplier,
			};
			return view;
		}
		case 'result': {
			const view: LandlordResultView = {
				phase: 'result',
				seat,
				dealNumber,
				hand,
				remaining,
				turn: null,
				startingSeat,
				landlordSeat: state.landlordSeat,
				winningBid: state.winningBid,
				bidHistory: state.bidHistory.map((record) => ({ ...record })),
				revealedKitty: [...state.revealedKitty],
				trick: copyTrick(state.trick),
				bombCount: state.bombCount,
				landlordPlays: state.landlordPlays,
				farmerPlays: state.farmerPlays,
				multiplier: state.multiplier,
				result: copyResult(state.result),
			};
			return view;
		}
	}
}

type PreparedAction =
	| { ok: true; kind: 'bid'; value: 0 | 1 | 2 | 3; combo: null }
	| { ok: true; kind: 'trick'; action: TrickAction<LandlordPlay>; combo: LandlordCombo | null }
	| { ok: false; reason: LandlordRejection };

const rejected = (reason: LandlordRejection): PreparedAction => ({ ok: false, reason });

/**
 * The one preparation path for every action, shared by checkAction and
 * applyAction. Precedence per the design: terminal phase, then acting seat,
 * then phase/payload shape, then bid/selection/combo validity, then the
 * shared trick checks. Never mutates anything.
 */
function prepareAction(
	view: LandlordTurnView,
	seat: LandlordSeat,
	action: LandlordAction,
): PreparedAction {
	// Terminal phases end the deal before any seat or payload is examined.
	if (view.phase === 'result') return rejected('hand-over');
	if (view.phase === 'all-passed') return rejected('deal-over');
	// Only the current seat may act; invalid seat values are turn rejections.
	if (!isSeat(seat) || seat !== view.turn) return rejected('not-your-turn');
	if (action === null || typeof action !== 'object') return rejected('invalid-action');

	if (view.phase === 'bidding') {
		if (action.type === 'bid') {
			const value = action.value;
			if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_BID) {
				return rejected('invalid-bid');
			}
			// 0 (pass) is always legal on turn; a positive bid must strictly exceed the high bid.
			if (value !== 0 && value <= view.highBid) return rejected('invalid-bid');
			return { ok: true, kind: 'bid', value: value as 0 | 1 | 2 | 3, combo: null };
		}
		if (action.type === 'pass' || action.type === 'play') return rejected('wrong-phase');
		return rejected('invalid-action');
	}

	// Trick-play phase.
	if (action.type === 'bid') return rejected('wrong-phase');
	if (action.type === 'pass') {
		const rejection = checkTrickAction(view.trick, seat, { type: 'pass' }, beats);
		return rejection
			? rejected(rejection)
			: { ok: true, kind: 'trick', action: { type: 'pass' }, combo: null };
	}
	if (action.type !== 'play') return rejected('invalid-action');
	const selection = normalizeOwnedSelection(view.hand, action.cards);
	if (!selection) return rejected('invalid-selection');
	const play = evaluateCombo(selection);
	if (!play) return rejected('invalid-combo');
	const trickAction: TrickAction<LandlordPlay> = {
		type: 'play',
		play: { cards: play.cards, combo: play.combo },
		goesOut: play.cards.length === view.hand.length,
	};
	const rejection = checkTrickAction(view.trick, seat, trickAction, beats);
	if (rejection) return rejected(rejection);
	return { ok: true, kind: 'trick', action: trickAction, combo: play.combo };
}

/** Validate an action read-only; the evaluated combo (null for bid/pass) on success. */
export function checkAction(view: LandlordTurnView, action: LandlordAction): LandlordCheckResult {
	const prepared = prepareAction(view, view.seat, action);
	if (!prepared.ok) return { ok: false, reason: prepared.reason };
	return { ok: true, combo: prepared.combo };
}

/**
 * Legal actions for the acting seat: ascending bid values (including 0)
 * while bidding, every legal combo entry plus canPass while playing, from
 * the same shared legality rules as checkAction. Terminal and non-turn
 * views expose no actions.
 */
export function analyzeTurn(view: LandlordTurnView): LandlordTurnAnalysis {
	if (view.phase === 'all-passed' || view.phase === 'result') return { phase: 'inactive' };
	if (view.seat !== view.turn) return { phase: 'inactive' };
	if (view.phase === 'bidding') {
		const bids: (0 | 1 | 2 | 3)[] = [0];
		for (let value = view.highBid + 1; value <= MAX_BID; value += 1) {
			bids.push(value as 0 | 1 | 2 | 3);
		}
		return { phase: 'bidding', bids };
	}
	const combos = listCombos(view.hand);
	const legal = combos.filter(
		(entry) =>
			checkTrickAction(
				view.trick,
				view.seat,
				{ type: 'play', play: { cards: entry.cards, combo: entry.combo }, goesOut: false },
				beats,
			) === null,
	);
	const canPass = checkTrickAction(view.trick, view.seat, { type: 'pass' }, beats) === null;
	return { phase: 'playing', combos, legal, canPass };
}

/**
 * Apply an action through the same preparation path plus the bidding
 * transition or shared advanceTrick. RNG-free, including the third pass.
 * Rejections leave the input state untouched; successes return a new frozen
 * state.
 */
export function applyAction(
	state: LandlordHandState,
	seat: LandlordSeat,
	action: LandlordAction,
): LandlordApplyResult {
	// Terminal phases end the deal before any seat or payload is examined.
	if (state.phase === 'result') return { ok: false, reason: 'hand-over' };
	if (state.phase === 'all-passed') return { ok: false, reason: 'deal-over' };
	if (!isSeat(seat)) return { ok: false, reason: 'not-your-turn' };
	const prepared = prepareAction(viewFor(state, seat), seat, action);
	if (!prepared.ok) return { ok: false, reason: prepared.reason };
	if (prepared.kind === 'bid') {
		// Bids are only prepared in the bidding phase.
		return { ok: true, state: applyBid(state as LandlordBiddingState, seat, prepared.value) };
	}
	// Trick actions are only prepared in the playing phase.
	return {
		ok: true,
		state: applyTrickAction(state as LandlordPlayingState, seat, prepared.action),
	};
}

/** Bid transition: history grows clockwise; award on bid 3 or the third action. */
function applyBid(
	state: LandlordBiddingState,
	seat: LandlordSeat,
	value: 0 | 1 | 2 | 3,
): LandlordHandState {
	const record: LandlordBidRecord = Object.freeze({ seat, value });
	const bidHistory = Object.freeze([...state.bidHistory, record]);
	const highBid = value > state.highBid ? value : state.highBid;
	const highBidder = value > state.highBid ? seat : state.highBidder;

	// Bid 3 ends bidding immediately.
	if (value === MAX_BID) return awardLandlord(state, seat, MAX_BID, bidHistory);

	if (bidHistory.length === SEAT_COUNT) {
		// All three seats acted: award the high bidder, or end the deal all-passed.
		if (highBid > 0) {
			return awardLandlord(state, highBidder as LandlordSeat, highBid, bidHistory);
		}
		const passed: LandlordAllPassedState = {
			phase: 'all-passed',
			dealNumber: state.dealNumber,
			startingSeat: state.startingSeat,
			turn: null,
			bidHistory,
			hands: state.hands,
			kitty: state.kitty,
		};
		return Object.freeze(passed);
	}

	const next: LandlordBiddingState = {
		...state,
		turn: ((seat + 1) % SEAT_COUNT) as LandlordSeat,
		highBid,
		highBidder,
		bidHistory,
	};
	return Object.freeze(next);
}

/** Award: high bidder takes the kitty (publicly revealed), leads a fresh trick. */
function awardLandlord(
	state: LandlordBiddingState,
	landlordSeat: LandlordSeat,
	winningBid: number,
	bidHistory: readonly LandlordBidRecord[],
): LandlordPlayingState {
	const merged = canonicalSorted([...state.hands[landlordSeat], ...state.kitty]);
	const hands: LandlordHands = Object.freeze(
		landlordSeat === 0
			? [merged, state.hands[1], state.hands[2]]
			: landlordSeat === 1
				? [state.hands[0], merged, state.hands[2]]
				: [state.hands[0], state.hands[1], merged],
	);
	const playing: LandlordPlayingState = {
		phase: 'playing',
		dealNumber: state.dealNumber,
		startingSeat: state.startingSeat,
		landlordSeat,
		winningBid,
		bidHistory,
		hands,
		revealedKitty: state.kitty,
		trick: freezeTrick(createTrick<LandlordPlay>(SEAT_COUNT, landlordSeat)),
		bombCount: 0,
		landlordPlays: 0,
		farmerPlays: 0,
		multiplier: winningBid,
	};
	return Object.freeze(playing);
}

/** Play/pass transition via shared advanceTrick; terminates the game on emptying. */
function applyTrickAction(
	state: LandlordPlayingState,
	seat: LandlordSeat,
	action: TrickAction<LandlordPlay>,
): LandlordHandState {
	const advanced = advanceTrick(state.trick, seat, action, beats);
	if (!advanced.ok) return state; // unreachable: prepareAction already validated
	const trick = freezeTrick(advanced.state);
	const played = action.type === 'play' ? action.play.cards : [];
	const updated = Object.freeze(removeCardsByIds(state.hands[seat], played));
	const hands: LandlordHands = Object.freeze(
		seat === 0
			? [updated, state.hands[1], state.hands[2]]
			: seat === 1
				? [state.hands[0], updated, state.hands[2]]
				: [state.hands[0], state.hands[1], updated],
	);

	// Counters track accepted non-pass plays; only standalone bombs/rockets double.
	const isLandlordPlay = action.type === 'play' && seat === state.landlordSeat;
	const landlordPlays = state.landlordPlays + (isLandlordPlay ? 1 : 0);
	const farmerPlays = state.farmerPlays + (action.type === 'play' && !isLandlordPlay ? 1 : 0);
	const combo = action.type === 'play' ? action.play.combo : null;
	const isBombLike = combo?.category === 'bomb' || combo?.category === 'rocket';
	const bombCount = state.bombCount + (isBombLike ? 1 : 0);
	const multiplier = isBombLike ? Math.min(MULTIPLIER_CAP, state.multiplier * 2) : state.multiplier;

	if (action.type === 'play' && hands[seat].length === 0) {
		return finishGame(
			state,
			{ hands, trick, bombCount, landlordPlays, farmerPlays, multiplier },
			seat,
		);
	}

	const next: LandlordPlayingState = {
		...state,
		hands,
		trick,
		bombCount,
		landlordPlays,
		farmerPlays,
		multiplier,
	};
	return Object.freeze(next);
}

/**
 * Terminal scoring: spring/anti-spring decided once from the play counters
 * (passes never count), the spring double applied after any final
 * bomb/rocket doubling, capped at 32, and zero-sum deltas computed by
 * scoreRound. The shared trick retains the winning lead and the out seat.
 */
function finishGame(
	state: LandlordPlayingState,
	played: {
		hands: LandlordHands;
		trick: LandlordTrickView;
		bombCount: number;
		landlordPlays: number;
		farmerPlays: number;
		multiplier: number;
	},
	outSeat: LandlordSeat,
): LandlordResultState {
	const landlordWins = outSeat === state.landlordSeat;
	const winningSide: LandlordWinningSide = landlordWins ? 'landlord' : 'farmers';
	const springKind: LandlordSpringKind =
		landlordWins && played.farmerPlays === 0
			? 'spring'
			: !landlordWins && played.landlordPlays === 1
				? 'anti-spring'
				: 'none';
	const finalMultiplier =
		springKind === 'none' ? played.multiplier : Math.min(MULTIPLIER_CAP, played.multiplier * 2);
	const result: LandlordResult = Object.freeze({
		landlordSeat: state.landlordSeat,
		outSeat,
		winningSide,
		remaining: Object.freeze(played.hands.map((hand) => hand.length)),
		winningBid: state.winningBid,
		bombCount: played.bombCount,
		springKind,
		finalMultiplier,
		deltas: Object.freeze(scoreRound(state.landlordSeat, winningSide, finalMultiplier)),
	});
	const finished: LandlordResultState = {
		...state,
		...played,
		phase: 'result',
		result,
	};
	return Object.freeze(finished);
}
