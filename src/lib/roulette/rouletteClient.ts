import { RouletteGame } from './RouletteGame';
import { RouletteUIRenderer } from './RouletteUIRenderer';
import { CHIP_DENOMINATIONS, SPIN_ANIMATION_MS } from './constants';
import type { BetType, RouletteBet, RouletteGameState, SpinResult } from './types';
import type { AchievementId } from '../achievements/types';
import {
	GUEST_CLIENT_USER_ID,
	canOfferGuestReset,
	isGuestModeValue,
	loadGuestBankroll,
	persistGuestBankroll,
	resetGuestBankroll,
	shouldSyncAccountChips,
} from '../public-game-session';
import { canResetRouletteGuest } from './guestReset';
import {
	isNonCommittedSpinRejection,
	messageForSpinRejection,
	SpinHttpError,
} from './spin-error-classification';
import { getDocumentLocale } from '../i18n/locale';
import { formatChips } from '../i18n/messages/common';
import { rouletteTranslator } from '../i18n/messages/roulette';
import { celebrateWin } from '../celebration/index';

const SPIN_FETCH_TIMEOUT_MS = 15_000;
const BALANCE_FETCH_TIMEOUT_MS = 15_000;

type SpinResponse = {
	duplicate?: boolean;
	newBalance: number;
	winningNumber?: number;
	netDelta?: number;
	results?: SpinResult['results'];
	newAchievements?: Array<{ id: AchievementId; icon: string }>;
};

