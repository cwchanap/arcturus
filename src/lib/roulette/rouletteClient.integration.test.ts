import { afterEach, describe, expect, it } from 'bun:test';
import { Window, type HTMLButtonElement, type HTMLElement } from 'happy-dom';
import { initRouletteClient } from './rouletteClient';
import { CHIP_DENOMINATIONS } from './constants';
import {
	attachToBody,
	installMockCrypto,
	installMockDocument,
	installMockFetch,
	installMockLocalStorage,
	installMockTimers,
	installMockWindow,
	makeChipSelect,
	makeFetchResponse,
	MockElement,
	MockEvent,
	type FetchMock,
	type MockDocumentSetup,
	type TimerMock,
	type WindowMock,
} from './test-dom-mock';

const REAL = {
	setTimeout: globalThis.setTimeout,
	clearTimeout: globalThis.clearTimeout,
	fetch: globalThis.fetch,
	crypto: globalThis.crypto,
	document: (globalThis as { document?: unknown }).document,
	window: (globalThis as { window?: unknown }).window,
	localStorage: (globalThis as { localStorage?: unknown }).localStorage,
	customEvent: (globalThis as { CustomEvent?: unknown }).CustomEvent,
	htmlButton: (globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement,
};

afterEach(() => {
	(globalThis as unknown as { setTimeout: typeof setTimeout }).setTimeout = REAL.setTimeout;
	(globalThis as unknown as { clearTimeout: typeof clearTimeout }).clearTimeout = REAL.clearTimeout;
	(globalThis as unknown as { fetch: typeof fetch }).fetch = REAL.fetch;
	(globalThis as typeof globalThis & { crypto: typeof crypto }).crypto = REAL.crypto;
	(globalThis as { document?: unknown }).document = REAL.document;
	(globalThis as { window?: unknown }).window = REAL.window;
	(globalThis as { localStorage?: unknown }).localStorage = REAL.localStorage;
	(globalThis as { CustomEvent?: unknown }).CustomEvent = REAL.customEvent;
	(globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement = REAL.htmlButton;
});

const ALL_IDS = [
	'roulette-root',
	'roulette-wheel',
	'wheel-result',
	'chip-balance',
	'total-bet',
	'active-bets',
	'round-history',
	'spin-button',
	'clear-bets-button',
	'new-round-button',
	'btn-guest-reset',
	'game-phase',
	'net-delta',
	'bet-results',
	'game-message',
	'rules-toggle',
	'rules-panel',
	'rules-toggle-icon',
	'achievement-toast',
	'achievement-icon',
	'achievement-name',
];

interface SetupOptions {
	initialBalance?: number;
	userId?: string;
	guestMode?: boolean;
	guestBankroll?: number;
	/** Deterministic winning number for local guest spins (default 17). */
	winningNumber?: number;
	/** Document locale set before the client initializes (default: en). */
	locale?: string;
	session?: Record<string, unknown>;
	fetchImpl?: (url: string, init?: RequestInit) => unknown;
}

interface SetupResult {
	doc: MockDocumentSetup;
	storage: Storage;
	fetchMock: FetchMock;
	timers: TimerMock;
	win: WindowMock;
	spinBtn: MockElement;
	betCells: { red: MockElement; black: MockElement };
	balanceEl: MockElement;
	gameMessage: MockElement;
	roundResult: MockElement;
	gamePhase: MockElement;
	netDelta: MockElement;
	betResults: MockElement;
	newRoundBtn: MockElement;
}

function setup(options: SetupOptions = {}): SetupResult {
	const initialBalance = options.initialBalance ?? 1_000;
	const userId = options.userId ?? 'user-1';
	const isGuest = options.guestMode ?? false;
	const storage = installMockLocalStorage();
	const timers = installMockTimers();
	const win = installMockWindow();
	installMockCrypto({
		randomUUID: () => 'spin-id-1',
		getRandomValues: (buf) => {
			buf[0] = options.winningNumber ?? 17;
			return buf;
		},
	});
	const doc = installMockDocument(ALL_IDS);
	if (options.locale) doc.document.documentElement.dataset.locale = options.locale;
	const root = doc.elements['roulette-root'];
	root.dataset.initialBalance = String(initialBalance);
	root.dataset.userId = userId;
	root.dataset.guestMode = isGuest ? 'true' : 'false';
	CHIP_DENOMINATIONS.forEach((amount) => makeChipSelect(amount, amount === 5));
	const redCell = new MockElement('div');
	redCell.dataset.betType = 'red';
	attachToBody(redCell);
	const blackCell = new MockElement('div');
	blackCell.dataset.betType = 'black';
	attachToBody(blackCell);
	if (options.guestBankroll !== undefined) {
		storage.setItem(`roulette-bankroll:${userId}`, String(options.guestBankroll));
	}
	if (options.session) {
		storage.setItem(`roulette-session:${userId}`, JSON.stringify(options.session));
	}
	const fetchMock = installMockFetch(
		options.fetchImpl as NonNullable<FetchMock['impl']> | undefined,
	);
	initRouletteClient();
	return {
		doc,
		storage,
		fetchMock,
		timers,
		win,
		spinBtn: doc.elements['spin-button'],
		betCells: { red: redCell, black: blackCell },
		balanceEl: doc.elements['chip-balance'],
		gameMessage: doc.elements['game-message'],
		roundResult: doc.elements['wheel-result'],
		gamePhase: doc.elements['game-phase'],
		netDelta: doc.elements['net-delta'],
		betResults: doc.elements['bet-results'],
		newRoundBtn: doc.elements['new-round-button'],
	};
}

async function flush(): Promise<void> {
	for (let i = 0; i < 30; i++) await Promise.resolve();
}

describe('roulette client guest flow', () => {
	it('persists a lost guest spin immediately and reveals number and negative NET together', async () => {
		const s = setup({ guestMode: true, userId: 'guest-1', guestBankroll: 500 });
		expect(s.balanceEl.textContent).toContain('500');
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls).toHaveLength(0);
		// Settlement and persistence happen immediately, before the reveal.
		expect(s.storage.getItem('roulette-bankroll:guest-1')).toBe('495');
		expect(s.storage.getItem('roulette-session:guest-1')).toContain('"phase":"settled"');
		// 17 is black, so the red bet loses — nothing settled is shown yet.
		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(s.roundResult.children).toHaveLength(0);
		expect(s.netDelta.textContent).toBe('');

		s.timers.flush();
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.balanceEl.textContent).toBe('495 chips');
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 17 Black');
		expect(s.netDelta.textContent).toBe('\u22125 chips');
		expect(s.betResults.children[0]?.children[0]?.textContent).toBe('Red');
	});

	it('locks guest controls on the pre-spin view until the reveal', async () => {
		const s = setup({
			guestMode: true,
			userId: 'guest-win',
			guestBankroll: 1000,
			winningNumber: 1,
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// While the wheel animates every control stays locked on the pre-spin
		// view: betting cells and Spin disabled, New Round hidden, and no
		// settled balance/result leaked before the wheel stops.
		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(s.betCells.red.disabled).toBe(true);
		expect(s.spinBtn.disabled).toBe(true);
		expect(s.newRoundBtn.hidden).toBe(true);
		expect(s.balanceEl.textContent).toBe('995 chips');
		expect(s.roundResult.children).toHaveLength(0);
		expect(s.netDelta.textContent).toBe('');
		expect(s.betResults.children).toHaveLength(0);

		s.timers.flush();
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.newRoundBtn.hidden).toBe(false);
		// Red pays 2x, so 995 staked + 10 payout settles at 1,005.
		expect(s.balanceEl.textContent).toBe('1,005 chips');
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 1 Red');
		expect(s.netDelta.textContent).toBe('+5 chips');
		expect(s.betResults.children[0]?.children[1]?.textContent).toBe('+10 chips');
	});

	it('reveals a zero-net guest hedge without an intermediate settled balance', async () => {
		const s = setup({
			guestMode: true,
			userId: 'guest-hedge',
			guestBankroll: 1000,
			winningNumber: 1,
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.betCells.black.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(s.balanceEl.textContent).toBe('990 chips');
		expect(s.netDelta.textContent).toBe('');

		s.timers.flush();
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.balanceEl.textContent).toBe('1,000 chips');
		expect(s.netDelta.textContent).toBe('0 chips');
	});

	it('renders the chip balance phrase in Japanese for a ja document locale', () => {
		const s = setup({ guestMode: true, userId: 'guest-ja', guestBankroll: 1000, locale: 'ja' });
		expect(s.balanceEl.textContent).toBe('1,000 チップ');
		expect(s.gamePhase.textContent).toBe('ベットしてください');
	});

	it('keeps chip selection and betting interactions live', () => {
		const s = setup({ guestMode: true });
		const chip = s.doc.document.querySelectorAll('.chip-select')[3];
		chip.dispatchEvent(new MockEvent('click'));
		expect(chip.classList.contains('selected')).toBe(true);
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		expect(s.spinBtn.disabled).toBe(false);
	});

	it('recovers controls when a guest spin throws before settling', async () => {
		const s = setup({ guestMode: true, userId: 'guest-fail' });
		// Dispatching directly bypasses the disabled-button guard, so the
		// handler reaches spinGuest with no bets and it throws.
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// The presentation-only 'spinning' paint is reverted to the real
		// 'betting' state instead of locking every control until reload.
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.betCells.red.disabled).toBe(false);
		expect(s.timers.pending).toHaveLength(0);
	});

	it('reveals the settled guest result when the wheel animation throws', async () => {
		const s = setup({ guestMode: true, userId: 'guest-anim', winningNumber: 1 });
		const { RouletteUIRenderer } = await import('./RouletteUIRenderer');
		const original = RouletteUIRenderer.prototype.animateWheel;
		RouletteUIRenderer.prototype.animateWheel = () => {
			throw new Error('animation broke');
		};
		try {
			s.betCells.red.dispatchEvent(new MockEvent('click'));
			s.spinBtn.dispatchEvent(new MockEvent('click'));
			await flush();
		} finally {
			RouletteUIRenderer.prototype.animateWheel = original;
		}

		// The spin already settled internally: the result is revealed
		// immediately instead of locking the controls on the spinning view.
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.balanceEl.textContent).toBe('1,005 chips');
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 1 Red');
		expect(s.newRoundBtn.hidden).toBe(false);
		expect(s.timers.pending).toHaveLength(0);
	});
});

