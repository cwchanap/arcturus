import { canOfferGuestReset, DEFAULT_GUEST_GAME_BALANCE } from '../public-game-session';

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

export function shouldShowIdleBaccaratGuestReset(input: {
	dealInFlight: boolean;
	phase: 'betting' | 'dealing' | 'playerThird' | 'bankerThird' | 'resolution';
	activeBetCount: number;
}): boolean {
	return input.phase !== 'resolution' && canResetBaccaratGuest(input);
}

export type BaccaratGuestResetOutcome = 'applied' | 'blocked' | 'refused';

/**
 * The page's guarded reset sequence in one seam so the client path (not just
 * the predicate) can be exercised: eligibility first, back to betting when a
 * finished resolution offers the reset, adopt into the domain, and persist
 * only on success — a refused reset never writes a bankroll the UI does not
 * show.
 */
export function applyBaccaratGuestReset(input: {
	isGuestMode: boolean;
	dealInFlight: boolean;
	phase: 'betting' | 'dealing' | 'playerThird' | 'bankerThird' | 'resolution';
	activeBetCount: number;
	getBalance: () => number;
	returnToBetting: () => void;
	setBalance: (balance: number) => boolean;
	/** The page's baseline adoption (e.g. serverSyncedBalance) runs before persistence. */
	updateBaseline: () => void;
	resetBankroll: () => number;
}): BaccaratGuestResetOutcome {
	if (!input.isGuestMode) return 'blocked';
	if (
		!canResetBaccaratGuest({
			dealInFlight: input.dealInFlight,
			phase: input.phase,
			activeBetCount: input.activeBetCount,
		})
	) {
		return 'blocked';
	}
	if (!canOfferGuestReset(true, input.getBalance())) return 'blocked';
	// The domain only adopts balances while betting.
	if (input.phase === 'resolution') input.returnToBetting();
	// Adopt first: persisting before the adoption check would leave a stored
	// reset the on-screen balance never showed.
	if (!input.setBalance(DEFAULT_GUEST_GAME_BALANCE)) return 'refused';
	// Strict order: adopt (setter + baseline) → persist → the caller renders.
	// Persisting before the baseline update could let a concurrent guest write
	// restore the old balance over the fresh reset.
	input.updateBaseline();
	input.resetBankroll();
	return 'applied';
}

/**
 * The page's DOM wiring in one seam so the client-path test exercises the
 * real binding: both reset entries are found via getElementById, the guarded
 * reset runs, and only an applied reset dismisses the insufficient-chips
 * overlay and refreshes the page UI.
 */
export function bindBaccaratGuestReset(input: {
	buildResetInput: () => Parameters<typeof applyBaccaratGuestReset>[0];
	refreshUI: () => void;
}): void {
	for (const buttonId of ['btn-guest-reset', 'btn-guest-reset-overlay', 'btn-guest-reset-result']) {
		const button = document.getElementById(buttonId);
		if (!(button instanceof HTMLButtonElement)) continue;
		button.addEventListener('click', () => {
			if (applyBaccaratGuestReset(input.buildResetInput()) !== 'applied') return;
			const overlay = document.getElementById('insufficient-chips-overlay');
			if (overlay) {
				overlay.classList.add('hidden');
				overlay.classList.remove('flex');
			}
			const status = document.getElementById('game-status');
			if (status) {
				status.classList.add('hidden');
				status.textContent = '';
			}
			input.refreshUI();
		});
	}
}
