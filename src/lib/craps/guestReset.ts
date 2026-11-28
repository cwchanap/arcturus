/**
 * Guest practice-chip reset eligibility for the Craps page. Live contract
 * bets are never discarded and a pending roll animation blocks any balance
 * mutation; the caller also re-checks guest mode and the shared balance
 * eligibility at click time.
 */
export function canResetCrapsGuest(input: {
	rollInFlight: boolean;
	activeBetCount: number;
}): boolean {
	return !input.rollInFlight && input.activeBetCount === 0;
}
