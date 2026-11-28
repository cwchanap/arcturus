/**
 * Guest practice-chip reset eligibility for the Baccarat page. The page owns
 * the deal-in-flight flag; the domain owns the phase and its staged bets.
 * A pending deal animation must never race a balance reset, an in-flight
 * `'resolution'` is not yet safe, and staged wagers block a clean reset.
 */
export function canResetBaccaratGuest(input: {
	dealInFlight: boolean;
	phase: 'betting' | 'dealing' | 'playerThird' | 'bankerThird' | 'resolution';
	activeBetCount: number;
}): boolean {
	if (input.dealInFlight) return false;
	if (input.phase === 'betting') return input.activeBetCount === 0;
	// A finished 'resolution' is safe: the round outcome is settled locally and
	// the page returns to betting (via its new-round cleanup) before adopting.
	return input.phase === 'resolution';
}
