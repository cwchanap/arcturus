import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
	buildRoundSettlementCommand,
	createPublicGameSettlementController,
	type PublicGameSettlementController,
} from './public-game-settlement';
import { WALLET_ACCOUNT_BINDING_META } from './account-binding';
import type { SettleRoundResult } from './types';

describe('buildRoundSettlementCommand', () => {
	test.each([
		[-10, { wins: 0, losses: 1, biggestWin: 0 }],
		[0, { wins: 0, losses: 0, biggestWin: 0 }],
		[25, { wins: 1, losses: 0, biggestWin: 25 }],
	] as const)('builds one net round for %i', (netDelta, stats) => {
		expect(buildRoundSettlementCommand('video-poker', 'round-1', netDelta)).toEqual({
			settlementId: 'round-1',
			game: 'video-poker',
			delta: netDelta,
			stats: { rounds: 1, ...stats },
		});
	});

	test('attaches feats only when earned', () => {
		const withFeats = buildRoundSettlementCommand('video-poker', 'round-royal', 249, [
			'royal_treatment',
		]);
		expect(withFeats.feats).toEqual(['royal_treatment']);

		const withoutFeats = buildRoundSettlementCommand('sic-bo', 'round-2', -10);
		expect('feats' in withoutFeats).toBe(false);
	});

	// One controller-level guard for every public-game consumer: the no-feats
	// call path must not grow a feats key (validation treats unknown feats as
	// INVALID_COMMAND, and TCS/PGP never emit any).
	test('completeRound without a third argument emits no feats for all four consumers', async () => {
		const consumers = ['video-poker', 'sic-bo', 'three-card-showdown', 'pai-gow-poker'] as const;
		const { commands } = installFetch();

		for (const gameKey of consumers) {
			const root = document.createElement('main');
			root.dataset.userId = `anon-${gameKey}`;
			root.dataset.guestMode = 'false';
			root.dataset.initialBalance = '1000';
			const recoveryHost = document.createElement('div');
			recoveryHost.id = `${gameKey}-recovery-host`;
			root.appendChild(recoveryHost);
			document.body.appendChild(root);

			const settlement = createPublicGameSettlementController({
				gameKey,
				root,
				recoveryHost,
				resetLabel: 'Reset round',
				messages: {
					failed: 'failed',
					retrying: 'retrying',
					retryFailed: 'retry failed',
					retryLabel: 'Retry',
				},
				render: () => {},
				onAdoptBalance: () => {},
				onResetRound: () => {},
			});
			await settlement.completeRound(-10, 990);
			root.remove();
		}

		expect(commands).toHaveLength(consumers.length);
		for (const [index, gameKey] of consumers.entries()) {
			const body = JSON.parse(commands[index]) as Record<string, unknown>;
			expect(body.game).toBe(gameKey);
			expect('feats' in body).toBe(false);
		}
	});
});

// ---------------------------------------------------------------------------
// happy-dom globals (same pattern as video-poker/client.init.test.ts)
// ---------------------------------------------------------------------------
const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const origLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const origCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
const happyWindow = new Window();

beforeAll(() => {
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: happyWindow,
	});
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: happyWindow.document,
	});
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: happyWindow.localStorage,
	});
	Object.defineProperty(globalThis, 'CustomEvent', {
		configurable: true,
		writable: true,
		value: happyWindow.CustomEvent,
	});
});

afterAll(() => {
	happyWindow.close();
	if (origWindow) Object.defineProperty(globalThis, 'window', origWindow);
	if (origDocument) Object.defineProperty(globalThis, 'document', origDocument);
	if (origFetch) Object.defineProperty(globalThis, 'fetch', origFetch);
	if (origLocalStorage) Object.defineProperty(globalThis, 'localStorage', origLocalStorage);
	if (origCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', origCustomEvent);
});

// ---------------------------------------------------------------------------
// Fetch helpers
// ---------------------------------------------------------------------------
interface MockResponse {
	ok: boolean;
	status: number;
	json: () => Promise<unknown>;
}

function makeResponse(status: number, body: unknown): MockResponse {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
	};
}

