import type { WalletFeatId } from '../achievements/achievement-rules';
import type { GameType } from '../game-stats/types';
import {
	canOfferGuestReset,
	isGuestModeValue,
	loadGuestBankroll,
	persistGuestBankroll,
	resetGuestBankroll,
} from '../public-game-session';
import { getDocumentLocale } from '../i18n/locale';
import { formatChips } from '../i18n/messages/common';
import { fetchJsonWithTimeout } from '../fetch-with-timeout';
import { readWalletAccountBindingMeta } from './account-binding';
import { createSettlementGate } from './settlement-gate';
import { ensureSettlementRecoveryControls, presentSettlementRecovery } from './settlement-recovery';
import { newSettlementId } from './settlement-id';
import type { SettleRoundCommand, SettleRoundResult } from './types';

/**
 * Build the wallet settlement command for one completed net round of a public
 * game. The sign of `netDelta` derives the win/loss stats: positive is one
 * win, negative is one loss, zero is a push. Games that need different stats
 * semantics do not use this helper.
 */
export function buildRoundSettlementCommand(
	game: GameType,
	settlementId: string,
	netDelta: number,
	feats?: readonly WalletFeatId[],
): SettleRoundCommand {
	return {
		settlementId,
		game,
		delta: netDelta,
		// Omitted when not earned so unearned rounds never carry a feats key.
		...(feats && feats.length > 0 ? { feats } : {}),
		stats: {
			rounds: 1,
			wins: netDelta > 0 ? 1 : 0,
			losses: netDelta < 0 ? 1 : 0,
			biggestWin: Math.max(netDelta, 0),
		},
	};
}

export type PublicGameSettlementMessages = {
	failed: string;
	retrying: string;
	retryFailed: string;
	retryLabel: string;
};

const ACCOUNT_BALANCE_REFRESH_TIMEOUT_MS = 15_000;

export interface PublicGameSettlementController {
	readonly isGuestMode: boolean;
	readonly clientUserId: string;
	readonly startingBalance: number;
	readonly isBlocked: boolean;
	readonly statusMessage: string | null;
	syncBalance(balance: number): void;
	completeRound(
		netDelta: number,
		localBalance: number,
		feats?: readonly WalletFeatId[],
	): Promise<void>;
	/**
	 * Restore the guest practice bankroll to the default balance. Guest-only;
	 * refuses otherwise. Callers own the safe-phase predicate and re-check at
	 * click time. Returns whether the balance changed so the caller can
	 * refresh its own local baseline. Never touches the settlement gate, the
	 * round reset path, or achievement events.
	 */
	resetGuestBalance(localBalance: number): boolean;
	/**
	 * Read the current authenticated account balance and make it the recovery
	 * baseline. Returns null for guests or a failed/invalid read.
	 */
	refreshAccountBalance(): Promise<number | null>;
}