/** Wire the authoritative Roulette route to the browser UI. */
export function initRouletteClient(): void {
	const root = document.getElementById('roulette-root');
	if (!root) throw new Error('roulette-root not found');

	// Browser locale handoff: AppLayout writes data-locale on <html>.
	const locale = getDocumentLocale(root.ownerDocument);
	const t = rouletteTranslator(locale);

	const initialBalance = Number(root.dataset.initialBalance ?? 1000);
	const userId = root.dataset.userId ?? GUEST_CLIENT_USER_ID;
	const isGuestMode = isGuestModeValue(root.dataset.guestMode);
	const gameKey = 'roulette';
	const restoredGuestBalance = isGuestMode
		? loadGuestBankroll(gameKey, userId, initialBalance)
		: initialBalance;

	const game = new RouletteGame({ initialBalance: restoredGuestBalance });
	const ui = new RouletteUIRenderer();
	const sessionKey = `roulette-session:${userId}`;

	const betsDroppedOnRefresh = restoreSavedSession(
		game,
		sessionKey,
		isGuestMode ? undefined : initialBalance,
	);

	const restoredChip = game.getSelectedChipAmount();
	if (CHIP_DENOMINATIONS.includes(restoredChip as (typeof CHIP_DENOMINATIONS)[number])) {
		ui.setSelectedChip(restoredChip);
	}
	ui.update(game.getState());

	const restoredState = game.getState();
	if (
		restoredState.phase === 'settled' &&
		restoredState.lastSpin &&
		typeof restoredState.lastSpin.winningNumber === 'number' &&
		Array.isArray(restoredState.lastSpin.results)
	) {
		ui.showResult(restoredState.lastSpin);
	}

	function persistSession(): void {
		if (isGuestMode) persistGuestBankroll(gameKey, userId, game.getBalance());
		try {
			localStorage.setItem(sessionKey, JSON.stringify(game.getState()));
		} catch {
			// Storage is optional; the game remains usable when it is unavailable.
		}
	}

	function updateAndPersist(): void {
		ui.update(game.getState());
		updateGuestResetVisibility();
		persistSession();
	}

	// Reveal the settled round in one paint: the wheel keeps its suspense
	// animation for SPIN_ANIMATION_MS, then balance, result and controls
	// appear together.
	function revealSpin(spinResult: SpinResult): void {
		ui.update(game.getState());
		ui.showResult(spinResult);
	}

	// True between the wheel animation start and its reveal; resets and
	// balance mutations must not race the pending result.
	let revealPending = false;

	function animateAndScheduleReveal(
		spinResult: SpinResult,
		newAchievements?: SpinResponse['newAchievements'],
	): void {
		ui.animateWheel(spinResult.winningNumber);
		revealPending = true;
		let revealed = false;
		let revealTimer: ReturnType<typeof setTimeout> | null = null;
		let offWheelSettled: (() => void) | null = null;
		const reveal = (): void => {
			if (revealed) return;
			revealed = true;
			revealPending = false;
			if (revealTimer !== null) clearTimeout(revealTimer);
			offWheelSettled?.();
			updateGuestResetVisibility();
			revealSpin(spinResult);
			// The `revealed` guard makes this single-fire, and restore/hydration
			// paths never reach this closure, so a rehydrated spin never celebrates.
			celebrateWin({ win: spinResult.netDelta, stake: spinResult.totalBet });
			// The toast is part of the reveal: announcing an earned achievement
			// early would leak the outcome while the wheel still spins.
			if (newAchievements?.length) {
				window.dispatchEvent(
					new CustomEvent('achievement-earned', {
						detail: { achievements: newAchievements },
					}),
				);
			}
		};
		// Under prefers-reduced-motion the CSS transition collapses to ~0ms;
		// reveal on transitionend so the controls aren't locked for the full
		// SPIN_ANIMATION_MS. The timeout stays as fallback when no transition
		// runs (hidden element, unsupported environment).
		offWheelSettled = ui.onWheelSettled(reveal);
		revealTimer = setTimeout(reveal, SPIN_ANIMATION_MS);
	}

	let messageTimer: ReturnType<typeof setTimeout> | null = null;

	function showMessage(message: string): void {
		const el = document.getElementById('game-message');
		if (!el) return;
		el.textContent = message;
		if (messageTimer !== null) clearTimeout(messageTimer);
		messageTimer = setTimeout(() => {
			messageTimer = null;
			el.textContent = '';
		}, 3_000);
	}

	function showSpinResult(
		data: SpinResponse,
		syncId: string,
		bets: RouletteBet[],
		totalBet: number,
	): void {
		if (
			typeof data.winningNumber !== 'number' ||
			typeof data.netDelta !== 'number' ||
			!Number.isFinite(data.newBalance) ||
			!Array.isArray(data.results)
		) {
			throw new Error('INVALID_SPIN_RESPONSE');
		}
		const spinResult: SpinResult = {
			winningNumber: data.winningNumber,
			bets,
			totalBet,
			totalPayout: data.netDelta + totalBet,
			netDelta: data.netDelta,
			results: data.results,
			timestamp: Date.now(),
			syncId,
			newBalance: data.newBalance,
		};
		game.applySettlement(spinResult);
		persistSession();
		animateAndScheduleReveal(spinResult, data.newAchievements);
	}

	function adoptDuplicateBalance(data: SpinResponse): void {
		if (!Number.isFinite(data.newBalance)) throw new Error('INVALID_SPIN_RESPONSE');
		game.setBalance(data.newBalance);
		game.discardActiveBets();
		ui.clearResult();
		ui.update(game.getState());
		persistSession();
		showMessage(t('duplicateBalance'));
	}

	async function handleUncertainSpin(): Promise<void> {
		const serverBalance = await fetchBalance();
		if (serverBalance !== null) game.setBalance(serverBalance);
		// No winning number can be reconstructed from a lost response. Clear the
		// unresolved wager and return to betting even when balance refresh fails;
		// the next page load remains authoritative.
		game.discardActiveBets();
		ui.clearResult();
		ui.update(game.getState());
		persistSession();
		showMessage(serverBalance === null ? t('unavailableRefresh') : t('unavailableSynced'));
	}

	async function handleRejectedSpin(error: SpinHttpError): Promise<void> {
		if (error.message === 'INSUFFICIENT_BALANCE') {
			const serverBalance = await fetchBalance();
			if (serverBalance !== null) game.setBalance(serverBalance);
			game.discardActiveBets();
		} else {
			game.abortSpin();
		}
		ui.update(game.getState());
		persistSession();
		showMessage(messageForSpinRejection(error, locale));
	}

	// Chip selection — sync UI and game state, then persist the preference.
	document.querySelectorAll('.chip-select').forEach((btn) => {
		btn.addEventListener('click', () => {
			const amount = Number((btn as HTMLElement).dataset.amount);
			ui.setSelectedChip(amount);
			game.setSelectedChipAmount(amount);
			persistSession();
		});
	});

	// Betting table — the bet cells are native <button>s, so click covers
	// keyboard activation. The domain reports placement failures as stable
	// English strings; translate them here at the presentation boundary (the
	// wire/domain values stay language-neutral).
	const betPlacementErrorText = (error: string | undefined): string => {
		if (!error) return t('cannotPlaceBet');
		if (error === 'Insufficient chips') return t('errorInsufficientChips');
		const perPosition = error.match(/^Max (\d+) per position \((\d+) remaining\)/);
		if (perPosition)
			return t('errorMaxPerPosition', { max: perPosition[1], remaining: perPosition[2] });
		const maxBets = error.match(/^Max (\d+) bets per spin$/);
		if (maxBets) return t('errorMaxBets', { max: maxBets[1] });
		const maxTotal = error.match(/^Max total bet is (\d+)$/);
		if (maxTotal) {
			return t('errorMaxTotal', {
				max: formatChips(Number(maxTotal[1]), locale),
			});
		}
		return t('cannotPlaceBet');
	};

	document.querySelectorAll<HTMLElement>('[data-bet-type]').forEach((el) => {
		const placeBetFromCell = () => {
			if (game.getState().phase !== 'betting') return;
			const type = el.dataset.betType as BetType;
			const target = el.dataset.betTarget !== undefined ? Number(el.dataset.betTarget) : undefined;
			const result = game.placeBet(type, ui.getSelectedChipAmount(), target);
			if (!result.success) showMessage(betPlacementErrorText(result.error));
			updateAndPersist();
		};
		el.addEventListener('click', placeBetFromCell);
	});

	document.getElementById('active-bets')?.addEventListener('click', (event) => {
		if (game.getState().phase !== 'betting') return;
		const target = event.target as HTMLElement;
		const betEntry = target.closest('[id^="active-bet-"]');
		if (!betEntry) return;
		game.removeBet(betEntry.id.replace('active-bet-', ''));
		updateAndPersist();
	});

	document.getElementById('clear-bets-button')?.addEventListener('click', () => {
		game.clearBets();
		updateAndPersist();
	});

	document.getElementById('spin-button')?.addEventListener('click', async () => {
		if (revealPending) return;
		if (game.getState().phase !== 'betting') return;
		const syncId =
			typeof crypto !== 'undefined' && crypto.randomUUID
				? crypto.randomUUID()
				: `spin-${Date.now()}-${Math.random().toString(36).slice(2)}`;

		try {
			if (shouldSyncAccountChips({ isGuestMode })) {
				const bets = game.beginSpin();
				const totalBet = bets.reduce((sum, bet) => sum + bet.amount, 0);
				ui.update(game.getState());
				const { response, done } = await fetchSpin(syncId, bets, totalBet);
				try {
					const data = (await response.json()) as SpinResponse;
					if (!response.ok) {
						const errorValue = (data as { error?: unknown }).error;
						throw new SpinHttpError(
							response.status,
							typeof errorValue === 'string' ? errorValue : `HTTP ${response.status}`,
						);
					}
					if (data.duplicate) {
						adoptDuplicateBalance(data);
						return;
					}
					showSpinResult(data, syncId, bets, totalBet);
				} finally {
					done();
				}
			} else {
				// The guest domain settles synchronously; hold the visible game on
				// the pre-spin snapshot in 'spinning' so no control is actionable
				// while the wheel animates.
				const preSpinState = game.getState();
				ui.update({ ...preSpinState, phase: 'spinning' });
				const winningNumber = generateLocalWinningNumber();
				const spinResult = game.spinGuest(winningNumber);
				spinResult.syncId = syncId;
				persistSession();
				animateAndScheduleReveal(spinResult);
			}
		} catch (error) {
			console.error('[ROULETTE] Spin failed:', error);
			if (error instanceof SpinHttpError && isNonCommittedSpinRejection(error)) {
				await handleRejectedSpin(error);
			} else if (shouldSyncAccountChips({ isGuestMode }) && game.getState().phase === 'spinning') {
				await handleUncertainSpin();
			} else if (game.getState().phase === 'spinning') {
				game.abortSpin();
				ui.update(game.getState());
			} else {
				// The guest domain settles or throws synchronously without ever
				// entering 'spinning', and an authenticated failure after
				// applySettlement lands on 'settled'. Neither is covered by the
				// 'spinning' recovery above: re-render the real state so the
				// presentation-only 'spinning' paint can't lock every control.
				const state = game.getState();
				ui.update(state);
				if (state.phase === 'settled' && state.lastSpin) ui.showResult(state.lastSpin);
			}
		}
	});

	document.getElementById('new-round-button')?.addEventListener('click', () => {
		// A reveal still in flight owns the table: reopening betting now would
		// let a second spin start and its reveal would clear the shared flag
		// before this round's result is shown.
		if (revealPending) return;
		game.newRound();
		ui.clearResult();
		updateAndPersist();
	});

	// Guest practice-chip reset: local-only restore of the anonymous bankroll
	// to the default practice balance. Never races a pending wheel reveal and
	// never sweeps live bets off the table; persistSession() updates both the
	// bankroll key and the session snapshot so a reload cannot restore the old
	// balance.
	const guestResetBtn = document.getElementById('btn-guest-reset') as HTMLButtonElement | null;
	const guestResetCaption = document.getElementById('btn-guest-reset-caption');
	function updateGuestResetVisibility(): void {
		if (!guestResetBtn) return;
		const state = game.getState();
		guestResetBtn.hidden =
			!isGuestMode ||
			revealPending ||
			state.phase === 'spinning' ||
			state.activeBets.length > 0 ||
			!canOfferGuestReset(true, game.getBalance());
		if (guestResetCaption) guestResetCaption.hidden = guestResetBtn.hidden;
	}
	guestResetBtn?.addEventListener('click', () => {
		if (!isGuestMode) return;
		const state = game.getState();
		if (!canResetRouletteGuest({ revealPending, activeBetCount: state.activeBets.length })) {
			return;
		}
		if (state.phase === 'spinning' || !canOfferGuestReset(true, game.getBalance())) return;
		try {
			localStorage.removeItem(sessionKey);
		} catch (error) {
			console.warn('[ROULETTE] Unable to remove saved session:', error);
		}
		game.setBalance(resetGuestBankroll(gameKey, userId));
		game.discardActiveBets();
		ui.clearResult();
		updateAndPersist();
		showMessage(t('messageHint'));
	});
	updateGuestResetVisibility();

	if (betsDroppedOnRefresh) showMessage(t('betsClearedOnRefresh'));
}

