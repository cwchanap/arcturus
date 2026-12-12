import { createShuffledDeck, type Card } from '../cards';
import {
	advanceTrick,
	checkTrickAction,
	checkTrickTurn,
	createTrick,
	type TrickAction,
	type TrickLead,
} from '../shedding/trick';
import { beats, compareCards, evaluateCombo, listCombos, scoreRound } from './rules';
import type {
	BigTwoAction,
	BigTwoApplyResult,
	BigTwoCheckResult,
	BigTwoComboEntry,
	BigTwoHandState,
	BigTwoPlay,
	BigTwoRejection,
	BigTwoResult,
	BigTwoTurnAnalysis,
	BigTwoTurnView,
	SeatIndex,
} from './types';

/** Fresh { rank, suit } copy so retained cards never share caller objects. */
function cloneCard(card: Card): Card {
	return { rank: card.rank, suit: card.suit };
}

/** Strict card identity: value equality on rank+suit, never object identity. */
function sameCard(a: Card, b: Card): boolean {
	return a.rank === b.rank && a.suit === b.suit;
}

/** Fresh lead payload: new TrickLead/BigTwoPlay objects, cloned cards and combo key. */
function cloneLead(lead: TrickLead<BigTwoPlay>): TrickLead<BigTwoPlay> {
	return {
		seat: lead.seat,
		play: {
			cards: lead.play.cards.map(cloneCard),
			combo: { ...lead.play.combo, key: [...lead.play.combo.key] },
		},
	};
}

/** True when the card set contains the 3♦ that must open every hand. */
function hasThreeOfDiamonds(cards: readonly Card[]): boolean {
	return cards.some((card) => card.rank === 3 && card.suit === 'diamonds');
}

/** The shared one-time opening predicate: the hand's very first play needs the 3♦. */
function isOpeningLegal(cards: readonly Card[], firstPlay: boolean): boolean {
	return !firstPlay || hasThreeOfDiamonds(cards);
}

/**
 * Deal four consecutive 13-card slices of the shuffled deck, store each hand
 * in canonical order, and seat the 3♦ holder first.
 */
export function createBigTwoHand(random: () => number = Math.random): BigTwoHandState {
	const deck = createShuffledDeck(random);
	const hands: BigTwoHandState['hands'] = [
		deck.slice(0, 13).sort(compareCards),
		deck.slice(13, 26).sort(compareCards),
		deck.slice(26, 39).sort(compareCards),
		deck.slice(39, 52).sort(compareCards),
	];
	const opener = hands.findIndex((hand) => hasThreeOfDiamonds(hand)) as SeatIndex;
	return { hands, trick: createTrick<BigTwoPlay>(4, opener), firstPlay: true, result: null };
}

/** Public view for one seat: snapshot of own cards, public counts and trick state. */
export function viewFor(state: BigTwoHandState, seat: SeatIndex): BigTwoTurnView {
	return {
		seat,
		hand: state.hands[seat].map(cloneCard),
		remaining: state.hands.map((hand) => hand.length),
		firstPlay: state.firstPlay,
		trick: { ...state.trick, lead: state.trick.lead ? cloneLead(state.trick.lead) : null },
	};
}

/**
 * Runtime payload shape: a plain object entry with integer rank 2–14 and one
 * of the four suits. null/undefined/primitive entries are malformed too.
 */
function isWellFormedCard(card: Card): boolean {
	if (card === null || typeof card !== 'object') return false;
	return (
		typeof card.rank === 'number' &&
		Number.isInteger(card.rank) &&
		card.rank >= 2 &&
		card.rank <= 14 &&
		(card.suit === 'hearts' ||
			card.suit === 'diamonds' ||
			card.suit === 'clubs' ||
			card.suit === 'spades')
	);
}

/**
 * Value-based selection guard on the raw submitted payload: every card
 * well-formed, no repeated rank+suit, every card owned by the acting seat —
 * all through one strict identity matcher, so a forged card of the right
 * string shape can never pass. Runs before classification so malformed or
 * forged payloads report 'invalid-selection', never 'invalid-combo'.
 */
function isOwnedSelection(hand: readonly Card[], selection: readonly Card[]): boolean {
	if (selection.length === 0) return false;
	for (let index = 0; index < selection.length; index += 1) {
		const card = selection[index]!;
		if (!isWellFormedCard(card)) return false;
		if (!hand.some((held) => sameCard(held, card))) return false;
		for (let prior = 0; prior < index; prior += 1) {
			const earlier = selection[prior]!;
			if (sameCard(earlier, card)) return false;
		}
	}
	return true;
}

/**
 * Remove played cards from a hand by strict card identity. Ownership was
 * already validated, so a non-match is a programming error and throws
 * instead of silently discarding a different card.
 */
function removeCards(hand: readonly Card[], played: readonly Card[]): readonly Card[] {
	const remaining = hand.map(cloneCard);
	for (const card of played) {
		const index = remaining.findIndex((owned) => sameCard(owned, card));
		if (index < 0) throw new Error(`played card ${card.rank}:${card.suit} is not in the hand`);
		remaining.splice(index, 1);
	}
	return remaining;
}