interface FetchConfig {
	settlement?: MockResponse | ((call: number) => MockResponse);
	balance?: MockResponse;
}

/** Records wallet settlement bodies and account-balance reads. */
function installFetch(config: FetchConfig = {}): {
	commands: string[];
	balanceCalls: number;
	balanceInits: Array<RequestInit | undefined>;
} {
	const commands: string[] = [];
	const balanceInits: Array<RequestInit | undefined> = [];
	let balanceCalls = 0;
	let call = 0;
	(globalThis as typeof globalThis & { fetch: typeof fetch }).fetch = (async (
		url: string | URL | Request,
		init?: RequestInit,
	) => {
		if (String(url) === '/api/wallet/settle') {
			call += 1;
			if (init?.body) commands.push(String(init.body));
			const settlement = config.settlement;
			if (typeof settlement === 'function') return settlement(call);
			return settlement ?? makeResponse(200, { balance: 1000, duplicate: false });
		}
		if (String(url) === '/api/chips/balance') {
			balanceCalls += 1;
			balanceInits.push(init);
			return config.balance ?? makeResponse(200, { balance: 1000 });
		}
		return makeResponse(404, {});
	}) as unknown as typeof fetch;
	return {
		commands,
		balanceInits,
		get balanceCalls() {
			return balanceCalls;
		},
	};
}

function installDeferredSettlement(fail: boolean): {
	commands: string[];
	resolve: (result: SettleRoundResult) => void;
} {
	const commands: string[] = [];
	let resolveNext: ((result: SettleRoundResult) => void) | null = null;
	(globalThis as typeof globalThis & { fetch: typeof fetch }).fetch = (async (
		url: string | URL | Request,
		init?: RequestInit,
	) => {
		if (String(url) === '/api/wallet/settle' && init?.body) commands.push(String(init.body));
		if (fail && commands.length === 1) throw new Error('INTERNAL_ERROR');
		return new Promise<MockResponse>((resolve) => {
			resolveNext = (result) =>
				resolve(makeResponse(200, { balance: result.balance, duplicate: false }));
		});
	}) as unknown as typeof fetch;
	return {
		commands,
		resolve: (result) => resolveNext?.(result),
	};
}

// ---------------------------------------------------------------------------
// Controller fixture
// ---------------------------------------------------------------------------
const GAME_KEY = 'video-poker';

function buildRoot(options: {
	guestMode?: boolean;
	userId?: string;
	initialBalance?: number;
}): HTMLElement {
	const root = document.createElement('main');
	root.dataset.userId = options.userId ?? 'anonymous';
	root.dataset.guestMode = options.guestMode === false ? 'false' : 'true';
	root.dataset.initialBalance = String(options.initialBalance ?? 1000);

	const balance = document.createElement('div');
	balance.id = 'chip-balance';
	root.appendChild(balance);

	const mirror = document.createElement('span');
	mirror.setAttribute('data-chip-balance', '');
	root.appendChild(mirror);

	const recoveryHost = document.createElement('div');
	recoveryHost.id = `${GAME_KEY}-recovery-host`;
	root.appendChild(recoveryHost);

	document.body.appendChild(root);
	return root;
}

function makeController(
	root: HTMLElement,
	hooks: {
		render?: () => void;
		onAdoptBalance?: (balance: number) => void;
		onResetRound?: () => void;
	} = {},
): PublicGameSettlementController {
	return createPublicGameSettlementController({
		gameKey: GAME_KEY,
		root,
		recoveryHost: document.getElementById(`${GAME_KEY}-recovery-host`),
		resetLabel: 'Reset hand',
		messages: {
			failed: 'Settlement failed. Retry or reset before starting another hand.',
			retrying: 'Retrying settlement...',
			retryFailed: 'Settlement failed again. Retry or reset the hand.',
			retryLabel: 'Retry settlement',
		},
		render: hooks.render ?? (() => {}),
		onAdoptBalance: hooks.onAdoptBalance ?? (() => {}),
		onResetRound: hooks.onResetRound ?? (() => {}),
	});
}

