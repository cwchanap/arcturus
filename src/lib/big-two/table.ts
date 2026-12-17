/**
 * Pure Big Two table transitions (HPA-1064). Stake selection, an active hand
 * and a finished result are distinct phases carrying one numeric balance; the
 * chosen stake locks at Deal and only the single transition into finished
 * produces a settlement. No DOM, timers, storage or wallet calls — the browser
 * client drives these transitions and owns persistence and bot scheduling.
 */

import { applyAction, createBigTwoHand } from './game';
import type { BigTwoAction, BigTwoHandState, BigTwoRejection, SeatIndex } from './types';

/** Selectable chip stakes; the balance must cover `39 * stake` to deal. */
export const STAKES = [1, 5, 10, 25] as const;

/** Why a stake cannot be used: off the board, or the balance cannot absorb a 39-point loss. */
export type StakeError = 'invalid-stake' | 'insufficient-balance';

/**
 * The stake board and the final Deal check share this guard: a maximum loss
 * is 39 points, so the balance must cover `39 * stake` chips.
 */
export function stakeError(stake: number, balance: number): StakeError | null {
	if (!(STAKES as readonly number[]).includes(stake)) return 'invalid-stake';
	if (balance < 39 * stake) return 'insufficient-balance';
	return null;
}

/**
 * One table's immutable state. Every transition returns a new session and
 * nothing mutates, so stale references (e.g. captured bot callbacks) are
 * always detectable by identity.
 */
export type TableSession =
	| {
			readonly phase: 'selecting';
			readonly balance: number;
			readonly stake: number | null;
	  }
	| {
			readonly phase: 'playing';
			readonly balance: number;
			/** Locked at Deal; the dealt hand always settles at this stake. */
			readonly stake: number;
			readonly hand: BigTwoHandState;
	  }
	| {
			readonly phase: 'finished';
			/** Post-hand balance after applying netDelta exactly once. */
			readonly balance: number;
			readonly stake: number;
			/** Final hand state; its trick lead and result remain for display. */
			readonly hand: BigTwoHandState;
			/** Signed chips for seat 0: `result.deltas[0] * stake`. */
			readonly netDelta: number;
	  };

/** Start a table at the given numeric balance in the stake-selection phase. */
export function createTable(balance: number): TableSession {
	return { phase: 'selecting', balance, stake: null };
}

/** Choose the stake; an invalid or unaffordable stake leaves the session unchanged. */
export function selectStake(session: TableSession, stake: number): TableSession {
	if (session.phase !== 'selecting' || stakeError(stake, session.balance) !== null) return session;
	return { ...session, stake };
}

/** Why a hand cannot be dealt: no stake selection, or one stakeError rejects. */
export type DealRejection = StakeError | 'stake-required';

export type DealResult =
	| { readonly ok: true; readonly session: TableSession }
	| { readonly ok: false; readonly reason: DealRejection };

/** Lock the stake at Deal and deal a fresh hand; the balance never changes. */
export function deal(session: TableSession, rng: () => number = Math.random): DealResult {
	if (session.phase !== 'selecting' || session.stake === null) {
		return { ok: false, reason: 'stake-required' };
	}
	const error = stakeError(session.stake, session.balance);
	if (error !== null) return { ok: false, reason: error };
	return {
		ok: true,
		session: {
			phase: 'playing',
			balance: session.balance,
			stake: session.stake,
			hand: createBigTwoHand(rng),
		},
	};
}

/** Table-level action rejection: the engine's own reasons plus no active hand. */
export type ActRejection = BigTwoRejection | 'no-active-hand';

/** Chips settled for seat 0 on the single transition into finished. */
export interface Settlement {
	readonly netDelta: number;
	readonly balance: number;
}

export type ActResult =
	| {
			readonly ok: true;
			readonly session: TableSession;
			/** Non-null only when this action finished the hand; never again afterwards. */
			readonly settlement: Settlement | null;
	  }
	| { readonly ok: false; readonly reason: ActRejection };

/**
 * Apply one seat's action to an active hand; rejections leave the session
 * untouched. The engine owns turns, combinations, trick resets and scoring —
 * the table only computes `netDelta = result.deltas[0] * stake` once, on the
 * single transition into finished, and keeps the final lead and result for
 * display. Further actions on the finished session are rejected without a
 * settlement.
 */
export function act(session: TableSession, seat: SeatIndex, action: BigTwoAction): ActResult {
	if (session.phase !== 'playing') return { ok: false, reason: 'no-active-hand' };
	const applied = applyAction(session.hand, seat, action);
	if (!applied.ok) return { ok: false, reason: applied.reason };
	if (applied.state.result === null) {
		return { ok: true, session: { ...session, hand: applied.state }, settlement: null };
	}
	const netDelta = applied.state.result.deltas[0]! * session.stake;
	const balance = session.balance + netDelta;
	return {
		ok: true,
		session: { phase: 'finished', balance, stake: session.stake, hand: applied.state, netDelta },
		settlement: { netDelta, balance },
	};
}

/** After a finished hand, start a new stake selection carrying the post-hand balance. */
export function newHand(session: TableSession): TableSession {
	if (session.phase !== 'finished') return session;
	return { phase: 'selecting', balance: session.balance, stake: null };
}

/**
 * Adopt an authoritative balance (the wallet or a guest reset reporting one).
 * Only the balance is replaced; the phase is preserved, so a finished hand
 * keeps its final lead, result and netDelta on screen (its banner then shows
 * the adopted balance), an active hand stays active with its stake locked,
 * and a selection session keeps today's semantics: the chosen stake survives
 * only if the new balance still covers it.
 */
export function adoptBalance(session: TableSession, balance: number): TableSession {
	if (session.phase !== 'selecting') return { ...session, balance };
	const stake =
		session.stake !== null && stakeError(session.stake, balance) === null ? session.stake : null;
	return { ...session, balance, stake };
}
