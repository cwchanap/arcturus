import { afterEach, describe, expect, test } from 'bun:test';
import { applyBaccaratGuestReset, canResetBaccaratGuest } from './guestReset';
import { BaccaratGame } from './BaccaratGame';
import { DEFAULT_GUEST_GAME_BALANCE, resetGuestBankroll } from '../public-game-session';

// Minimal localStorage stand-in so the real resetGuestBankroll persistence
// can be asserted (PokerGame.test.ts pattern).
function installStorage(): Record<string, string> {
	const storage: Record<string, string> = {};
	(globalThis as typeof globalThis & { localStorage: Storage }).localStorage = {
		getItem: (key: string) => (key in storage ? storage[key] : null),
		setItem: (key: string, value: string) => {
			storage[key] = value;
		},
		removeItem: (key: string) => {
			delete storage[key];
		},
		clear: () => {
			for (const k of Object.keys(storage)) delete storage[k];
		},
		key: () => null,
		length: 0,
	};
	return storage;
}

// Bun runs the whole suite in one process, so the mock above must not leak
// into later suites — restore whatever was installed before each test.
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
	if (originalLocalStorage) {
		Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
	}
});

/** A real short-stacked game parked on a finished resolution. */
function makeResolvedGame(): BaccaratGame {
	const game = new BaccaratGame({
		initialBalance: 25,
		settings: {
			minBet: 10,
			maxBet: 5000,
			startingChips: 25,
			animationSpeed: 'normal',
			llmEnabled: false,
			soundEnabled: true,
		},
	});
	game.placeBet('player', 10);
	const outcome = game.deal();
	expect(outcome).not.toBeNull();
	expect(game.getState().phase).toBe('resolution');
	return game;
}

