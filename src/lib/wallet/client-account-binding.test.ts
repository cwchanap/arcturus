import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { WALLET_ACCOUNT_BINDING_HEADER, WALLET_ACCOUNT_BINDING_META } from './account-binding';
import { submitWalletSettlement } from './client';
import type { SettleRoundCommand } from './types';

const COMMAND: SettleRoundCommand = {
	settlementId: 'big-two-round-1',
	game: 'big-two',
	delta: -30,
	stats: { rounds: 1, wins: 0, losses: 1, biggestWin: 0 },
};

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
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
});

afterAll(() => {
	happyWindow.close();
	if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
	if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
	if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
});

describe('submitWalletSettlement account binding', () => {
	test('sends the static rendered account binding', async () => {
		document.head.innerHTML = '';
		const meta = document.createElement('meta');
		meta.setAttribute('name', WALLET_ACCOUNT_BINDING_META);
		meta.setAttribute('content', 'binding-for-account-a');
		document.head.appendChild(meta);

		const inits: RequestInit[] = [];
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			inits.push(init ?? {});
			return new Response(JSON.stringify({ balance: 970, duplicate: false }), { status: 200 });
		}) as typeof fetch;

		await submitWalletSettlement(COMMAND);

		expect(inits).toHaveLength(1);
		expect(new Headers(inits[0]?.headers).get(WALLET_ACCOUNT_BINDING_HEADER)).toBe(
			'binding-for-account-a',
		);
	});

	test('omits the account header when the page predates binding negotiation', async () => {
		document.head.innerHTML = '';
		const inits: RequestInit[] = [];
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			inits.push(init ?? {});
			return new Response(JSON.stringify({ balance: 970, duplicate: false }), { status: 200 });
		}) as typeof fetch;

		await submitWalletSettlement(COMMAND);

		expect(new Headers(inits[0]?.headers).get(WALLET_ACCOUNT_BINDING_HEADER)).toBeNull();
	});
});