export function createPublicGameSettlementController(options: {
	gameKey: GameType;
	root: HTMLElement;
	recoveryHost: HTMLElement | null;
	resetLabel: string;
	messages: PublicGameSettlementMessages;
	render: () => void;
	onAdoptBalance: (balance: number) => void;
	onResetRound: () => void;
}): PublicGameSettlementController {
	const clientUserId = options.root.dataset.userId ?? 'anonymous';
	const isGuestMode = isGuestModeValue(options.root.dataset.guestMode ?? 'false');
	const parsedInitialBalance = Number(options.root.dataset.initialBalance ?? '1000');
	const initialBalance = Number.isFinite(parsedInitialBalance) ? parsedInitialBalance : 1000;
	const startingBalance = isGuestMode
		? loadGuestBankroll(options.gameKey, clientUserId, initialBalance)
		: initialBalance;

	const gate = createSettlementGate();
	let serverSyncedBalance = startingBalance;
	let statusMessage: string | null = null;

	const recovery = ensureSettlementRecoveryControls({
		attachTo: options.recoveryHost,
		containerId: `${options.gameKey}-settlement-recovery`,
		retryId: `${options.gameKey}-retry-settlement`,
		resetId: `${options.gameKey}-reset-settlement`,
		containerClass: 'hidden mt-4 flex flex-wrap justify-center gap-3',
		retryLabel: options.messages.retryLabel,
		resetLabel: options.resetLabel,
		retryClass: 'deco-btn px-4 py-2 rounded-lg',
		resetClass: 'deco-btn px-4 py-2 rounded-lg',
	});

	function showRecovery(fallback: string): void {
		presentSettlementRecovery({
			controls: recovery,
			requiresReload: gate.requiresReload === true,
			locale: getDocumentLocale(options.root.ownerDocument),
			fallback,
			showMessage: (message) => {
				statusMessage = message;
			},
		});
	}

	function syncBalance(balance: number): void {
		const locale = getDocumentLocale(options.root.ownerDocument);
		const primary = document.getElementById('chip-balance');
		if (primary) primary.textContent = formatChips(balance, locale);
		document.querySelectorAll<HTMLElement>('[data-chip-balance]').forEach((el) => {
			el.textContent = formatChips(balance, locale);
		});
	}

	function resetGuestBalance(localBalance: number): boolean {
		if (!isGuestMode || !canOfferGuestReset(true, localBalance)) return false;
		const balance = resetGuestBankroll(options.gameKey, clientUserId);
		serverSyncedBalance = balance;
		options.onAdoptBalance(balance);
		// Rendering stays with the caller: every guest-reset caller renders after
		// its own round cleanup, so a controller render here was always redundant.
		return true;
	}

	async function refreshAccountBalance(): Promise<number | null> {
		if (isGuestMode) return null;
		try {
			const { response, data } = await fetchJsonWithTimeout<{
				balance?: unknown;
				accountBinding?: unknown;
			}>('/api/chips/balance', { cache: 'no-store' }, ACCOUNT_BALANCE_REFRESH_TIMEOUT_MS);
			if (!response.ok) return null;
			// Pages that carry an account binding may adopt a refreshed balance
			// only when the API proves it read that same account. Older pre-binding
			// pages keep the legacy number-only path; a bound page fails closed.
			const accountBinding = readWalletAccountBindingMeta(options.root.ownerDocument);
			if (accountBinding !== null && data.accountBinding !== accountBinding) return null;
			if (typeof data.balance !== 'number' || !Number.isFinite(data.balance)) return null;
			const balance = Math.max(0, Math.trunc(data.balance));
			serverSyncedBalance = balance;
			return balance;
		} catch {
			return null;
		}
	}

	function adopt(result: SettleRoundResult): void {
		serverSyncedBalance = result.balance;
		options.onAdoptBalance(result.balance);
		statusMessage = null;
		recovery.container?.classList.add('hidden');
		if (result.newAchievements?.length) {
			window.dispatchEvent(
				new CustomEvent('achievement-earned', {
					detail: { achievements: result.newAchievements },
				}),
			);
		}
	}

	recovery.retry?.addEventListener('click', async () => {
		if (!gate.pending) return;
		if (recovery.retry) recovery.retry.disabled = true;
		if (recovery.reset) recovery.reset.disabled = true;
		statusMessage = options.messages.retrying;
		options.render();
		try {
			const result = await gate.retry();
			if (result) adopt(result);
		} catch (error) {
			console.error(`[WALLET_SETTLEMENT] ${options.gameKey} retry failed:`, error);
			showRecovery(options.messages.retryFailed);
		} finally {
			if (gate.requiresReload !== true) {
				if (recovery.retry) recovery.retry.disabled = false;
				if (recovery.reset) recovery.reset.disabled = false;
			}
		}
		options.render();
	});

	recovery.reset?.addEventListener('click', () => {
		if (gate.requiresReload === true) return;
		gate.reset();
		options.onAdoptBalance(serverSyncedBalance);
		options.onResetRound();
		statusMessage = null;
		recovery.container?.classList.add('hidden');
		options.render();
	});

	async function completeRound(
		netDelta: number,
		localBalance: number,
		feats?: readonly WalletFeatId[],
	): Promise<void> {
		if (isGuestMode) {
			persistGuestBankroll(options.gameKey, clientUserId, localBalance);
			return;
		}

		let result: SettleRoundResult;
		try {
			const pending = gate.settle(
				buildRoundSettlementCommand(
					options.gameKey,
					newSettlementId(options.gameKey),
					netDelta,
					feats,
				),
			);
			options.render();
			result = await pending;
		} catch (error) {
			console.error(`[WALLET_SETTLEMENT] ${options.gameKey} settlement failed:`, error);
			showRecovery(options.messages.failed);
			options.render();
			return;
		}
		adopt(result);
		options.render();
	}

	return {
		get isGuestMode() {
			return isGuestMode;
		},
		get clientUserId() {
			return clientUserId;
		},
		get startingBalance() {
			return startingBalance;
		},
		get isBlocked() {
			return gate.isBlocked;
		},
		get statusMessage() {
			return statusMessage;
		},
		syncBalance,
		completeRound,
		resetGuestBalance,
		refreshAccountBalance,
	};
}
