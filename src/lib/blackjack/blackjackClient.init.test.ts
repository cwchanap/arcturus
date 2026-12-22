import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { initBlackjackClient } from './blackjackClient';
import { BlackjackGame } from './BlackjackGame';

// ---------------------------------------------------------------------------
// happy-dom globals
// ---------------------------------------------------------------------------
const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const origSetTimeout = Object.getOwnPropertyDescriptor(globalThis, 'setTimeout');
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
	// Mock setTimeout to fire callbacks synchronously after a microtask tick.
	const realSetTimeout = (origSetTimeout?.value ?? setTimeout) as typeof setTimeout;
	Object.defineProperty(globalThis, 'setTimeout', {
		configurable: true,
		writable: true,
		value: ((cb: TimerHandler, _ms?: number) => realSetTimeout(cb, 0)) as typeof setTimeout,
	});
});

afterAll(() => {
	happyWindow.close();
	if (origWindow) Object.defineProperty(globalThis, 'window', origWindow);
	if (origDocument) Object.defineProperty(globalThis, 'document', origDocument);
	if (origFetch) Object.defineProperty(globalThis, 'fetch', origFetch);
	if (origSetTimeout) Object.defineProperty(globalThis, 'setTimeout', origSetTimeout);
	if (origLocalStorage) Object.defineProperty(globalThis, 'localStorage', origLocalStorage);
	if (origCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', origCustomEvent);
});

// ---------------------------------------------------------------------------
// DOM fixture helpers
// ---------------------------------------------------------------------------

function makeCardSlot(): HTMLElement {
	const slot = document.createElement('div');
	slot.className = 'card-slot';
	slot.setAttribute('data-slot-state', 'placeholder');

	const placeholder = document.createElement('div');
	placeholder.className = 'card-placeholder hidden';
	placeholder.setAttribute('data-placeholder', '');
	slot.appendChild(placeholder);

	const cardFace = document.createElement('div');
	cardFace.className = 'playing-card hidden';
	cardFace.setAttribute('data-card-face', '');

	const inner = document.createElement('div');
	inner.className = 'playing-card-inner';

	const cornerTop = document.createElement('div');
	cornerTop.className = 'card-corner card-corner-top';
	const rankTop = document.createElement('span');
	rankTop.className = 'card-rank';
	rankTop.setAttribute('data-rank', '');
	const suitSmallTop = document.createElement('span');
	suitSmallTop.className = 'card-suit-small';
	suitSmallTop.setAttribute('data-suit-small', '');
	cornerTop.appendChild(rankTop);
	cornerTop.appendChild(suitSmallTop);

	const suitCenter = document.createElement('span');
	suitCenter.className = 'card-suit-center';
	suitCenter.setAttribute('data-suit-center', '');

	const cornerBottom = document.createElement('div');
	cornerBottom.className = 'card-corner card-corner-bottom';
	const rankBottom = document.createElement('span');
	rankBottom.className = 'card-rank';
	rankBottom.setAttribute('data-rank', '');
	const suitSmallBottom = document.createElement('span');
	suitSmallBottom.className = 'card-suit-small';
	suitSmallBottom.setAttribute('data-suit-small', '');
	cornerBottom.appendChild(rankBottom);
	cornerBottom.appendChild(suitSmallBottom);

	inner.appendChild(cornerTop);
	inner.appendChild(suitCenter);
	inner.appendChild(cornerBottom);
	cardFace.appendChild(inner);
	slot.appendChild(cardFace);

	const cardBack = document.createElement('div');
	cardBack.className = 'playing-card-back hidden';
	cardBack.setAttribute('data-card-back', '');
	slot.appendChild(cardBack);

	return slot;
}

function makeCardContainer(id: string, maxCards: number): HTMLElement {
	const container = document.createElement('div');
	container.id = id;
	container.className = 'flex justify-center gap-2 flex-wrap items-center';
	container.setAttribute('data-card-container', '');
	for (let i = 0; i < maxCards; i++) {
		container.appendChild(makeCardSlot());
	}
	return container;
}

function makeSplitHandsContainer(
	id: string,
	maxHands: number,
	maxCardsPerHand: number,
): HTMLElement {
	const container = document.createElement('div');
	container.id = id;
	container.className = 'hidden flex-wrap justify-center gap-4';
	container.setAttribute('data-split-hands-container', '');
	for (let h = 0; h < maxHands; h++) {
		const handContainer = document.createElement('div');
		handContainer.className = 'hand-container hidden';
		handContainer.setAttribute('data-hand-index', String(h));
		handContainer.setAttribute('data-hand-active', 'false');

		const label = document.createElement('div');
		label.className = 'hand-label';
		label.setAttribute('data-hand-label', '');
		label.textContent = `Hand ${h + 1}`;
		handContainer.appendChild(label);

		const handCards = document.createElement('div');
		handCards.className = 'hand-cards flex gap-2';
		handCards.setAttribute('data-hand-cards', '');
		for (let c = 0; c < maxCardsPerHand; c++) {
			handCards.appendChild(makeCardSlot());
		}
		handContainer.appendChild(handCards);

		const value = document.createElement('div');
		value.className = 'hand-value';
		value.setAttribute('data-hand-value', '');
		value.textContent = '-';
		handContainer.appendChild(value);

		const bet = document.createElement('div');
		bet.className = 'hand-bet';
		bet.setAttribute('data-hand-bet', '');
		bet.textContent = '0 chips';
		handContainer.appendChild(bet);

		container.appendChild(handContainer);
	}
	return container;
}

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
}