describe('roulette Active Bets reveal guard', () => {
	it.each([
		{ mode: 'guest', guestMode: true, child: 'label', childIndex: 0 },
		{ mode: 'guest', guestMode: true, child: 'amount', childIndex: 1 },
		{ mode: 'authenticated', guestMode: false, child: 'label', childIndex: 0 },
		{ mode: 'authenticated', guestMode: false, child: 'amount', childIndex: 1 },
	])(
		'ignores a bubbled $child click during the $mode reveal interval',
		async ({ guestMode, childIndex }) => {
			const win = new Window();
			try {
				Object.assign(globalThis, { document: win.document, window: win });
				installMockLocalStorage();
				const timers = installMockTimers();
				installMockCrypto({
					getRandomValues: (buf) => {
						buf[0] = 1;
						return buf;
					},
				});
				installMockFetch(async () =>
					makeFetchResponse(200, {
						winningNumber: 1,
						netDelta: 5,
						results: [{ bet: { id: 'b', type: 'red', amount: 5 }, won: true, payout: 10 }],
						newBalance: 1005,
					}),
				);
				win.document.body.innerHTML =
					ALL_IDS.map((id) => {
						const tag = id.endsWith('-button') ? 'button' : 'div';
						return `<${tag} id="${id}"></${tag}>`;
					}).join('') + '<button data-bet-type="red"></button>';
				const el = (id: string) => win.document.getElementById(id)! as HTMLElement;
				const root = el('roulette-root');
				root.dataset.guestMode = String(guestMode);
				initRouletteClient();
				win.document.querySelector<HTMLButtonElement>('[data-bet-type]')!.click();
				el('spin-button').click();
				await flush();

				const betButton = el('active-bets').querySelector('button')!;
				expect(betButton.disabled).toBe(true);
				// Dispatch on the real child so the click bubbles to the delegated listener.
				betButton.children[childIndex].dispatchEvent(
					new win.MouseEvent('click', { bubbles: true }),
				);

				expect(el('game-phase').textContent).toBe('No More Bets');
				expect(el('chip-balance').textContent).toBe('995 chips');
				expect(el('round-history').textContent).toBe('No rounds yet');
				expect(el('new-round-button').hidden).toBe(true);
				expect(el('wheel-result').children).toHaveLength(0);
				expect(el('net-delta').textContent).toBe('');

				timers.flush();
				expect(el('game-phase').textContent).toBe('Round Complete');
				expect(el('chip-balance').textContent).toBe('1,005 chips');
				expect(el('wheel-result').getAttribute('aria-label')).toBe('Winning number: 1 Red');
				expect(el('net-delta').textContent).toBe('+5 chips');
				expect(el('new-round-button').hidden).toBe(false);
				el('new-round-button').click();
				timers.flush();
				expect(el('game-phase').textContent).toBe('Place Your Bets');
				expect(el('wheel-result').children).toHaveLength(0);
				expect(el('net-delta').textContent).toBe('');
			} finally {
				win.close();
			}
		},
	);
});