function flush(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

function recoveryContainer(): HTMLElement | null {
	return document.getElementById(`${GAME_KEY}-settlement-recovery`);
}

function retryButton(): HTMLButtonElement | null {
	return document.getElementById(`${GAME_KEY}-retry-settlement`) as HTMLButtonElement | null;
}

function resetButton(): HTMLButtonElement | null {
	return document.getElementById(`${GAME_KEY}-reset-settlement`) as HTMLButtonElement | null;
}

// ---------------------------------------------------------------------------
// Controller tests
// ---------------------------------------------------------------------------
describe('createPublicGameSettlementController', () => {
	test('guest root -> startingBalance uses persisted bankroll when present', () => {
		localStorage.clear();
		localStorage.setItem(`${GAME_KEY}-bankroll:anonymous`, '500');
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 1000 });
		try {
			const settlement = makeController(root);
			expect(settlement.isGuestMode).toBe(true);
			expect(settlement.clientUserId).toBe('anonymous');
			expect(settlement.startingBalance).toBe(500);
		} finally {
			root.remove();
		}
	});

	test('syncBalance(990) updates #chip-balance and every [data-chip-balance] mirror', () => {
		localStorage.clear();
		const root = buildRoot({ guestMode: true, initialBalance: 1000 });
		try {
			const settlement = makeController(root);
			settlement.syncBalance(990);
			expect((document.getElementById('chip-balance') as HTMLElement).textContent).toBe(
				'990 chips',
			);
			const mirror = root.querySelector<HTMLElement>('[data-chip-balance]');
			expect(mirror?.textContent).toBe('990 chips');
		} finally {
			root.remove();
		}
	});

	test('guest completeRound(-10, 990) persists the bankroll and never calls fetch', async () => {
		localStorage.clear();
		const { commands } = installFetch();
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 1000 });
		try {
			const settlement = makeController(root);
			await settlement.completeRound(-10, 990);
			expect(localStorage.getItem(`${GAME_KEY}-bankroll:anonymous`)).toBe('990');
			expect(commands).toHaveLength(0);
			expect(settlement.isBlocked).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('auth success -> exact sign-derived command, onAdoptBalance(server balance), achievement-earned dispatch', async () => {
		localStorage.clear();
		const achievements = [{ id: 'vp-win', name: 'Video Poker Master', icon: '♠' }];
		const { commands } = installFetch({
			settlement: makeResponse(200, {
				balance: 1234,
				duplicate: false,
				newAchievements: achievements,
			}),
		});
		const adopted: number[] = [];
		const events: Array<{ achievements: unknown[] }> = [];
		const onAchievement = (event: Event): void => {
			events.push((event as CustomEvent).detail as { achievements: unknown[] });
		};
		window.addEventListener('achievement-earned', onAchievement);

		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			await settlement.completeRound(25, 1025);

			expect(commands).toHaveLength(1);
			expect(JSON.parse(commands[0] ?? '{}')).toEqual({
				settlementId: expect.stringMatching(/^video-poker-/),
				game: 'video-poker',
				delta: 25,
				stats: { rounds: 1, wins: 1, losses: 0, biggestWin: 25 },
			});
			expect(adopted).toEqual([1234]);
			expect(events).toHaveLength(1);
			expect(events[0]?.achievements).toEqual(achievements);
			expect(settlement.statusMessage).toBeNull();
			expect(settlement.isBlocked).toBe(false);
			expect(recoveryContainer()?.classList.contains('hidden')).toBe(true);
		} finally {
			window.removeEventListener('achievement-earned', onAchievement);
			root.remove();
		}
	});

	test('auth failure -> statusMessage = failed, recovery visible, isBlocked = true', async () => {
		localStorage.clear();
		installFetch({ settlement: () => makeResponse(500, { error: 'INTERNAL_ERROR' }) });
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root);
			await settlement.completeRound(-10, 990);

			expect(settlement.statusMessage).toBe(
				'Settlement failed. Retry or reset before starting another hand.',
			);
			expect(settlement.isBlocked).toBe(true);
			expect(recoveryContainer()?.classList.contains('hidden')).toBe(false);
			expect(retryButton()).not.toBeNull();
			expect(resetButton()).not.toBeNull();
		} finally {
			root.remove();
		}
	});

	test('account mismatch tells the player to reload and cannot be reset away', async () => {
		localStorage.clear();
		const { commands } = installFetch({
			settlement: () => makeResponse(409, { error: 'SETTLEMENT_ACCOUNT_MISMATCH' }),
		});
		const adopted: number[] = [];
		let resets = 0;
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
				onResetRound: () => {
					resets += 1;
				},
			});
			await settlement.completeRound(-10, 990);

			const reloadCopy =
				'You signed in as a different account in another tab. Reload this page before playing again.';
			expect(settlement.statusMessage).toBe(reloadCopy);
			expect(settlement.isBlocked).toBe(true);
			expect(retryButton()?.disabled).toBe(true);
			expect(resetButton()?.disabled).toBe(true);

			// happy-dom drops real clicks on disabled buttons; dispatch directly to exercise the guards.
			resetButton()!.dispatchEvent(new happyWindow.Event('click') as unknown as Event);
			retryButton()!.dispatchEvent(new happyWindow.Event('click') as unknown as Event);
			await flush();

			expect(commands).toHaveLength(1);
			expect(resets).toBe(0);
			expect(adopted).toEqual([]);
			expect(settlement.statusMessage).toBe(reloadCopy);
			expect(settlement.isBlocked).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('Retry -> same command body, Retry+Reset disabled while in flight, returned balance adopted', async () => {
		localStorage.clear();
		const { commands, resolve } = installDeferredSettlement(true);
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			await settlement.completeRound(-10, 990);
			expect(settlement.statusMessage).not.toBeNull();
			expect(commands).toHaveLength(1);

			retryButton()!.click();
			// In flight: both recovery buttons disabled, retrying status shown.
			expect(retryButton()?.disabled).toBe(true);
			expect(resetButton()?.disabled).toBe(true);
			expect(settlement.statusMessage).toBe('Retrying settlement...');

			resolve({ balance: 1100, duplicate: false });
			await flush();

			expect(commands).toHaveLength(2);
			expect(JSON.parse(commands[1] ?? '{}')).toEqual(JSON.parse(commands[0] ?? '{}'));
			expect(adopted).toEqual([1100]);
			expect(settlement.statusMessage).toBeNull();
			expect(settlement.isBlocked).toBe(false);
			expect(recoveryContainer()?.classList.contains('hidden')).toBe(true);
			expect(retryButton()?.disabled).toBe(false);
			expect(resetButton()?.disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('Reset -> gate cleared, last server balance adopted, onResetRound called, recovery hidden', async () => {
		localStorage.clear();
		installFetch({ settlement: () => makeResponse(500, { error: 'INTERNAL_ERROR' }) });
		const adopted: number[] = [];
		let resets = 0;
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
				onResetRound: () => {
					resets += 1;
				},
			});
			await settlement.completeRound(-10, 990);
			expect(settlement.isBlocked).toBe(true);

			resetButton()!.click();

			expect(adopted).toEqual([1000]); // last server-synced balance (never adopted)
			expect(resets).toBe(1);
			expect(settlement.isBlocked).toBe(false);
			expect(settlement.statusMessage).toBeNull();
			expect(recoveryContainer()?.classList.contains('hidden')).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('retry failure -> retryFailed message, recovery stays visible', async () => {
		localStorage.clear();
		installFetch({ settlement: () => makeResponse(500, { error: 'INTERNAL_ERROR' }) });
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root);
			await settlement.completeRound(-10, 990);
			retryButton()!.click();
			await flush();

			expect(settlement.statusMessage).toBe('Settlement failed again. Retry or reset the hand.');
			expect(recoveryContainer()?.classList.contains('hidden')).toBe(false);
			expect(retryButton()?.disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('messages.retryLabel labels the recovery retry button', () => {
		localStorage.clear();
		const root = buildRoot({ guestMode: true, initialBalance: 1000 });
		try {
			createPublicGameSettlementController({
				gameKey: GAME_KEY,
				root,
				recoveryHost: document.getElementById(`${GAME_KEY}-recovery-host`),
				resetLabel: 'Reset hand',
				messages: {
					failed: 'failed',
					retrying: 'retrying',
					retryFailed: 'retry failed',
					retryLabel: 'Try again',
				},
				render: () => {},
				onAdoptBalance: () => {},
				onResetRound: () => {},
			});
			expect(retryButton()?.textContent).toBe('Try again');
		} finally {
			root.remove();
		}
	});

	test('auth refreshAccountBalance reads the account balance and updates the recovery baseline', async () => {
		localStorage.clear();
		const fetchMock = installFetch({ balance: makeResponse(200, { balance: 20 }) });
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});

			expect(typeof settlement.refreshAccountBalance).toBe('function');
			await expect(settlement.refreshAccountBalance()).resolves.toBe(20);
			expect(fetchMock.balanceCalls).toBe(1);
			expect(fetchMock.balanceInits[0]?.cache).toBe('no-store');

			resetButton()!.click();
			expect(adopted).toEqual([20]);
		} finally {
			root.remove();
		}
	});

	test('auth refreshAccountBalance accepts the balance for the rendered account binding', async () => {
		localStorage.clear();
		installFetch({ balance: makeResponse(200, { balance: 20, accountBinding: 'binding-a' }) });
		const meta = document.createElement('meta');
		meta.setAttribute('name', WALLET_ACCOUNT_BINDING_META);
		meta.setAttribute('content', 'binding-a');
		document.head.appendChild(meta);
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root);

			await expect(settlement.refreshAccountBalance()).resolves.toBe(20);
		} finally {
			meta.remove();
			root.remove();
		}
	});

	test('auth refreshAccountBalance rejects a balance minted for another account', async () => {
		localStorage.clear();
		installFetch({ balance: makeResponse(200, { balance: 20, accountBinding: 'binding-b' }) });
		const adopted: number[] = [];
		const meta = document.createElement('meta');
		meta.setAttribute('name', WALLET_ACCOUNT_BINDING_META);
		meta.setAttribute('content', 'binding-a');
		document.head.appendChild(meta);
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});

			await expect(settlement.refreshAccountBalance()).resolves.toBe(null);

			resetButton()!.click();
			expect(adopted).toEqual([1000]);
		} finally {
			meta.remove();
			root.remove();
		}
	});

	test('auth refreshAccountBalance fails closed when a bound page cannot verify the account', async () => {
		localStorage.clear();
		installFetch({ balance: makeResponse(200, { balance: 20 }) });
		const meta = document.createElement('meta');
		meta.setAttribute('name', WALLET_ACCOUNT_BINDING_META);
		meta.setAttribute('content', 'binding-a');
		document.head.appendChild(meta);
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root);

			await expect(settlement.refreshAccountBalance()).resolves.toBe(null);
		} finally {
			meta.remove();
			root.remove();
		}
	});

	test('a failed refreshAccountBalance read keeps the prior recovery baseline', async () => {
		localStorage.clear();
		installFetch({ balance: makeResponse(500, { error: 'INTERNAL_ERROR' }) });
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});

			expect(typeof settlement.refreshAccountBalance).toBe('function');
			await expect(settlement.refreshAccountBalance()).resolves.toBe(null);

			resetButton()!.click();
			expect(adopted).toEqual([1000]);
		} finally {
			root.remove();
		}
	});

	test('guest resetGuestBalance below the default balance resets to exactly 1,000 and persists', () => {
		localStorage.clear();
		localStorage.setItem(`${GAME_KEY}-bankroll:anonymous`, '25');
		installFetch();
		const adopted: number[] = [];
		const resets: number[] = [];
		const renders: number[] = [];
		const events: unknown[] = [];
		const onAchievement = (event: Event): void => {
			events.push((event as CustomEvent).detail);
		};
		window.addEventListener('achievement-earned', onAchievement);
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
				onResetRound: () => resets.push(1),
				render: () => renders.push(1),
			});

			const changed = settlement.resetGuestBalance(25);

			expect(changed).toBe(true);
			expect(adopted).toEqual([1000]);
			expect(localStorage.getItem(`${GAME_KEY}-bankroll:anonymous`)).toBe('1000');
			// The controller itself never renders: callers render after their own
			// resetRound cleanup, so a controller render here would be redundant.
			expect(renders).toHaveLength(0);
			// The guest reset is not a settlement recovery: the round path and
			// achievement events stay untouched.
			expect(resets).toEqual([]);
			expect(events).toEqual([]);
			expect(settlement.isBlocked).toBe(false);
		} finally {
			window.removeEventListener('achievement-earned', onAchievement);
			root.remove();
		}
	});

	test('guest resetGuestBalance at or above the default balance refuses without persisting', () => {
		localStorage.clear();
		localStorage.setItem(`${GAME_KEY}-bankroll:anonymous`, '1000');
		installFetch();
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			expect(settlement.resetGuestBalance(1000)).toBe(false);
			expect(settlement.resetGuestBalance(2500)).toBe(false);
			expect(adopted).toEqual([]);
			expect(localStorage.getItem(`${GAME_KEY}-bankroll:anonymous`)).toBe('1000');
		} finally {
			root.remove();
		}
	});

	test('authenticated users never reset client-side', () => {
		localStorage.clear();
		const { commands } = installFetch();
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: false, userId: 'u_vp', initialBalance: 40 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			expect(settlement.resetGuestBalance(40)).toBe(false);
			expect(adopted).toEqual([]);
			expect(commands).toEqual([]);
			expect(localStorage.length).toBe(0);
		} finally {
			root.remove();
		}
	});

	test('a refreshed local balance refuses an immediate repeat reset', () => {
		localStorage.clear();
		installFetch();
		const adopted: number[] = [];
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 1000 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			expect(settlement.resetGuestBalance(25)).toBe(true);
			// The caller re-reads its game balance (now 1,000) before a second
			// click; the controller must refuse it.
			expect(settlement.resetGuestBalance(1000)).toBe(false);
			expect(adopted).toEqual([1000]);
			expect(localStorage.getItem(`${GAME_KEY}-bankroll:anonymous`)).toBe('1000');
		} finally {
			root.remove();
		}
	});

	test('recovery reset still adopts the updated guest baseline after a practice reset', () => {
		localStorage.clear();
		const adopted: number[] = [];
		// A distinct restored balance (500) makes this meaningful: the recovery
		// reset must adopt the practice-reset baseline (1,000), not the stale
		// page-load balance.
		const root = buildRoot({ guestMode: true, userId: 'anonymous', initialBalance: 500 });
		try {
			const settlement = makeController(root, {
				onAdoptBalance: (balance) => adopted.push(balance),
			});
			expect(settlement.resetGuestBalance(25)).toBe(true);
			resetButton()!.click();
			// The guest recovery reset adopts the last synced balance — now the
			// practice reset baseline, not the stale 500 page-load balance.
			expect(adopted).toEqual([1000, 1000]);
		} finally {
			root.remove();
		}
	});
});