type PreparedAction =
	{ ok: true; action: TrickAction<BigTwoPlay> } | { ok: false; reason: BigTwoRejection };

/**
 * The one preparation path for pass and play, shared by checkAction and
 * applyAction. Terminal/turn rejection always precedes payload errors, even
 * malformed or empty plays; an active turn then validates selection
 * ownership, classification, the opening predicate, and derives goesOut.
 */
function prepareAction(view: BigTwoTurnView, action: BigTwoAction): PreparedAction {
	const turnRejection = checkTrickTurn(view.trick, view.seat);
	if (turnRejection) return { ok: false, reason: turnRejection };
	if (action === null || typeof action !== 'object') {
		return { ok: false, reason: 'invalid-selection' };
	}
	if (action.type === 'pass') return { ok: true, action: { type: 'pass' } };
	// Untyped payloads: only a real 'play' with a real array reaches the ownership guard.
	if (action.type !== 'play' || !Array.isArray(action.cards)) {
		return { ok: false, reason: 'invalid-selection' };
	}

	const selection = action.cards;
	if (!isOwnedSelection(view.hand, selection)) return { ok: false, reason: 'invalid-selection' };

	let play: BigTwoPlay;
	try {
		play = evaluateCombo(selection);
	} catch {
		return { ok: false, reason: 'invalid-combo' };
	}
	if (!isOpeningLegal(play.cards, view.firstPlay)) {
		return { ok: false, reason: 'opening-card-required' };
	}
	return {
		ok: true,
		action: {
			type: 'play',
			play: { cards: play.cards.map(cloneCard), combo: play.combo },
			goesOut: play.cards.length === view.hand.length,
		},
	};
}

/** Validate an action read-only; returns the evaluated combo (null for a pass). */
export function checkAction(view: BigTwoTurnView, action: BigTwoAction): BigTwoCheckResult {
	const prepared = prepareAction(view, action);
	if (!prepared.ok) return prepared;
	const rejection = checkTrickAction(view.trick, view.seat, prepared.action, beats);
	if (rejection) return { ok: false, reason: rejection };
	return { ok: true, combo: prepared.action.type === 'play' ? prepared.action.play.combo : null };
}

/**
 * Enumerate the acting seat's combos once and filter the legal subset through
 * the same opening predicate and trick check as checkAction. `combos` is
 * always the full listCombos(view.hand) result — decomposition needs every
 * entry even on inactive views (not the turn, or hand over), where only
 * `legal` and `canPass` are restricted.
 */
export function analyzeTurn(view: BigTwoTurnView): BigTwoTurnAnalysis {
	const combos = listCombos(view.hand);
	if (checkTrickTurn(view.trick, view.seat)) return { combos, legal: [], canPass: false };
	const legal = combos.filter((entry: BigTwoComboEntry) => {
		if (!isOpeningLegal(entry.cards, view.firstPlay)) return false;
		const action: TrickAction<BigTwoPlay> = {
			type: 'play',
			play: { cards: entry.cards, combo: entry.combo },
			goesOut: false,
		};
		return checkTrickAction(view.trick, view.seat, action, beats) === null;
	});
	const canPass = checkTrickAction(view.trick, view.seat, { type: 'pass' }, beats) === null;
	return { combos, legal, canPass };
}

/**
 * Apply an action through the same preparation path plus advanceTrick. Only a
 * successful advance mutates anything — and then purely functionally: played
 * cards are removed by value, the first-play flag clears on the first play,
 * and the hand is scored exactly once when a seat goes out. Rejections leave
 * the input state untouched.
 */
export function applyAction(
	state: BigTwoHandState,
	seat: SeatIndex,
	action: BigTwoAction,
): BigTwoApplyResult {
	const prepared = prepareAction(viewFor(state, seat), action);
	if (!prepared.ok) return { ok: false, reason: prepared.reason };

	const advanced = advanceTrick(state.trick, seat, prepared.action, beats);
	if (!advanced.ok) return { ok: false, reason: advanced.rejection };

	// Every retained payload is cloned: hands, the acting play, and any lead the
	// pass keeps — so later caller mutations cannot rewrite the new state.
	const trick = advanced.state.lead
		? { ...advanced.state, lead: cloneLead(advanced.state.lead) }
		: advanced.state;
	const played = prepared.action.type === 'play' ? prepared.action.play.cards : [];
	const hands: BigTwoHandState['hands'] = [
		removeCards(state.hands[0], seat === 0 ? played : []),
		removeCards(state.hands[1], seat === 1 ? played : []),
		removeCards(state.hands[2], seat === 2 ? played : []),
		removeCards(state.hands[3], seat === 3 ? played : []),
	];
	const firstPlay = state.firstPlay && prepared.action.type !== 'play';

	let result: BigTwoResult | null = null;
	const winner = trick.outSeat;
	if (winner !== null) {
		const remaining = hands.map((hand) => hand.length);
		result = {
			winner: winner as SeatIndex,
			remaining,
			deltas: scoreRound(remaining, winner as SeatIndex),
		};
	}
	return { ok: true, state: { hands, trick, firstPlay, result } };
}