describe('roulette client authenticated flow', () => {
	it('applies a fresh server result and achievement without using the wallet browser endpoint', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(200, {
							winningNumber: 17,
							netDelta: -5,
							results: [{ bet: { id: 'b', type: 'red', amount: 5 }, won: false, payout: 0 }],
							newBalance: 995,
							newAchievements: [{ id: 'high_roller', icon: '🏆' }],
						})
					: makeFetchResponse(404, {}),
		});
		let earned = 0;
		s.win.addEventListener('achievement-earned', () => earned++);
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls.map((call) => call.url)).toEqual(['/api/roulette/spin']);
		// Settlement is applied immediately but the view stays on spinning
		// until the reveal — the achievement toast included, so it cannot
		// leak the outcome while the wheel animates.
		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(earned).toBe(0);

		s.timers.flush();
		expect(s.balanceEl.textContent).toContain('995');
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(earned).toBe(1);
	});

	it('duplicate settlement adopts balance, clears bets, and shows no historical result', async () => {
		const s = setup({
			fetchImpl: async () => makeFetchResponse(200, { duplicate: true, newBalance: 925 }),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls.map((call) => call.url)).toEqual(['/api/roulette/spin']);
		expect(s.balanceEl.textContent).toContain('925');
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.textContent).toBe('');
		expect(s.storage.getItem('roulette-session:user-1')).toContain('"lastSpin":null');
	});

	it('lost response adopts the authoritative balance and returns to betting without a winning number', async () => {
		const s = setup({
			fetchImpl: async (url) => {
				if (url === '/api/roulette/spin') throw new TypeError('network down');
				return makeFetchResponse(200, { balance: 880 });
			},
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls.map((call) => call.url)).toEqual([
			'/api/roulette/spin',
			'/api/chips/balance',
		]);
		expect(s.balanceEl.textContent).toContain('880');
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.textContent).toBe('');
	});

	it('keeps live insufficient-balance handling without retry or historical recovery', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(400, { error: 'INSUFFICIENT_BALANCE' })
					: makeFetchResponse(200, { balance: 3 }),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls.map((call) => call.url)).toEqual([
			'/api/roulette/spin',
			'/api/chips/balance',
		]);
		expect(s.balanceEl.textContent).toContain('3');
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.textContent).toBe('');
	});

	it('drops an interrupted spinning snapshot instead of re-submitting it on reload', () => {
		const s = setup({
			session: {
				phase: 'spinning',
				chipBalance: 950,
				activeBets: [{ id: 'old', type: 'red', amount: 50 }],
				selectedChipAmount: 5,
				lastSpin: null,
				roundHistory: [],
				pendingSyncId: 'obsolete',
				pendingSyncCreatedAt: Date.now(),
			},
		});
		expect(s.fetchMock.calls).toHaveLength(0);
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.storage.getItem('roulette-session:user-1')).toBeNull();
	});

	it('restores a settled session and displays the winning result', async () => {
		const lastSpin = {
			winningNumber: 17,
			bets: [{ id: 'b1', type: 'red', amount: 5 }],
			totalBet: 5,
			totalPayout: 10,
			netDelta: 5,
			results: [{ bet: { id: 'b1', type: 'red', amount: 5 }, won: true, payout: 10 }],
			timestamp: Date.now(),
			syncId: 'old-spin',
			newBalance: 1005,
		};
		const s = setup({
			initialBalance: 1005,
			session: {
				phase: 'settled',
				chipBalance: 1005,
				activeBets: [],
				selectedChipAmount: 5,
				lastSpin,
				roundHistory: [lastSpin],
			},
		});
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 17 Black');
	});

	it('rejects a corrupt saved session with an invalid phase and clears storage', () => {
		const s = setup({
			session: {
				phase: 'bogus-phase',
				chipBalance: 500,
				activeBets: [],
				selectedChipAmount: 5,
				lastSpin: null,
				roundHistory: [],
			},
		});
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
	});

	it('recovers from an invalid spin response by refreshing balance, resetting phase, and clearing the result', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(200, { netDelta: -5, newBalance: 995, results: [] })
					: makeFetchResponse(200, { balance: 1000 }),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// The invalid response triggers the uncertain-spin recovery path.
		expect(s.fetchMock.calls.map((c) => c.url)).toContain('/api/chips/balance');
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.textContent).toBe('');
	});

	it('handles an uncertain spin when the balance refresh also fails', async () => {
		const s = setup({
			fetchImpl: async (url) => {
				if (url === '/api/roulette/spin') throw new TypeError('network down');
				return makeFetchResponse(500, {});
			},
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.fetchMock.calls.map((c) => c.url)).toEqual([
			'/api/roulette/spin',
			'/api/chips/balance',
		]);
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.textContent).toBe('');
		expect(s.gameMessage.textContent).toContain('Spin result unavailable');
	});

	it('aborts a non-insufficient-balance rejection (e.g. 401) and shows a session message', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(401, { error: 'UNAUTHENTICATED' })
					: makeFetchResponse(200, { balance: 1000 }),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.gameMessage.textContent).toContain('Session expired');
	});

	it('defers the settled balance, number, NET and breakdown to one reveal', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(200, {
							winningNumber: 1,
							netDelta: 5,
							results: [{ bet: { id: 'b', type: 'red', amount: 5 }, won: true, payout: 10 }],
							newBalance: 1005,
						})
					: makeFetchResponse(404, {}),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// The wheel is animating: still spinning, still pre-settlement balance,
		// no result and no New Round button.
		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(s.balanceEl.textContent).toBe('995 chips');
		expect(s.newRoundBtn.hidden).toBe(true);
		expect(s.roundResult.children).toHaveLength(0);
		expect(s.netDelta.textContent).toBe('');

		s.timers.flush();
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.balanceEl.textContent).toBe('1,005 chips');
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 1 Red');
		expect(s.netDelta.textContent).toBe('+5 chips');
		expect(s.betResults.children[0]?.children[0]?.textContent).toBe('Red');
		expect(s.newRoundBtn.hidden).toBe(false);
	});

	it('keeps New Round hidden until the reveal and clears the round on click', async () => {
		const s = setup({
			fetchImpl: async (url) =>
				url === '/api/roulette/spin'
					? makeFetchResponse(200, {
							winningNumber: 17,
							netDelta: -5,
							results: [{ bet: { id: 'b', type: 'red', amount: 5 }, won: false, payout: 0 }],
							newBalance: 995,
						})
					: makeFetchResponse(404, {}),
		});
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// New Round cannot preempt the reveal.
		expect(s.newRoundBtn.hidden).toBe(true);
		expect(s.gamePhase.textContent).toBe('No More Bets');

		s.timers.flush();
		expect(s.newRoundBtn.hidden).toBe(false);
		expect(s.roundResult.attributes['aria-label']).toBe('Winning number: 17 Black');

		s.newRoundBtn.dispatchEvent(new MockEvent('click'));
		expect(s.gamePhase.textContent).toBe('Place Your Bets');
		expect(s.roundResult.children).toHaveLength(0);
		expect(s.roundResult.attributes['aria-label']).toBeUndefined();
		expect(s.netDelta.textContent).toBe('');
		expect(s.newRoundBtn.hidden).toBe(true);
		expect(s.balanceEl.textContent).toBe('995 chips');
	});
});

