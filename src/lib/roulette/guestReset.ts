/**
 * Guest practice-chip reset eligibility for the Roulette page. The page owns
 * the pending-reveal flag (the wheel keeps animating after the domain has
 * settled); the caller also re-checks guest mode, the shared balance
 * eligibility, and that no bets remain on the table.
 */
export function canResetRouletteGuest(input: {
	revealPending: boolean;
	activeBetCount: number;
}): boolean {
	return !input.revealPending && input.activeBetCount === 0;
}
