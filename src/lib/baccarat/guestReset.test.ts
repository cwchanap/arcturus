import { afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
	applyBaccaratGuestReset,
	bindBaccaratGuestReset,
	canResetBaccaratGuest,
	shouldShowIdleBaccaratGuestReset,
} from './guestReset';
import { BaccaratGame } from './BaccaratGame';
import { DEFAULT_GUEST_GAME_BALANCE, resetGuestBankroll } from '../public-game-session';

// Minimal localStorage stand-in so the real resetGuestBankroll persistence
// can be asserted (PokerGame.test.ts pattern).
function installStorage(): Record<string, string> {
	const storage: Record<string, string> = {};
	// Capture immediately before replacing so afterEach restores exactly what
	// this install displaced (or deletes when localStorage was absent).
	savedStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	storageInstalled = true;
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
// into later suites — restore exactly what installStorage displaced, or
// delete the property when localStorage was originally absent. The flag is
// set only when a test installs the mock and cleared after restoring, so
// predicate tests (which never install) leave the teardown a no-op.
let savedStorageDescriptor: PropertyDescriptor | undefined;
let storageInstalled = false;
afterEach(() => {
	if (!storageInstalled) return;
	storageInstalled = false;
	if (savedStorageDescriptor) {
		Object.defineProperty(globalThis, 'localStorage', savedStorageDescriptor);
	} else {
		Reflect.deleteProperty(globalThis, 'localStorage');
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

	test('the production result-panel click recovers a finished round through the real DOM wiring', () => {
		const storage = installStorage();
		const game = makeResolvedGame();

		// Real DOM with the page's element ids so the shared bind function
		// binds exactly the way baccarat.astro does (document.getElementById).
		const win = new Window();
		const documentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
		const buttonCtorDesc = Object.getOwnPropertyDescriptor(globalThis, 'HTMLButtonElement');
		Object.defineProperty(globalThis, 'document', {
			configurable: true,
			writable: true,
			value: win.document,
		});
		Object.defineProperty(globalThis, 'HTMLButtonElement', {
			configurable: true,
			writable: true,
			value: win.HTMLButtonElement,
		});
		try {
			win.document.body.innerHTML = `
				<div id="insufficient-chips-overlay" class="hidden">
					<button id="btn-guest-reset-overlay" type="button"></button>
				</div>
				<div id="round-result">
					<button id="btn-guest-reset-result" type="button" class="hidden"></button>
				</div>
				<div id="betting-area" class="betting-disabled"></div>
				<span id="chip-balance"></span>
			`;
			const overlay = document.getElementById('insufficient-chips-overlay') as HTMLElement;
			const bettingArea = document.getElementById('betting-area') as HTMLElement;
			const balanceEl = document.getElementById('chip-balance') as HTMLElement;

			// Page composition stand-ins mirroring baccarat.astro: returnToBetting
			// is the page's returnToBettingUI (new round + betting re-enabled) and
			// refreshUI renders the domain balance the way updateUI does.
			bindBaccaratGuestReset({
				buildResetInput: () => ({
					isGuestMode: true,
					dealInFlight: false,
					phase: game.getState().phase,
					activeBetCount: game.getState().activeBets.length,
					getBalance: () => game.getBalance(),
					returnToBetting: () => {
						game.newRound();
						bettingArea.classList.remove('betting-disabled');
					},
					setBalance: (balance) => game.setBalance(balance),
					updateBaseline: () => {},
					resetBankroll: () => resetGuestBankroll('baccarat', 'guest-path'),
				}),
				refreshUI: () => {
					balanceEl.textContent = `${game.getBalance().toLocaleString('en-US')} chips`;
				},
			});

			// Pre-click: the finished round shows the result-panel entry while the
			// insufficient overlay stays down and betting is locked.
			expect(overlay.classList.contains('hidden')).toBe(true);
			expect(bettingArea.classList.contains('betting-disabled')).toBe(true);

			(document.getElementById('btn-guest-reset-result') as HTMLButtonElement).click();

			// Full UI recovery through the production wiring: the screen shows the
			// restored 1,000, betting is usable again and the bankroll persisted —
			// the untouched overlay never opened.
			expect(overlay.classList.contains('hidden')).toBe(true);
			expect(bettingArea.classList.contains('betting-disabled')).toBe(false);
			expect(balanceEl.textContent).toBe('1,000 chips');
			expect(game.getState().phase).toBe('betting');
			expect(storage['baccarat-bankroll:guest-path']).toBe(String(DEFAULT_GUEST_GAME_BALANCE));
		} finally {
			if (documentDesc) Object.defineProperty(globalThis, 'document', documentDesc);
			else Reflect.deleteProperty(globalThis, 'document');
			if (buttonCtorDesc) Object.defineProperty(globalThis, 'HTMLButtonElement', buttonCtorDesc);
			else Reflect.deleteProperty(globalThis, 'HTMLButtonElement');
			win.close();
		}
	});

	test('a betting-phase reset clears an obsolete wager error banner in #game-status', () => {
		const storage = installStorage();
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

		const win = new Window();
		const documentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
		const buttonCtorDesc = Object.getOwnPropertyDescriptor(globalThis, 'HTMLButtonElement');
		Object.defineProperty(globalThis, 'document', {
			configurable: true,
			writable: true,
			value: win.document,
		});
		Object.defineProperty(globalThis, 'HTMLButtonElement', {
			configurable: true,
			writable: true,
			value: win.HTMLButtonElement,
		});
		try {
			win.document.body.innerHTML = `
				<div id="game-status">Insufficient balance. Available: 25 chips</div>
				<button id="btn-guest-reset" type="button"></button>
				<span id="chip-balance"></span>
			`;
			const statusEl = document.getElementById('game-status') as HTMLElement;
			const balanceEl = document.getElementById('chip-balance') as HTMLElement;

			bindBaccaratGuestReset({
				buildResetInput: () => ({
					isGuestMode: true,
					dealInFlight: false,
					phase: game.getState().phase,
					activeBetCount: game.getState().activeBets.length,
					getBalance: () => game.getBalance(),
					returnToBetting: () => game.newRound(),
					setBalance: (balance) => game.setBalance(balance),
					updateBaseline: () => {},
					resetBankroll: () => resetGuestBankroll('baccarat', 'guest-betting-error'),
				}),
				refreshUI: () => {
					balanceEl.textContent = `${game.getBalance().toLocaleString('en-US')} chips`;
				},
			});

			(document.getElementById('btn-guest-reset') as HTMLButtonElement).click();

			expect(statusEl.classList.contains('hidden')).toBe(true);
			expect(statusEl.textContent).toBe('');
			expect(balanceEl.textContent).toBe('1,000 chips');
			expect(storage['baccarat-bankroll:guest-betting-error']).toBe(
				String(DEFAULT_GUEST_GAME_BALANCE),
			);
		} finally {
			if (documentDesc) Object.defineProperty(globalThis, 'document', documentDesc);
			else Reflect.deleteProperty(globalThis, 'document');
			if (buttonCtorDesc) Object.defineProperty(globalThis, 'HTMLButtonElement', buttonCtorDesc);
			else Reflect.deleteProperty(globalThis, 'HTMLButtonElement');
			win.close();
		}
	});
});

describe('shouldShowIdleBaccaratGuestReset', () => {
	test('shows the idle entry in a clean betting phase', () => {
		expect(
			shouldShowIdleBaccaratGuestReset({
				dealInFlight: false,
				phase: 'betting',
				activeBetCount: 0,
			}),
		).toBe(true);
	});

	test('hides the idle entry when bets are staged or a deal is in flight', () => {
		expect(
			shouldShowIdleBaccaratGuestReset({
				dealInFlight: false,
				phase: 'betting',
				activeBetCount: 1,
			}),
		).toBe(false);
		expect(
			shouldShowIdleBaccaratGuestReset({
				dealInFlight: true,
				phase: 'betting',
				activeBetCount: 0,
			}),
		).toBe(false);
	});

	test('hides the idle entry on a finished resolution so only the result entry remains', () => {
		expect(
			shouldShowIdleBaccaratGuestReset({
				dealInFlight: false,
				phase: 'resolution',
				activeBetCount: 1,
			}),
		).toBe(false);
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
