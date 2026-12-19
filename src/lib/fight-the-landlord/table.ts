/**
 * Pure Fight the Landlord table transitions (HPA-1066). Stake selection, an
 * active hand and a finished result are distinct phases carrying one numeric
 * balance; the chosen stake locks at Deal, a mid-hand abandonment returns to
 * stake selection with the balance unchanged, an all-passed deal redeals at
 * the same stake, and only the single transition into finished produces a
 * settlement. `multiplierBreakdown` projects the engine's multiplier fields
 * into the per-seat chips the multiplier box displays. No DOM, timers,
 * storage or wallet calls — the browser client drives these transitions and
 * owns persistence, bot pacing and settlement wiring.
 */

import { applyAction, createLandlordHand } from './game';
import type {
	LandlordAction,
	LandlordHandState,
	LandlordRejection,
	LandlordSeat,
	LandlordTurnView,
} from './types';

/** Selectable chip stakes; the balance must cover `64 * stake` to deal. */
export const STAKES = [1, 5, 10] as const;

/** Why a stake cannot be used: off the board, or the balance cannot absorb a 64-point loss. */
export type StakeError = 'invalid-stake' | 'insufficient-balance';

/**
 * The stake board and the final Deal check share this guard: a Landlord at
 * the ×32 cap loses 64 points, so the balance must cover `64 * stake` chips.
 */
export function stakeError(stake: number, balance: number): StakeError | null {
	if (!(STAKES as readonly number[]).includes(stake)) return 'invalid-stake';
	if (balance < 64 * stake) return 'insufficient-balance';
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
			/** The active hand: bidding, trick play or the all-passed terminal. */
			readonly hand: LandlordHandState;
	  }
	| {
			readonly phase: 'finished';
			/** Post-hand balance after applying netDelta exactly once. */
			readonly balance: number;
			readonly stake: number;
			/** Final hand state; its trick lead and result remain for display. */
			readonly hand: LandlordHandState;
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
			hand: createLandlordHand(rng),
		},
	};
}

/** Why a hand cannot be redealt: there is no all-passed deal to replace. */
export type RedealRejection = 'no-all-passed-hand';

export type RedealResult =
	| { readonly ok: true; readonly session: TableSession }
	| { readonly ok: false; readonly reason: RedealRejection };

/**
 * Replace an all-passed deal with the next deal number at the same locked
 * stake and balance; it never settles.
 */
export function redeal(session: TableSession, rng: () => number = Math.random): RedealResult {
	if (session.phase !== 'playing' || session.hand.phase !== 'all-passed') {
		return { ok: false, reason: 'no-all-passed-hand' };
	}
	return {
		ok: true,
		session: {
			phase: 'playing',
			balance: session.balance,
			stake: session.stake,
			hand: createLandlordHand(rng, session.hand.dealNumber + 1),
		},
	};
}

/** Table-level action rejection: the engine's own reasons plus no active hand. */
export type ActRejection = LandlordRejection | 'no-active-hand';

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
 * display. Moving into all-passed carries `settlement: null`, and further
 * actions on the finished session are rejected without a settlement.
 */
export function act(session: TableSession, seat: LandlordSeat, action: LandlordAction): ActResult {
	if (session.phase !== 'playing') return { ok: false, reason: 'no-active-hand' };
	const applied = applyAction(session.hand, seat, action);
	if (!applied.ok) return { ok: false, reason: applied.reason };
	if (applied.state.phase !== 'result') {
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

/**
 * After a finished hand, or on abandoning a mid-hand deal (bidding, trick
 * play or all-passed), start a new stake selection carrying the balance; no
 * settlement is produced either way.
 */
export function newHand(session: TableSession): TableSession {
	if (session.phase === 'selecting') return session;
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

/** The multiplier box's per-seat chips for one decision view, or null while hidden. */
export interface MultiplierBreakdown {
	/** The factor applied to the base stake: always the engine's own total. */
	readonly total: number;
	readonly bid: number;
	readonly bombFactor: number;
	readonly landlordFactor: number;
	readonly springFactor: number;
	/**
	 * Whether `bid × bombFactor × springFactor` exceeds the engine's hand
	 * multiplier (which the ×32 cap bounds), so the caption must lead with
	 * "Hand capped at ×32" even though `total` stays the engine's.
	 */
	readonly capped: boolean;
}

/**
 * The multiplier box projection from the given seat's view (the client passes
 * seat 0's). Hidden before the first positive bid and after an all-pass.
 * While bidding only the bid chip exists; from the award on, the Landlord
 * pays or collects double, bombs and rockets double as they happen, and a
 * spring or anti-spring doubles once at the result.
 */
export function multiplierBreakdown(view: LandlordTurnView): MultiplierBreakdown | null {
	switch (view.phase) {
		case 'bidding':
			if (view.highBid === 0) return null;
			return {
				total: view.highBid,
				bid: view.highBid,
				bombFactor: 1,
				landlordFactor: 1,
				springFactor: 1,
				capped: false,
			};
		case 'all-passed':
			return null;
		case 'playing': {
			const landlordFactor = view.seat === view.landlordSeat ? 2 : 1;
			const bombFactor = 2 ** view.bombCount;
			return {
				total: view.multiplier * landlordFactor,
				bid: view.winningBid,
				bombFactor,
				landlordFactor,
				springFactor: 1,
				capped: view.winningBid * bombFactor > view.multiplier,
			};
		}
		case 'result': {
			const landlordFactor = view.seat === view.landlordSeat ? 2 : 1;
			const bombFactor = 2 ** view.bombCount;
			const springFactor = view.result.springKind === 'none' ? 1 : 2;
			return {
				total: view.result.finalMultiplier * landlordFactor,
				bid: view.result.winningBid,
				bombFactor,
				landlordFactor,
				springFactor,
				capped: view.result.winningBid * bombFactor * springFactor > view.result.finalMultiplier,
			};
		}
	}
}