async function fetchSpin(
	syncId: string,
	bets: SpinResult['bets'],
	totalBet: number,
): Promise<{ response: Response; done: () => void }> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), SPIN_FETCH_TIMEOUT_MS);
	try {
		const response = await fetch('/api/roulette/spin', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ syncId, bets, totalBet }),
			signal: controller.signal,
		});
		return { response, done: () => clearTimeout(timer) };
	} catch (error) {
		clearTimeout(timer);
		throw error;
	}
}

async function fetchBalance(): Promise<number | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), BALANCE_FETCH_TIMEOUT_MS);
	try {
		const response = await fetch('/api/chips/balance', { signal: controller.signal });
		if (!response.ok) return null;
		const data = (await response.json()) as { balance?: unknown };
		return typeof data.balance === 'number' && Number.isFinite(data.balance) ? data.balance : null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

function generateLocalWinningNumber(): number {
	const buf = new Uint8Array(1);
	const LIMIT = 222;
	do {
		crypto.getRandomValues(buf);
	} while (buf[0] >= LIMIT);
	return buf[0] % 37;
}

/** Restore only safe local state; an in-flight spin is intentionally dropped. */
function restoreSavedSession(game: RouletteGame, key: string, balanceOverride?: number): boolean {
	try {
		const raw = localStorage.getItem(key);
		if (!raw) return false;
		const parsed = JSON.parse(raw) as Partial<RouletteGameState>;
		if (!parsed || typeof parsed !== 'object') return false;
		if (parsed.phase === 'spinning') {
			localStorage.removeItem(key);
			return balanceOverride !== undefined;
		}
		if (balanceOverride !== undefined) {
			if (
				parsed.phase !== 'settled' ||
				!Array.isArray(parsed.activeBets) ||
				parsed.activeBets.length > 0
			) {
				const hadBets = parsed.phase === 'betting' && parsed.activeBets?.length;
				localStorage.removeItem(key);
				return Boolean(hadBets);
			}
		}
		if (!game.restoreState(parsed)) return false;
		if (balanceOverride !== undefined) game.setBalance(balanceOverride);
		return false;
	} catch {
		return false;
	}
}