function installFetch(config: FetchConfig = {}): { calls: Array<{ url: string }> } {
	const calls: Array<{ url: string }> = [];
	let settlementCall = 0;
	(globalThis as typeof globalThis & { fetch: typeof fetch }).fetch = (async (
		url: string | URL | Request,
	) => {
		const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
		calls.push({ url: urlStr });
		if (urlStr === '/api/wallet/settle') {
			const settlement = config.settlement;
			if (typeof settlement === 'function') {
				settlementCall += 1;
				return settlement(settlementCall);
			}
			return settlement ?? makeResponse(200, { balance: 950, duplicate: false });
		}
		return makeResponse(404, {});
	}) as unknown as typeof fetch;
	return { calls };
}

function buildBlackjackDOM(options: {
	guestMode?: boolean;
	userId?: string;
	initialBalance?: number;
}): HTMLElement {
	const root = document.createElement('div');
	root.id = 'blackjack-root';
	root.setAttribute('data-user-id', options.userId ?? 'user-1');
	root.dataset.guestMode = options.guestMode ? 'true' : 'false';
	root.dataset.initialBalance = String(options.initialBalance ?? 1000);

	// Player balance display
	const balanceWrapper = document.createElement('div');
	const balanceEl = document.createElement('div');
	balanceEl.id = 'player-balance';
	balanceEl.textContent = `${(options.initialBalance ?? 1000).toLocaleString()} chips`;
	balanceWrapper.appendChild(balanceEl);
	root.appendChild(balanceWrapper);

	// Game status — must have a parent for settlement recovery controls
	const statusWrapper = document.createElement('div');
	const statusEl = document.createElement('div');
	statusEl.id = 'game-status';
	statusEl.textContent = 'Place your bet to start';
	statusWrapper.appendChild(statusEl);
	root.appendChild(statusWrapper);

	// Dealer area
	const dealerValue = document.createElement('div');
	dealerValue.id = 'dealer-value';
	dealerValue.textContent = '?';
	root.appendChild(dealerValue);
	root.appendChild(makeCardContainer('dealer-cards', 10));

	// Player area
	const playerValue = document.createElement('div');
	playerValue.id = 'player-value';
	playerValue.textContent = '-';
	root.appendChild(playerValue);

	const singleHandContainer = document.createElement('div');
	singleHandContainer.id = 'player-cards-single';
	singleHandContainer.appendChild(makeCardContainer('player-cards', 10));
	root.appendChild(singleHandContainer);

	root.appendChild(makeSplitHandsContainer('player-cards-split', 4, 10));

	const currentBet = document.createElement('div');
	currentBet.id = 'current-bet';
	currentBet.textContent = 'Current Bet: 0 chips';
	root.appendChild(currentBet);

	// Betting controls
	const bettingControls = document.createElement('div');
	bettingControls.id = 'betting-controls';

	const betAmount = document.createElement('input');
	betAmount.id = 'bet-amount';
	betAmount.type = 'number';
	betAmount.value = '50';
	betAmount.min = '10';
	betAmount.max = '500';
	bettingControls.appendChild(betAmount);

	// Quick bet buttons
	for (const amt of [25, 50, 100, 200]) {
		const quickBtn = document.createElement('button');
		quickBtn.className = 'bet-quick';
		quickBtn.setAttribute('data-amount', String(amt));
		bettingControls.appendChild(quickBtn);
	}

	const btnDeal = document.createElement('button');
	btnDeal.id = 'btn-deal';
	btnDeal.textContent = 'DEAL CARDS';
	bettingControls.appendChild(btnDeal);
	for (const id of ['btn-rebet', 'btn-max-bet']) {
		const button = document.createElement('button');
		button.id = id;
		bettingControls.appendChild(button);
	}

	root.appendChild(bettingControls);

	// Game controls
	const gameControls = document.createElement('div');
	gameControls.id = 'game-controls';
	gameControls.className = 'hidden';

	const btnHit = document.createElement('button');
	btnHit.id = 'btn-hit';
	gameControls.appendChild(btnHit);

	const btnStand = document.createElement('button');
	btnStand.id = 'btn-stand';
	gameControls.appendChild(btnStand);

	const btnDouble = document.createElement('button');
	btnDouble.id = 'btn-double';
	gameControls.appendChild(btnDouble);

	const btnSplit = document.createElement('button');
	btnSplit.id = 'btn-split';
	gameControls.appendChild(btnSplit);

	const btnNewRound = document.createElement('button');
	btnNewRound.id = 'btn-new-round';
	btnNewRound.className = 'hidden';
	gameControls.appendChild(btnNewRound);

	root.appendChild(gameControls);

	// AI Rival
	const aiRivalStatus = document.createElement('div');
	aiRivalStatus.id = 'ai-rival-status';
	root.appendChild(aiRivalStatus);

	const btnAiRival = document.createElement('button');
	btnAiRival.id = 'btn-ai-rival';
	const btnAiRivalText = document.createElement('span');
	btnAiRivalText.id = 'btn-ai-rival-text';
	btnAiRivalText.textContent = 'Ask AI Rival';
	btnAiRival.appendChild(btnAiRivalText);
	root.appendChild(btnAiRival);

	const aiAdviceBox = document.createElement('div');
	aiAdviceBox.id = 'ai-advice-box';
	aiAdviceBox.className = 'hidden';
	const aiAdviceAction = document.createElement('div');
	aiAdviceAction.id = 'ai-advice-action';
	const aiAdviceReasoning = document.createElement('div');
	aiAdviceReasoning.id = 'ai-advice-reasoning';
	aiAdviceBox.appendChild(aiAdviceAction);
	aiAdviceBox.appendChild(aiAdviceReasoning);
	root.appendChild(aiAdviceBox);

	// Settings panel
	const btnToggleSettings = document.createElement('button');
	btnToggleSettings.id = 'btn-toggle-settings';
	root.appendChild(btnToggleSettings);

	const settingsPanel = document.createElement('div');
	settingsPanel.id = 'settings-panel';
	settingsPanel.className = 'hidden';
	root.appendChild(settingsPanel);

	const btnGuestReset = document.createElement('button');
	btnGuestReset.id = 'btn-guest-reset';
	btnGuestReset.className = 'hidden';
	statusWrapper.appendChild(btnGuestReset);

	const minBetInput = document.createElement('input');
	minBetInput.id = 'setting-min-bet';
	minBetInput.type = 'number';
	minBetInput.value = '10';
	settingsPanel.appendChild(minBetInput);

	const maxBetInput = document.createElement('input');
	maxBetInput.id = 'setting-max-bet';
	maxBetInput.type = 'number';
	maxBetInput.value = '1000';
	settingsPanel.appendChild(maxBetInput);

	const dealerSpeedSelect = document.createElement('select');
	dealerSpeedSelect.id = 'setting-dealer-speed';
	dealerSpeedSelect.value = 'normal';
	settingsPanel.appendChild(dealerSpeedSelect);

	const btnSaveSettings = document.createElement('button');
	btnSaveSettings.id = 'btn-save-settings';
	settingsPanel.appendChild(btnSaveSettings);

	const btnResetSettings = document.createElement('button');
	btnResetSettings.id = 'btn-reset-settings';
	settingsPanel.appendChild(btnResetSettings);

	// Achievement toast
	const achievementToast = document.createElement('div');
	achievementToast.id = 'achievement-toast';
	const achievementIcon = document.createElement('span');
	achievementIcon.id = 'achievement-icon';
	const achievementName = document.createElement('p');
	achievementName.id = 'achievement-name';
	achievementToast.appendChild(achievementIcon);
	achievementToast.appendChild(achievementName);
	root.appendChild(achievementToast);

	document.body.appendChild(root);
	return root;
}

