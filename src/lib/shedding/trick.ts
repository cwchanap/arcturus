/**
 * Shared trick core for shedding-type games (Big Two, future Landlord).
 *
 * Pure turn/pass/lead bookkeeping parameterized by the play payload and the
 * caller's beat predicate. Deliberately game-neutral: no Card import, card
 * counts, rank comparison, bidding, scoring, teams, inactive-seat skipping
 * or game lifecycle here — the caller owns those rules.
 */

/** A trick lead carries its play and the seat that authored it. */
export interface TrickLead<Play> {
	play: Play;
	seat: number;
}

/** Current trick state. Never mutated in place; transitions return new state. */
export interface TrickState<Play> {
	seatCount: number;
	turn: number;
	lead: TrickLead<Play> | null;
	passes: number;
	outSeat: number | null;
}

/** A seat either passes or plays an already-evaluated payload. */
export type TrickAction<Play> = { type: 'pass' } | { type: 'play'; play: Play; goesOut: boolean };

/** All reasons the trick core rejects an action. */
export type TrickRejection =
	'not-your-turn' | 'hand-over' | 'cannot-pass-on-lead' | 'does-not-beat';

/** Caller-owned beat predicate; the core imposes no equal-count rule. */
export type TrickBeats<Play> = (play: Play, incumbent: Play) => boolean;

/** Result of applying an action to the trick. */
export type AdvanceTrickResult<Play> =
	{ ok: true; state: TrickState<Play> } | { ok: false; rejection: TrickRejection };

/** Start a fresh trick: no lead, no passes, nobody out, given seat to act. */
export function createTrick<Play>(seatCount: number, openingSeat: number): TrickState<Play> {
	if (!Number.isInteger(seatCount) || seatCount < 2) {
		throw new RangeError('seatCount must be an integer of at least 2');
	}
	if (!Number.isInteger(openingSeat) || openingSeat < 0 || openingSeat >= seatCount) {
		throw new RangeError('openingSeat must be an integer within the seat range');
	}
	return { seatCount, turn: openingSeat, lead: null, passes: 0, outSeat: null };
}

/**
 * Terminal/turn precedence shared by every entry check: once a seat has gone
 * out the hand is over ('hand-over' wins), otherwise only the current seat
 * may act. The sole implementation of these two checks.
 */
export function checkTrickTurn<Play>(state: TrickState<Play>, seat: number): TrickRejection | null {
	if (state.outSeat !== null) return 'hand-over';
	if (seat !== state.turn) return 'not-your-turn';
	return null;
}

/** Validate an action without mutating anything. Caller owns payload rules. */
export function checkTrickAction<Play>(
	state: TrickState<Play>,
	seat: number,
	action: TrickAction<Play>,
	beats: TrickBeats<Play>,
): TrickRejection | null {
	const turnRejection = checkTrickTurn(state, seat);
	if (turnRejection) return turnRejection;
	if (action.type === 'pass') {
		if (!state.lead) return 'cannot-pass-on-lead';
		return null;
	}
	if (state.lead && !beats(action.play, state.lead.play)) return 'does-not-beat';
	return null;
}

/**
 * Apply an action. Calls checkTrickAction once; on success returns the new
 * state. Every successful play — including the winning (goesOut) play — sets
 * the lead and clears passes. A goesOut play freezes the turn on the winner
 * (no further action is legal); otherwise turn advances modulo seatCount. A
 * pass advances the actor, or after seatCount − 1 consecutive passes clears
 * the lead and returns turn to the former lead author.
 */
export function advanceTrick<Play>(
	state: TrickState<Play>,
	seat: number,
	action: TrickAction<Play>,
	beats: TrickBeats<Play>,
): AdvanceTrickResult<Play> {
	const rejection = checkTrickAction(state, seat, action, beats);
	if (rejection) return { ok: false, rejection };

	if (action.type === 'pass') {
		const passes = state.passes + 1;
		const lead = state.lead;
		if (lead && passes === state.seatCount - 1) {
			return { ok: true, state: { ...state, turn: lead.seat, lead: null, passes: 0 } };
		}
		return { ok: true, state: { ...state, turn: (seat + 1) % state.seatCount, passes } };
	}

	const nextLead = { play: action.play, seat };
	if (action.goesOut) {
		return { ok: true, state: { ...state, lead: nextLead, passes: 0, outSeat: seat } };
	}
	return {
		ok: true,
		state: { ...state, lead: nextLead, passes: 0, turn: (seat + 1) % state.seatCount },
	};
}
