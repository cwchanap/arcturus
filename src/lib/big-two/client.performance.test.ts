import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { BigTwoTurnView } from './types';

const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const happyWindow = new Window();

let analyzeCalls = 0;
let createBigTwoClient: typeof import('./client').createBigTwoClient;

beforeAll(async () => {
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

	const actualGame = await import(`./game.ts?perf-real=${Date.now()}`);
	mock.module('./game', () => ({
		...actualGame,
		analyzeTurn: (view: BigTwoTurnView) => {
			analyzeCalls += 1;
			return actualGame.analyzeTurn(view);
		},
	}));
	({ createBigTwoClient } = await import(`./client.ts?perf-client=${Date.now()}`));
});

afterAll(async () => {
	const actualGame = await import(`./game.ts?restore=${Date.now()}`);
	mock.module('./game', () => actualGame);
	mock.restore();
	happyWindow.close();
	const restore = (name: string, original: PropertyDescriptor | undefined): void => {
		if (original) Object.defineProperty(globalThis, name, original);
		else delete (globalThis as Record<string, unknown>)[name];
	};
	restore('window', origWindow);
	restore('document', origDocument);
	restore('localStorage', origLocalStorage);
});

function makeRng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** Smallest DOM contract needed to deal and combo-sort one real hand. */
function buildMinimalBigTwoDOM(): HTMLElement {
	const root = document.createElement('div');
	root.id = 'big-two-root';
	root.dataset.userId = 'anonymous';
	root.dataset.guestMode = 'true';
	root.dataset.initialBalance = '1000';

	const balance = document.createElement('span');
	balance.id = 'chip-balance';
	root.appendChild(balance);

	const board = document.createElement('div');
	board.setAttribute('data-stakes-board', '');
	const stake = document.createElement('button');
	stake.type = 'button';
	stake.setAttribute('data-stake', '1');
	board.appendChild(stake);
	const deal = document.createElement('button');
	deal.id = 'big-two-deal';
	deal.type = 'button';
	board.appendChild(deal);
	root.appendChild(board);

	const sort = document.createElement('button');
	sort.id = 'big-two-sort';
	sort.type = 'button';
	root.appendChild(sort);

	const hand = document.createElement('section');
	hand.id = 'big-two-hand';
	for (let index = 0; index < 13; index += 1) {
		const card = document.createElement('button');
		card.type = 'button';
		card.className = 'big-two-card';
		card.hidden = true;
		hand.appendChild(card);
	}
	root.appendChild(hand);
	document.body.appendChild(root);
	return root;
}

test('combo sorting reuses the render pass analysis instead of enumerating twice', () => {
	localStorage.clear();
	const root = buildMinimalBigTwoDOM();
	try {
		createBigTwoClient({
			root,
			schedule: () => 1,
			cancel: () => {},
			random: makeRng(9),
			sound: { play: () => {}, unlock: () => {} },
		});
		(document.getElementById('big-two-deal') as HTMLButtonElement).click();

		analyzeCalls = 0;
		(document.getElementById('big-two-sort') as HTMLButtonElement).click();

		expect(analyzeCalls).toBe(1);
	} finally {
		root.remove();
	}
});