describe('applyBaccaratGuestReset (client reset path)', () => {
	test('a blocked offer (mid-deal) never adopts or persists anything', () => {
		const storage = installStorage();
		const game = makeResolvedGame();
		const balanceBefore = game.getBalance();

		const outcome = applyBaccaratGuestReset({
			isGuestMode: true,
			dealInFlight: true,
			phase: game.getState().phase,
			activeBetCount: game.getState().activeBets.length,
			getBalance: () => game.getBalance(),
			returnToBetting: () => game.newRound(),
			setBalance: (balance) => game.setBalance(balance),
			updateBaseline: () => {},
			resetBankroll: () => resetGuestBankroll('baccarat', 'guest-path'),
		});

		expect(outcome).toBe('blocked');
		expect(game.getBalance()).toBe(balanceBefore);
		expect(game.getState().phase).toBe('resolution');
		expect(storage['baccarat-bankroll:guest-path']).toBeUndefined();
	});

	test('a finished resolution returns to betting, adopts 1,000 and persists', () => {
		const storage = installStorage();
		const game = makeResolvedGame();
		const order: string[] = [];

		const outcome = applyBaccaratGuestReset({
			isGuestMode: true,
			dealInFlight: false,
			phase: game.getState().phase,
			activeBetCount: game.getState().activeBets.length,
			getBalance: () => game.getBalance(),
			returnToBetting: () => {
				order.push('returnToBetting');
				game.newRound();
			},
			setBalance: (balance) => {
				order.push('adopt');
				return game.setBalance(balance);
			},
			updateBaseline: () => {
				order.push('baseline');
			},
			resetBankroll: () => {
				order.push('persist');
				return resetGuestBankroll('baccarat', 'guest-path');
			},
		});

		expect(outcome).toBe('applied');
		// The table is back in betting with the restored bankroll on screen.
		expect(game.getBalance()).toBe(DEFAULT_GUEST_GAME_BALANCE);
		expect(game.getState().phase).toBe('betting');
		// Adoption strictly precedes the baseline update, which precedes
		// persistence; storage shows the reset.
		expect(order).toEqual(['returnToBetting', 'adopt', 'baseline', 'persist']);
		expect(storage['baccarat-bankroll:guest-path']).toBe(String(DEFAULT_GUEST_GAME_BALANCE));
	});

	test('a refused adoption (non-betting phase) never persists a phantom reset', () => {
		const storage = installStorage();
		const game = makeResolvedGame();

		// A broken return-to-betting leaves the domain out of betting, so
		// setBalance refuses; storage must stay untouched.
		const outcome = applyBaccaratGuestReset({
			isGuestMode: true,
			dealInFlight: false,
			phase: 'resolution',
			activeBetCount: 0,
			getBalance: () => game.getBalance(),
			returnToBetting: () => {},
			setBalance: (balance) => game.setBalance(balance),
			updateBaseline: () => {},
			resetBankroll: () => resetGuestBankroll('baccarat', 'guest-path'),
		});

		expect(outcome).toBe('refused');
		expect(game.getBalance()).not.toBe(DEFAULT_GUEST_GAME_BALANCE);
		expect(storage['baccarat-bankroll:guest-path']).toBeUndefined();
	});

	test('the overlay reset click recovers the UI: overlay hidden, betting back, balance 1,000', () => {
		const storage = installStorage();
		const game = makeResolvedGame();

		// Stand-ins for the page state the baccarat.astro click handler owns.
		// Held in one object so the click-closure updates are visible to the
		// assertions (plain `let`s would be control-flow-narrowed to their
		// initializers and fail to typecheck).
		const ui = {
			overlayHidden: false,
			overlayFlex: true,
			bettingControlsDisabled: true,
			renderedBalance: null as number | null,
		};

		// Drives the page's overlay-button composition: the guarded reset, then
		// (only when applied) overlay dismissal and the UI refresh.
		const clickOverlayReset = () => {
			const outcome = applyBaccaratGuestReset({
				isGuestMode: true,
				dealInFlight: false,
				phase: game.getState().phase,
				activeBetCount: game.getState().activeBets.length,
				getBalance: () => game.getBalance(),
				returnToBetting: () => game.newRound(),
				setBalance: (balance) => game.setBalance(balance),
				updateBaseline: () => {},
				resetBankroll: () => resetGuestBankroll('baccarat', 'guest-path'),
			});
			if (outcome !== 'applied') return;
			ui.overlayHidden = true;
			ui.overlayFlex = false;
			ui.bettingControlsDisabled = false;
			ui.renderedBalance = game.getBalance();
		};

		clickOverlayReset();

		// Full UI recovery: the insufficient overlay is dismissed, betting is
		// usable again and the screen shows the restored 1,000.
		expect(ui.overlayHidden).toBe(true);
		expect(ui.overlayFlex).toBe(false);
		expect(ui.bettingControlsDisabled).toBe(false);
		expect(ui.renderedBalance).toBe(DEFAULT_GUEST_GAME_BALANCE);
		expect(game.getState().phase).toBe('betting');
		expect(storage['baccarat-bankroll:guest-path']).toBe(String(DEFAULT_GUEST_GAME_BALANCE));
	});
});

describe('canResetBaccaratGuest', () => {
	test('allows a betting phase with no staged wagers', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'betting', activeBetCount: 0 }),
		).toBe(true);
	});

	test('denies a betting phase with staged wagers', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'betting', activeBetCount: 2 }),
		).toBe(false);
	});

	test('allows a finished resolution', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'resolution', activeBetCount: 1 }),
		).toBe(true);
	});

	test('denies a pending deal animation regardless of phase', () => {
		expect(canResetBaccaratGuest({ dealInFlight: true, phase: 'betting', activeBetCount: 0 })).toBe(
			false,
		);
		expect(
			canResetBaccaratGuest({ dealInFlight: true, phase: 'resolution', activeBetCount: 0 }),
		).toBe(false);
	});

	test('denies mid-round phases', () => {
		for (const phase of ['dealing', 'playerThird', 'bankerThird'] as const) {
			expect(canResetBaccaratGuest({ dealInFlight: false, phase, activeBetCount: 0 })).toBe(false);
		}
	});
});