async function flush(ms = 10): Promise<void> {
	for (let i = 0; i < ms; i++) {
		await new Promise((resolve) => {
			const realSetTimeout = (origSetTimeout?.value ?? setTimeout) as typeof setTimeout;
			realSetTimeout(resolve, 0);
		});
	}
}

function clickDeal(): void {
	(document.getElementById('btn-deal') as HTMLButtonElement).click();
}

function clickStand(): void {
	(document.getElementById('btn-stand') as HTMLButtonElement).click();
}

function clickNewRound(): void {
	(document.getElementById('btn-new-round') as HTMLButtonElement).click();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Blackjack client initialization and settlement flow', () => {
	test('initializes in guest mode and persists bankroll locally after a round', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-1', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		// Deal and stand to complete a round
		clickDeal();
		await flush(2);
		clickStand();
		await flush(10);

		// The new round button should be visible after round completion
		const btnNewRound = document.getElementById('btn-new-round') as HTMLButtonElement;
		expect(btnNewRound.classList.contains('hidden')).toBe(false);

		// Guest bankroll should be persisted to localStorage
		const stored = localStorage.getItem('blackjack-bankroll:guest-1');
		expect(stored).not.toBeNull();

		root.remove();
	});

	test('guest mode shows local advice without sending local keys to a provider', async () => {
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-ai', initialBalance: 1000 });
		localStorage.setItem(
			'arcturus-ai-settings',
			JSON.stringify({ provider: 'openai', model: 'gpt-4o', apiKey: 'stale-guest-key' }),
		);
		const { calls } = installFetch();
		const originalRandom = Math.random;
		Math.random = () => 0.999999;
		try {
			initBlackjackClient();
			await flush(5);

			clickDeal();
			await flush(2);
			(document.getElementById('btn-ai-rival') as HTMLButtonElement).click();
			await flush(2);

			expect(document.getElementById('ai-advice-action')?.textContent).toContain('Recommended:');
			expect(calls.some((call) => call.url.includes('api.openai.com'))).toBe(false);
		} finally {
			Math.random = originalRandom;
			localStorage.removeItem('arcturus-ai-settings');
			root.remove();
		}
	});

	test('round completion does not perform automatic provider traffic', async () => {
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-ai', initialBalance: 1000 });
		const { calls } = installFetch();
		try {
			initBlackjackClient();
			await flush(5);

			clickDeal();
			await flush(2);
			clickStand();
			await flush(15);

			expect(calls.some((call) => call.url.includes('api.openai.com'))).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('settlement success adopts server balance and hides recovery controls', async () => {
		installFetch({
			settlement: makeResponse(200, { balance: 950, duplicate: false }),
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-1', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		// Balance should reflect the server-settled amount
		const balanceEl = document.getElementById('player-balance') as HTMLElement;
		expect(balanceEl.textContent).toContain('950');

		// Recovery container should be hidden
		const recoveryContainer = document.getElementById('settlement-recovery');
		expect(recoveryContainer?.classList.contains('hidden')).toBe(true);

		root.remove();
	});

	test('settlement failure shows recovery controls with retry/reset buttons', async () => {
		installFetch({
			settlement: makeResponse(500, { error: 'INTERNAL_ERROR' }),
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-2', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		// Recovery container should be visible
		const recoveryContainer = document.getElementById('settlement-recovery');
		expect(recoveryContainer).not.toBeNull();
		expect(recoveryContainer?.classList.contains('hidden')).toBe(false);

		// Status should show the failure message
		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Settlement failed');

		// Retry and reset buttons should exist
		expect(document.getElementById('btn-retry-settlement')).not.toBeNull();
		expect(document.getElementById('btn-reset-settlement')).not.toBeNull();

		root.remove();
	});

	test('retry handler re-attempts settlement and adopts the result on success', async () => {
		let settlementCall = 0;
		installFetch({
			settlement: () => {
				settlementCall += 1;
				return settlementCall === 1
					? makeResponse(500, { error: 'INTERNAL_ERROR' })
					: makeResponse(200, { balance: 960, duplicate: false });
			},
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-3', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		// First settlement failed
		const recoveryContainer = document.getElementById('settlement-recovery');
		expect(recoveryContainer?.classList.contains('hidden')).toBe(false);

		// Click retry
		(document.getElementById('btn-retry-settlement') as HTMLButtonElement).click();
		await flush(15);

		// Recovery should be hidden and balance adopted
		expect(recoveryContainer?.classList.contains('hidden')).toBe(true);
		const balanceEl = document.getElementById('player-balance') as HTMLElement;
		expect(balanceEl.textContent).toContain('960');

		root.remove();
	});

	test('reset handler clears the gate and restores the server-synced balance', async () => {
		installFetch({
			settlement: makeResponse(500, { error: 'INTERNAL_ERROR' }),
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-4', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		const recoveryContainer = document.getElementById('settlement-recovery');
		expect(recoveryContainer?.classList.contains('hidden')).toBe(false);

		// Click reset
		(document.getElementById('btn-reset-settlement') as HTMLButtonElement).click();
		await flush(5);

		// Recovery should be hidden
		expect(recoveryContainer?.classList.contains('hidden')).toBe(true);
		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Settlement reset');

		root.remove();
	});

	test('account mismatch tells the player to reload and blocks reset plus new rounds', async () => {
		const { calls } = installFetch({
			settlement: makeResponse(409, { error: 'SETTLEMENT_ACCOUNT_MISMATCH' }),
		});
		const root = buildBlackjackDOM({
			guestMode: false,
			userId: 'auth-mismatch',
			initialBalance: 1000,
		});
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		const reloadCopy =
			'You signed in as a different account in another tab. Reload this page before playing again.';
		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toBe(reloadCopy);
		expect((document.getElementById('btn-retry-settlement') as HTMLButtonElement).disabled).toBe(
			true,
		);
		expect((document.getElementById('btn-reset-settlement') as HTMLButtonElement).disabled).toBe(
			true,
		);

		// happy-dom drops real clicks on disabled buttons; dispatch directly to exercise the guard.
		(document.getElementById('btn-reset-settlement') as HTMLButtonElement).dispatchEvent(
			new happyWindow.Event('click') as unknown as Event,
		);
		await flush(2);
		clickNewRound();
		await flush(5);

		expect(statusEl.textContent).toBe(reloadCopy);
		expect(document.getElementById('settlement-recovery')?.classList.contains('hidden')).toBe(
			false,
		);
		expect(calls.filter((call) => call.url === '/api/wallet/settle')).toHaveLength(1);

		root.remove();
	});

	test('blocks a new authenticated round while settlement is pending', async () => {
		installFetch({
			settlement: makeResponse(500, { error: 'INTERNAL_ERROR' }),
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-5', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		clickDeal();
		await flush(2);
		clickStand();
		await flush(15);

		// Settlement failed → gate is blocked. Click new round.
		clickNewRound();
		await flush(5);

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Settlement is still pending');

		root.remove();
	});

	test('dispatches achievement-earned event when settlement returns new achievements', async () => {
		installFetch({
			settlement: makeResponse(200, {
				balance: 1050,
				duplicate: false,
				newAchievements: [{ id: 'bj-win', icon: '🃏' }],
			}),
		});
		const root = buildBlackjackDOM({ guestMode: false, userId: 'auth-6', initialBalance: 1000 });

		const events: Array<{ achievements: unknown[] }> = [];
		const handler = (e: Event) => {
			const detail = (e as CustomEvent).detail as { achievements: unknown[] };
			events.push(detail);
		};
		window.addEventListener('achievement-earned', handler);

		try {
			initBlackjackClient();
			await flush(5);

			clickDeal();
			await flush(2);
			clickStand();
			await flush(15);

			expect(events).toHaveLength(1);
			expect(events[0].achievements).toEqual([{ id: 'bj-win', icon: '🃏' }]);
		} finally {
			window.removeEventListener('achievement-earned', handler);
			root.remove();
		}
	});

	test('quick bet buttons update the bet amount input', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-2', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
		const quickButtons = root.querySelectorAll<HTMLButtonElement>('.bet-quick');
		expect(quickButtons.length).toBeGreaterThan(0);

		// Click the 100 quick bet button
		const hundredBtn = Array.from(quickButtons).find(
			(b) => b.getAttribute('data-amount') === '100',
		);
		hundredBtn?.click();
		expect(betAmountInput.value).toBe('100');
		expect(hundredBtn?.getAttribute('aria-pressed')).toBe('true');
		betAmountInput.value = '75';
		betAmountInput.dispatchEvent(new happyWindow.Event('input') as unknown as Event);
		expect(hundredBtn?.getAttribute('aria-pressed')).toBe('false');

		root.remove();
	});

	test('rebet remembers the dealt wager and max honors both balance and configured limits', async () => {
		installFetch();
		const root = buildBlackjackDOM({
			guestMode: true,
			userId: 'cabinet-bets',
			initialBalance: 300,
		});
		initBlackjackClient();
		const input = document.getElementById('bet-amount') as HTMLInputElement;
		const max = document.getElementById('btn-max-bet') as HTMLButtonElement;
		max.click();
		expect(input.value).toBe('300');
		(document.getElementById('setting-max-bet') as HTMLInputElement).value = '200';
		(document.getElementById('btn-save-settings') as HTMLButtonElement).click();
		max.click();
		expect(input.value).toBe('200');
		input.value = '25';
		clickDeal();
		input.value = '100';
		(document.getElementById('btn-rebet') as HTMLButtonElement).click();
		expect(input.value).toBe('25');
		clickStand();
		await flush(10);
		root.remove();
	});

	test('settings panel toggle focuses the first field when opened and hides the panel when closed', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-3', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const settingsPanel = document.getElementById('settings-panel') as HTMLElement;
		const btnToggle = document.getElementById('btn-toggle-settings') as HTMLButtonElement;
		expect(settingsPanel.classList.contains('hidden')).toBe(true);

		btnToggle.click();
		expect(settingsPanel.classList.contains('hidden')).toBe(false);
		expect(document.activeElement).toBe(document.getElementById('setting-min-bet'));

		btnToggle.click();
		expect(settingsPanel.classList.contains('hidden')).toBe(true);
		expect(document.activeElement).toBe(btnToggle);

		root.remove();
	});

	test('Escape inside the settings panel closes it and returns focus to the toggle', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-esc', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const settingsPanel = document.getElementById('settings-panel') as HTMLElement;
		const btnToggle = document.getElementById('btn-toggle-settings') as HTMLButtonElement;
		btnToggle.click();
		expect(settingsPanel.classList.contains('hidden')).toBe(false);

		settingsPanel.dispatchEvent(
			new happyWindow.KeyboardEvent('keydown', {
				key: 'Escape',
				bubbles: true,
			}) as unknown as Event,
		);
		expect(settingsPanel.classList.contains('hidden')).toBe(true);
		expect(btnToggle.getAttribute('aria-expanded')).toBe('false');
		expect(document.activeElement).toBe(btnToggle);

		root.remove();
	});

	test('save settings validates bet limits and shows an error for invalid values', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-4', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const minBetInput = document.getElementById('setting-min-bet') as HTMLInputElement;
		const maxBetInput = document.getElementById('setting-max-bet') as HTMLInputElement;
		// Set min >= max to trigger validation error
		minBetInput.value = '500';
		maxBetInput.value = '100';

		(document.getElementById('btn-save-settings') as HTMLButtonElement).click();

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Minimum bet must not exceed maximum bet');

		root.remove();
	});

	test('reset settings restores defaults and updates the status', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-5', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		(document.getElementById('btn-reset-settings') as HTMLButtonElement).click();

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Settings reset to defaults');

		root.remove();
	});

	test('deal button rejects a bet exceeding the balance', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-6', initialBalance: 100 });
		initBlackjackClient();
		await flush(5);

		const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
		betAmountInput.value = '500'; // exceeds 100 balance

		clickDeal();
		await flush(2);

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Insufficient balance');

		root.remove();
	});

	test('deal button rejects a bet outside the configured limits', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-7', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
		betAmountInput.value = '5'; // below min bet of 10

		clickDeal();
		await flush(2);

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Bet must be between');

		root.remove();
	});

	test('localizes balance, status, and settings copy through the document locale', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-zh', initialBalance: 1000 });
		document.documentElement.dataset.locale = 'zh-Hant';
		try {
			initBlackjackClient();
			await flush(5);

			// Balance uses the localized amount template.
			expect(document.getElementById('player-balance')?.textContent).toBe('1,000 籌碼');

			// Settings status messages are localized.
			(document.getElementById('btn-reset-settings') as HTMLButtonElement).click();
			expect(document.getElementById('game-status')?.textContent).toBe('設定已重設為預設值。');

			// Betting validation shows the localized range sentence.
			const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
			betAmountInput.value = '5';
			clickDeal();
			await flush(2);
			expect(document.getElementById('game-status')?.textContent).toBe(
				'下注必須介於 10 籌碼 與 1,000 籌碼 之間',
			);
		} finally {
			delete document.documentElement.dataset.locale;
			root.remove();
		}
	});

	test('saving guest settings never writes the chip balance', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-save', initialBalance: 750 });
		initBlackjackClient();
		await flush(5);

		const minBetInput = document.getElementById('setting-min-bet') as HTMLInputElement;
		const maxBetInput = document.getElementById('setting-max-bet') as HTMLInputElement;
		minBetInput.value = '20';
		maxBetInput.value = '400';
		(document.getElementById('btn-save-settings') as HTMLButtonElement).click();
		await flush(2);

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Settings saved');
		// The balance stays exactly as restored from the bankroll; settings
		// are limits only.
		expect((document.getElementById('player-balance') as HTMLElement).textContent).toContain('750');
		// No round was played and no settings-save balance write happens, so
		// the bankroll key is never touched.
		expect(localStorage.getItem('blackjack-bankroll:guest-save')).toBeNull();

		root.remove();
	});

	test('save settings rejects a minimum bet above the practice-reset cap', async () => {
		installFetch();
		const root = buildBlackjackDOM({ guestMode: true, userId: 'guest-cap', initialBalance: 1000 });
		initBlackjackClient();
		await flush(5);

		const minBetInput = document.getElementById('setting-min-bet') as HTMLInputElement;
		const maxBetInput = document.getElementById('setting-max-bet') as HTMLInputElement;
		minBetInput.value = '2000';
		maxBetInput.value = '5000';
		(document.getElementById('btn-save-settings') as HTMLButtonElement).click();
		await flush(2);

		const statusEl = document.getElementById('game-status') as HTMLElement;
		expect(statusEl.textContent).toContain('Minimum bet cannot exceed');
		// Stored settings keep the previous valid values.
		const stored = JSON.parse(
			localStorage.getItem('arcturus:blackjack:settings:guest-cap') ?? '{}',
		);
		expect(stored.minBet).toBeUndefined();

		root.remove();
	});

	test('guest reset restores the default bankroll from a settled busted hand', async () => {
		installFetch();
		// Math.random ~1 leaves the deck reading from its tail: the player is
		// dealt K+Q (20), hits 9 and busts — deterministic.
		const originalRandom = Math.random;
		Math.random = () => 0.999999;
		try {
			const root = buildBlackjackDOM({
				guestMode: true,
				userId: 'guest-reset',
				initialBalance: 100,
			});
			localStorage.setItem('blackjack-bankroll:guest-reset', '100');
			initBlackjackClient();
			await flush(5);

			const btnGuestReset = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			// A balance below the default offers the reset while betting.
			expect(btnGuestReset.hidden).toBe(false);

			// Play a busted round to reach the settled 'complete' phase with the
			// New Round button visible.
			const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
			betAmountInput.value = '50';
			clickDeal();
			await flush(2);
			const btnHit = document.getElementById('btn-hit') as HTMLButtonElement;
			let hits = 0;
			while (!btnHit.disabled && hits < 12) {
				btnHit.click();
				hits += 1;
			}
			await flush(10);

			const btnNewRound = document.getElementById('btn-new-round') as HTMLButtonElement;
			expect(btnNewRound.classList.contains('hidden')).toBe(false);

			// Reset from the settled busted hand: New Round cleanup first, then
			// adopt 1,000.
			btnGuestReset.click();
			await flush(5);

			expect((document.getElementById('player-balance') as HTMLElement).textContent).toContain(
				'1,000',
			);
			expect(localStorage.getItem('blackjack-bankroll:guest-reset')).toBe('1000');
			expect(btnNewRound.classList.contains('hidden')).toBe(true);
			// The betting UI is back and the offer is gone at the default balance.
			expect(
				(document.getElementById('betting-controls') as HTMLElement).classList.contains('hidden'),
			).toBe(false);
			expect(btnGuestReset.hidden).toBe(true);

			root.remove();
		} finally {
			Math.random = originalRandom;
		}
	});

	test('guest reset adopts the restored balance before persisting it', async () => {
		installFetch();
		const root = buildBlackjackDOM({
			guestMode: true,
			userId: 'guest-order',
			initialBalance: 100,
		});
		localStorage.setItem('blackjack-bankroll:guest-order', '100');

		const events: string[] = [];
		const originalSetBalance = BlackjackGame.prototype.setBalance;
		BlackjackGame.prototype.setBalance = function (this: BlackjackGame, balance: number) {
			if (balance === 1000) events.push('adopt');
			return originalSetBalance.call(this, balance);
		};
		const originalSetItem = localStorage.setItem;
		Object.defineProperty(localStorage, 'setItem', {
			configurable: true,
			writable: true,
			value: (key: string, value: string) => {
				if (key === 'blackjack-bankroll:guest-order' && value === '1000') events.push('persist');
				originalSetItem.call(localStorage, key, value);
			},
		});

		try {
			initBlackjackClient();
			await flush(5);
			events.length = 0;

			(document.getElementById('btn-guest-reset') as HTMLButtonElement).click();

			expect(events).toEqual(['adopt', 'persist']);
			expect(localStorage.getItem('blackjack-bankroll:guest-order')).toBe('1000');
		} finally {
			BlackjackGame.prototype.setBalance = originalSetBalance;
			Reflect.deleteProperty(localStorage, 'setItem');
			root.remove();
		}
	});

	test('guest reset leaves localStorage untouched when balance adoption is refused', async () => {
		installFetch();
		const root = buildBlackjackDOM({
			guestMode: true,
			userId: 'guest-refused',
			initialBalance: 100,
		});
		localStorage.setItem('blackjack-bankroll:guest-refused', '100');

		const originalSetBalance = BlackjackGame.prototype.setBalance;
		BlackjackGame.prototype.setBalance = () => false;

		try {
			initBlackjackClient();
			await flush(5);

			(document.getElementById('btn-guest-reset') as HTMLButtonElement).click();

			expect(localStorage.getItem('blackjack-bankroll:guest-refused')).toBe('100');
		} finally {
			BlackjackGame.prototype.setBalance = originalSetBalance;
			root.remove();
		}
	});

	test('guest reset is denied while a busted round is still pending completion', async () => {
		installFetch();
		// Math.random = ~1 leaves the deck unshuffled: the player draws
		// A+3 (soft 14), hits 5 (19), then 6 (bust) — deterministic.
		const originalRandom = Math.random;
		Math.random = () => 0.999999;
		try {
			const root = buildBlackjackDOM({
				guestMode: true,
				userId: 'guest-pending',
				initialBalance: 100,
			});
			initBlackjackClient();
			await flush(5);

			const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
			betAmountInput.value = '50';
			clickDeal();
			await flush(2);

			// Hit synchronously until the busting hit; the completion timer has
			// not fired, so the round is 'complete' without the New Round button.
			const btnHit = document.getElementById('btn-hit') as HTMLButtonElement;
			let hits = 0;
			while (!btnHit.disabled && hits < 12) {
				btnHit.click();
				hits += 1;
			}
			expect(hits).toBeLessThan(12);
			const btnNewRound = document.getElementById('btn-new-round') as HTMLButtonElement;
			expect(btnNewRound.classList.contains('hidden')).toBe(true);

			// A reset click in the pending window is refused.
			const btnGuestReset = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			btnGuestReset.click();
			expect(localStorage.getItem('blackjack-bankroll:guest-pending')).toBe('50');
			expect((document.getElementById('player-balance') as HTMLElement).textContent).toContain(
				'50',
			);

			// After the completion timer fires the hand is settled (bust keeps the
			// 50 remaining chips) and the same reset click restores the default
			// bankroll.
			await flush(10);
			expect(btnNewRound.classList.contains('hidden')).toBe(false);
			expect(localStorage.getItem('blackjack-bankroll:guest-pending')).toBe('50');
			btnGuestReset.click();
			await flush(5);

			expect((document.getElementById('player-balance') as HTMLElement).textContent).toContain(
				'1,000',
			);
			expect(localStorage.getItem('blackjack-bankroll:guest-pending')).toBe('1000');

			root.remove();
		} finally {
			Math.random = originalRandom;
		}
	});

	test('guest reset is denied while a hand is live (player turn and dealer turn)', async () => {
		installFetch();
		// Math.random ~1 leaves the deck reading from its tail: the player is
		// dealt K+Q (20) and the dealer J+10 (20), so dealing reaches a live
		// player turn and standing reaches the dealer turn deterministically.
		const originalRandom = Math.random;
		Math.random = () => 0.999999;
		try {
			const root = buildBlackjackDOM({
				guestMode: true,
				userId: 'guest-live',
				initialBalance: 100,
			});
			localStorage.setItem('blackjack-bankroll:guest-live', '100');
			initBlackjackClient();
			await flush(5);

			const btnGuestReset = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			// Idle betting phase with a short stack offers the reset.
			expect(btnGuestReset.hidden).toBe(false);

			const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
			betAmountInput.value = '50';
			clickDeal();
			await flush(2);

			// Player turn is live: the offer hides and a stale click cannot
			// restore the bankroll mid-hand.
			expect(btnGuestReset.hidden).toBe(true);
			btnGuestReset.click();
			expect(localStorage.getItem('blackjack-bankroll:guest-live')).toBe('50');

			// Dealer turn: standing hands over immediately; the reset stays
			// blocked while the dealer plays.
			clickStand();
			expect(btnGuestReset.hidden).toBe(true);
			btnGuestReset.click();
			expect(localStorage.getItem('blackjack-bankroll:guest-live')).toBe('50');
			expect((document.getElementById('player-balance') as HTMLElement).textContent).toContain(
				'50',
			);

			// Once the dealer settles (20 vs 20 push keeps 50), the round is
			// back in the betting phase and the same click restores the default
			// bankroll through the New Round cleanup.
			await flush(10);
			const btnNewRound = document.getElementById('btn-new-round') as HTMLButtonElement;
			expect(btnNewRound.classList.contains('hidden')).toBe(false);
			btnGuestReset.click();
			await flush(5);
			expect(localStorage.getItem('blackjack-bankroll:guest-live')).toBe('1000');

			root.remove();
		} finally {
			Math.random = originalRandom;
		}
	});

	test('guest reset is denied while an active split hand is live', async () => {
		installFetch();
		// Scripted Fisher-Yates: the first four shuffle calls pull K♥, K♠, 5♣ and
		// 9♦ to the deck tail (floor(r*(i+1)) === j selects each swap); every
		// later call returns ~1, an identity no-op swap. Dealing then gives the
		// player a splittable pair of kings against a dealer 5+9, reaching an
		// active two-hand player turn deterministically.
		const originalRandom = Math.random;
		const swapTargets = [12, 12, 30, 21];
		let shuffleCall = 0;
		Math.random = () => {
			shuffleCall += 1;
			if (shuffleCall <= swapTargets.length) {
				const i = 52 - shuffleCall;
				return (swapTargets[shuffleCall - 1] + 0.5) / (i + 1);
			}
			return 0.999999;
		};
		try {
			const root = buildBlackjackDOM({
				guestMode: true,
				userId: 'guest-split',
				initialBalance: 100,
			});
			localStorage.setItem('blackjack-bankroll:guest-split', '100');
			initBlackjackClient();
			await flush(5);

			const btnGuestReset = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			// Idle betting phase with a short stack offers the reset.
			expect(btnGuestReset.hidden).toBe(false);

			const betAmountInput = document.getElementById('bet-amount') as HTMLInputElement;
			betAmountInput.value = '50';
			clickDeal();
			await flush(2);

			const btnSplit = document.getElementById('btn-split') as HTMLButtonElement;
			expect(btnSplit.disabled).toBe(false);
			btnSplit.click();
			await flush(2);

			// The split is live (two hands on the player turn): the offer hides
			// and a stale click cannot restore the bankroll mid-hand (the split
			// stakes the second bet, so the persisted bankroll is the live 0).
			expect(btnGuestReset.hidden).toBe(true);
			btnGuestReset.click();
			expect(localStorage.getItem('blackjack-bankroll:guest-split')).toBe('0');
			expect((document.getElementById('player-balance') as HTMLElement).textContent).not.toContain(
				'1,000',
			);

			// Standing both hands lets the dealer play (5+9 draws 9♠, busting at
			// 23); the round settles the split winnings and the New Round cleanup
			// path then accepts the reset.
			clickStand();
			clickStand();
			await flush(10);
			const btnNewRound = document.getElementById('btn-new-round') as HTMLButtonElement;
			expect(btnNewRound.classList.contains('hidden')).toBe(false);
			btnGuestReset.click();
			await flush(5);
			expect(localStorage.getItem('blackjack-bankroll:guest-split')).toBe('1000');

			root.remove();
		} finally {
			Math.random = originalRandom;
		}
	});
});
