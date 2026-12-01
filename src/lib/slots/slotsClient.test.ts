import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { SettlementGate } from '../wallet';
import { SlotsGame } from './SlotsGame';
import {
	buildSlotsSettlementCommand,
	canStartSlotsSpin,
	initSlotsClient,
	retrySlotsSettlement,
} from './slotsClient';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const slotsWindow = new Window();

function restoreGlobal(desc: PropertyDescriptor | undefined, key: string): void {
	if (desc) Object.defineProperty(globalThis, key, desc);
	else Reflect.deleteProperty(globalThis, key);
}

beforeAll(() => {
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: slotsWindow,
	});
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: slotsWindow.document,
	});
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: slotsWindow.localStorage,
	});
});

afterAll(() => {
	slotsWindow.close();
	restoreGlobal(originalWindow, 'window');
	restoreGlobal(originalDocument, 'document');
	restoreGlobal(originalLocalStorage, 'localStorage');
});

function makeSlotsRoot(): HTMLElement {
	const root = document.createElement('div');
	root.id = 'slots-root';
	root.dataset.userId = 'slots-test-user';
	root.dataset.guestMode = 'true';
	root.dataset.initialBalance = '1000';
	root.innerHTML = `
		<span id="chip-balance">1000</span>
		<span id="current-bet">1</span>
		<button id="btn-spin">Spin</button>
		<button id="btn-guest-reset" hidden></button>
		<div id="game-status" class="hidden"></div>
		<div id="last-result"></div>
		<div id="last-win"></div>
		<div id="recent-spins"></div>
		<div id="reel-window">
			${Array.from(
				{ length: 5 },
				(_, reel) => `
				<div class="reel" data-reel="${reel}">
					${Array.from(
						{ length: 3 },
						(_, row) => `
						<div class="symbol-cell" data-reel="${reel}" data-row="${row}">
							<span class="symbol-glyph"></span>
						</div>
					`,
					).join('')}
				</div>
			`,
			).join('')}
		</div>
		<div id="settings-panel" class="hidden"></div>
		<div id="paytable-panel" class="hidden"></div>
	`;
	document.body.appendChild(root);
	return root;
}