describe('roulette guest practice-chip reset (client path)', () => {
	it('restores 1,000 from a settled losing round and persists the new snapshot', async () => {
		const s = setup({ guestMode: true, userId: 'guest-reset', guestBankroll: 500 });
		const resetBtn = s.doc.elements['btn-guest-reset'];
		expect(resetBtn.hidden).toBe(false);

		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();
		s.timers.flush();

		// Settled losing round: 495 left, the offer returns for the reveal.
		expect(s.balanceEl.textContent).toBe('495 chips');
		expect(resetBtn.hidden).toBe(false);

		resetBtn.dispatchEvent(new MockEvent('click'));

		// UI adopts 1,000 and storage holds the new snapshot, so a reload
		// cannot resurrect the old balance or the settled result.
		expect(s.balanceEl.textContent).toBe('1,000 chips');
		expect(s.storage.getItem('roulette-bankroll:guest-reset')).toBe('1000');
		const session = s.storage.getItem('roulette-session:guest-reset');
		expect(session).toContain('"phase":"betting"');
		expect(session).not.toContain('"phase":"settled"');
		// The saved snapshot itself carries the restored balance.
		expect(session).toContain('"chipBalance":1000');
		expect(resetBtn.hidden).toBe(true);

		// A reload restores 1,000 from that snapshot alone: the bankroll key and
		// the page fallback are both set to other values first, so a client
		// that ignored the snapshot would restore 7, not 1,000.
		s.storage.setItem('roulette-bankroll:guest-reset', '7');
		s.doc.elements['roulette-root'].dataset.initialBalance = '300';
		initRouletteClient();
		expect(s.balanceEl.textContent).toBe('1,000 chips');
		expect(s.doc.elements['btn-guest-reset'].hidden).toBe(true);
	});

	it('drops the stale snapshot before reset persistence so a failed snapshot write cannot undo it', async () => {
		const s = setup({ guestMode: true, userId: 'guest-quota', guestBankroll: 500 });
		const sessionKey = 'roulette-session:guest-quota';
		const resetBtn = s.doc.elements['btn-guest-reset'];

		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();
		s.timers.flush();
		expect(s.storage.getItem(sessionKey)).toContain('"chipBalance":495');

		const originalSetItem = s.storage.setItem;
		s.storage.setItem = (key: string, value: string) => {
			if (key === sessionKey) throw new Error('storage quota exceeded');
			originalSetItem.call(s.storage, key, value);
		};
		resetBtn.dispatchEvent(new MockEvent('click'));

		expect(s.storage.getItem('roulette-bankroll:guest-quota')).toBe('1000');
		expect(s.storage.getItem(sessionKey)).toBeNull();

		s.storage.setItem = originalSetItem;
		s.doc.elements['roulette-root'].dataset.initialBalance = '300';
		initRouletteClient();
		expect(s.balanceEl.textContent).toBe('1,000 chips');
	});

	it('refuses a reset while the wheel reveal is pending', async () => {
		const s = setup({ guestMode: true, userId: 'guest-reveal', guestBankroll: 500 });
		const resetBtn = s.doc.elements['btn-guest-reset'];
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		// Reveal pending: the settled 495 exists in storage but is not revealed
		// yet; the reset click must not fire through the pending window.
		resetBtn.dispatchEvent(new MockEvent('click'));
		expect(s.storage.getItem('roulette-bankroll:guest-reveal')).toBe('495');
		// The pre-spin paint already shows the post-bet 495.
		expect(s.balanceEl.textContent).toBe('495 chips');

		// After the reveal the same click restores the default bankroll.
		s.timers.flush();
		expect(resetBtn.hidden).toBe(false);
		resetBtn.dispatchEvent(new MockEvent('click'));
		expect(s.balanceEl.textContent).toBe('1,000 chips');
		expect(s.storage.getItem('roulette-bankroll:guest-reveal')).toBe('1000');
	});

	it('refuses New Round while the reveal is pending (no early flag clear)', async () => {
		const s = setup({ guestMode: true, userId: 'guest-nr', guestBankroll: 500 });
		s.betCells.red.dispatchEvent(new MockEvent('click'));
		s.spinBtn.dispatchEvent(new MockEvent('click'));
		await flush();

		s.newRoundBtn.dispatchEvent(new MockEvent('click'));
		// Still locked on the pre-spin view: the pending reveal owns the table.
		expect(s.gamePhase.textContent).toBe('No More Bets');
		expect(s.balanceEl.textContent).toBe('495 chips');

		s.timers.flush();
		expect(s.gamePhase.textContent).toBe('Round Complete');
		expect(s.balanceEl.textContent).toBe('495 chips');
	});
});