describe('Slots wallet settlement client', () => {
	test('builds one wallet command from a spin result', () => {
		expect(buildSlotsSettlementCommand('slots-win', { netDelta: 120, lineWins: [] })).toEqual({
			settlementId: 'slots-win',
			game: 'slots',
			delta: 120,
			stats: { rounds: 1, wins: 1, losses: 0, biggestWin: 120 },
		});
		expect(
			'feats' in buildSlotsSettlementCommand('slots-win', { netDelta: 120, lineWins: [] }),
		).toBe(false);
	});

	test('reports the jackpot feat for a 5× seven line win', () => {
		const command = buildSlotsSettlementCommand('slots-jackpot', {
			netDelta: 500,
			lineWins: [
				{ paylineIndex: 0, symbol: 'cherry', count: 3, multiplier: 1, payout: 5 },
				{ paylineIndex: 2, symbol: 'seven', count: 5, multiplier: 50, payout: 250 },
			],
		});
		expect(command.feats).toEqual(['jackpot']);
	});

	test('reports no jackpot feat for a 4× seven line win', () => {
		const command = buildSlotsSettlementCommand('slots-four', {
			netDelta: 20,
			lineWins: [{ paylineIndex: 1, symbol: 'seven', count: 4, multiplier: 10, payout: 20 }],
		});
		expect('feats' in command).toBe(false);
	});

	test('blocks an authenticated spin while the shared gate is blocked', () => {
		const gate = { isBlocked: true } as SettlementGate;
		expect(canStartSlotsSpin({ isGuestMode: false, gate })).toBe(false);
	});

	test('does not block guest spins on an authenticated settlement gate', () => {
		const gate = { isBlocked: true } as SettlementGate;
		expect(canStartSlotsSpin({ isGuestMode: true, gate })).toBe(true);
	});

	test('delegates Retry to the shared settlement gate', async () => {
		let retryCalls = 0;
		const result = await retrySlotsSettlement({
			retry: async () => {
				retryCalls += 1;
				return { balance: 1_025, duplicate: false };
			},
		});

		expect(retryCalls).toBe(1);
		expect(result).toEqual({ balance: 1_025, duplicate: false });
	});

	test('guest spin re-enables the control after completion for a second spin', () => {
		localStorage.clear();
		localStorage.setItem(
			'arcturus:slots:settings:slots-test-user',
			JSON.stringify({ quickSpin: true }),
		);
		const root = makeSlotsRoot();
		try {
			initSlotsClient();
			const spinButton = document.getElementById('btn-spin') as HTMLButtonElement;
			expect(spinButton.disabled).toBe(false);

			spinButton.click();
			expect(spinButton.disabled).toBe(false);

			spinButton.click();
			expect(spinButton.disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('guest reset confirms the restored practice balance in the status line', () => {
		localStorage.clear();
		localStorage.setItem(
			'arcturus:slots:settings:slots-test-user',
			JSON.stringify({ quickSpin: true }),
		);
		localStorage.setItem('slots-bankroll:slots-test-user', '25');
		const root = makeSlotsRoot();
		try {
			initSlotsClient();
			const resetButton = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			expect(resetButton.hidden).toBe(false);

			resetButton.click();

			expect((document.getElementById('chip-balance') as HTMLElement).textContent).toBe(
				'1,000 chips',
			);
			expect((document.getElementById('game-status') as HTMLElement).textContent).toBe(
				'Practice balance restored to 1,000 chips.',
			);
		} finally {
			root.remove();
		}
	});

	test('a stale guest reset click during an in-flight spin leaves balance and bankroll untouched', async () => {
		localStorage.clear();
		localStorage.setItem(
			'arcturus:slots:settings:slots-test-user',
			JSON.stringify({ quickSpin: false, spinSpeed: 'fast' }),
		);
		localStorage.setItem('slots-bankroll:slots-test-user', '25');
		const root = makeSlotsRoot();
		// initSlotsClient stays void in production; capture the game it builds
		// with a call-through spy on the class prototype (this = the instance).
		const balanceCalls: SlotsGame[] = [];
		const originalGetBalance = SlotsGame.prototype.getBalance;
		const getBalanceSpy = spyOn(SlotsGame.prototype, 'getBalance').mockImplementation(function (
			this: SlotsGame,
		) {
			balanceCalls.push(this);
			return originalGetBalance.call(this);
		});
		try {
			initSlotsClient();
			const game = balanceCalls[0];
			if (!game) throw new Error('slots client failed to initialize');
			const resetButton = document.getElementById('btn-guest-reset') as HTMLButtonElement;
			const balanceEl = document.getElementById('chip-balance') as HTMLElement;
			// A low balance offers the reset while idle, and the pre-spin baseline
			// is exactly 25 on screen and in storage.
			expect(resetButton.hidden).toBe(false);
			expect(balanceEl.textContent).toBe('25 chips');
			expect(localStorage.getItem('slots-bankroll:slots-test-user')).toBe('25');

			(document.getElementById('btn-spin') as HTMLButtonElement).click();
			// In-flight: the offer hides and a stale click cannot adopt 1,000.
			expect(resetButton.hidden).toBe(true);
			// Pre-click baseline while the spin is in flight (the bet deduction
			// has already rendered and persisted).
			const displayedInFlight = balanceEl.textContent;
			const storedInFlight = localStorage.getItem('slots-bankroll:slots-test-user');
			const domainInFlight = game.getBalance();
			resetButton.click();
			// The stale click changed nothing: the displayed balance, the domain
			// balance behind it and the stored bankroll all keep their pre-click
			// values (an adoption would render, mutate and persist 1,000 here).
			expect(balanceEl.textContent).toBe(displayedInFlight);
			expect(game.getBalance()).toBe(domainInFlight);
			expect(localStorage.getItem('slots-bankroll:slots-test-user')).toBe(storedInFlight);

			// The delayed reveal settles the spin; the offer only returns for a
			// balance still below the default — never for a phantom restore.
			await new Promise((resolve) => setTimeout(resolve, 700));
			const stored = localStorage.getItem('slots-bankroll:slots-test-user');
			expect(stored).not.toBe('1000');
			expect(resetButton.hidden).toBe(stored !== null && Number(stored) < 1000 ? false : true);
		} finally {
			getBalanceSpy.mockRestore();
			root.remove();
		}
	});
});
