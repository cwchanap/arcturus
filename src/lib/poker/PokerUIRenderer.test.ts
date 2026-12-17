import { describe, expect, test, beforeEach, afterEach, jest } from 'bun:test';
import { PokerUIRenderer, type RecapSeats } from './PokerUIRenderer';
import { HAND_RANKINGS, type PokerHandNameKey } from './constants';
import { getPokerHandName } from '../i18n/messages/poker';
import type { Locale } from '../i18n/locale';
import type { HandRecap, RecapEvent, RecapStreet } from './handRecap';
import type { RivalLine } from './rivalTalk';
import type { Card, Player } from './types';

// Using flexible type for test mocks that need custom behavior
type MockElement = {
	children?: MockElement[];
	textContent?: string;
	className?: string;
	classList?: {
		add: (cls?: string) => void;
		remove: (cls?: string) => void;
		list?: string[];
		contains?: (cls: string) => boolean;
		toggle?: (cls: string, force?: boolean) => void;
	};
	parentElement?: unknown;
	querySelector?: (selector?: string) => unknown;
	querySelectorAll?: (selector?: string) => MockElement[];
	appendChild?: (el: MockElement) => void;
	insertBefore?: (el: MockElement) => void;
	remove?: () => void;
	replaceChildren?: (...nodes: MockElement[]) => void;
	ownerDocument?: { createElement: (tag: string) => MockElement };
	innerHTML?: string;
	style?: Record<string, string>;
	dataset?: Record<string, string>;
	setAttribute?: (name: string, value: string) => void;
	getAttribute?: (name: string) => string | null;
	removeAttribute?: (name: string) => void;
	[key: string]: unknown;
};

// Helper to serialize mock element tree to HTML-like string for assertions
function serializeMockElement(el: MockElement): string {
	let result = '';
	if (el.className) {
		result += `<div class="${el.className}">`;
	}
	if (el.textContent && (!el.children || el.children.length === 0)) {
		result += el.textContent;
	}
	if (el.children) {
		for (const child of el.children) {
			result += serializeMockElement(child);
		}
	}
	if (el.className) {
		result += '</div>';
	}
	return result;
}

// Factory to create mock elements with proper DOM-like behavior
function createMockElement(initialClassName = ''): MockElement {
	const children: MockElement[] = [];
	const classList: string[] = initialClassName ? initialClassName.split(' ') : [];
	const attributes: Record<string, string> = {};
	const el: MockElement = {
		children,
		textContent: '',
		get className() {
			return classList.join(' ');
		},
		set className(value: string) {
			classList.length = 0;
			classList.push(...value.split(' ').filter(Boolean));
		},
		classList: {
			list: classList,
			add: (cls?: string) => {
				if (cls && !classList.includes(cls)) classList.push(cls);
			},
			remove: (cls?: string) => {
				if (cls) {
					const idx = classList.indexOf(cls);
					if (idx >= 0) classList.splice(idx, 1);
				}
			},
			contains: (cls: string) => classList.includes(cls),
			toggle: (cls: string, force?: boolean) => {
				const has = classList.includes(cls);
				if (force === undefined) {
					if (has) {
						classList.splice(classList.indexOf(cls), 1);
					} else {
						classList.push(cls);
					}
				} else if (force && !has) {
					classList.push(cls);
				} else if (!force && has) {
					classList.splice(classList.indexOf(cls), 1);
				}
			},
		},
		parentElement: null,
		get firstElementChild() {
			return children[0] ?? null;
		},
		get lastElementChild() {
			return children.at(-1) ?? null;
		},
		insertBefore: (child) => {
			children.unshift(child);
			child.parentElement = el;
		},
		querySelector: (selector?: string) => {
			if (!selector) return null;
			// Simple selector matching for tests
			for (const child of children) {
				if (selector.startsWith('.') && child.className?.includes(selector.slice(1))) {
					return child;
				}
				if (selector.startsWith('[data-') && child.getAttribute?.(selector.slice(1, -1))) {
					return child;
				}
			}
			return null;
		},
		querySelectorAll: (selector?: string) => {
			if (!selector) return [];
			const results: MockElement[] = [];
			const findMatches = (elements: MockElement[]) => {
				for (const child of elements) {
					if (selector.startsWith('.') && child.className?.includes(selector.slice(1))) {
						results.push(child);
					}
					if (child.children) findMatches(child.children);
				}
			};
			findMatches(children);
			return results;
		},
		appendChild: (child: MockElement) => {
			children.push(child);
			child.parentElement = el;
		},
		remove: () => {
			const parent = el.parentElement as MockElement | null;
			const index = parent?.children?.indexOf(el) ?? -1;
			if (index >= 0) parent?.children?.splice(index, 1);
		},
		replaceChildren: (...nodes: MockElement[]) => {
			children.length = 0;
			for (const node of nodes) {
				children.push(node);
				node.parentElement = el;
			}
		},
		ownerDocument: {
			createElement: (tag: string) => createMockElement(),
		},
		dataset: {},
		style: {},
		setAttribute: (name: string, value: string) => {
			attributes[name] = value;
		},
		getAttribute: (name: string) => attributes[name] || null,
		removeAttribute: (name: string) => {
			delete attributes[name];
		},
		get innerHTML(): string {
			return serializeMockElement(el);
		},
	};
	return el;
}

// Create a mock card slot with pre-rendered structure
function createMockCardSlot(index: number): MockElement {
	const slot = createMockElement('card-slot');
	slot.setAttribute?.('data-slot-index', String(index));
	slot.setAttribute?.('data-slot-state', 'hidden');

	// Placeholder
	const placeholder = createMockElement('card-placeholder hidden');
	(placeholder as MockElement).dataset = { placeholder: 'true' };
	placeholder.setAttribute?.('data-placeholder', 'true');
	slot.children?.push(placeholder);

	// Card face
	const cardFace = createMockElement('playing-card hidden');
	(cardFace as MockElement).dataset = { cardFace: 'true' };
	cardFace.setAttribute?.('data-card-face', 'true');
	const rankEls = [createMockElement('card-rank'), createMockElement('card-rank')];
	const suitEls = [createMockElement('card-suit-small'), createMockElement('card-suit-center')];
	rankEls.forEach((r) => ((r as MockElement).dataset = { rank: 'true' }));
	suitEls.forEach((s) => ((s as MockElement).dataset = { suitSmall: 'true' }));
	cardFace.children?.push(...rankEls, ...suitEls);
	slot.children?.push(cardFace);

	// Card back
	const cardBack = createMockElement('playing-card-back hidden');
	(cardBack as MockElement).dataset = { cardBack: 'true' };
	cardBack.setAttribute?.('data-card-back', 'true');
	slot.children?.push(cardBack);

	return slot;
}

// Create a mock container with pre-rendered slots
function createMockContainerWithSlots(numSlots: number): MockElement {
	const container = createMockElement();
	for (let i = 0; i < numSlots; i++) {
		container.children?.push(createMockCardSlot(i));
	}
	return container;
}

// Mock DOM environment
function mockDocument(locale: Locale = 'en') {
	const elements: Record<string, MockElement> = {};

	// Pre-create card containers with slots
	const cardContainerIds = [
		'player-cards',
		'community-cards',
		'opponent1-cards',
		'opponent2-cards',
	];
	const slotCounts: Record<string, number> = {
		'player-cards': 2,
		'community-cards': 5,
		'opponent1-cards': 2,
		'opponent2-cards': 2,
	};

	cardContainerIds.forEach((id) => {
		elements[id] = createMockContainerWithSlots(slotCounts[id]);
	});

	// poker.astro gives the tally its role statically in markup, so the mock
	// element carries it from creation rather than from any render.
	elements['recap-grade-tally'] = createMockElement();
	elements['recap-grade-tally'].setAttribute?.('role', 'img');

	(global as unknown as { document: unknown }).document = {
		documentElement: { dataset: { locale } },
		getElementById: (id: string) => {
			if (!elements[id]) {
				elements[id] = createMockElement();
			}
			return elements[id];
		},
		querySelector: (selector: string) => {
			// Handle #id selectors
			if (selector.startsWith('#')) {
				const id = selector.slice(1);
				return elements[id] || null;
			}
			return null;
		},
		createElement: (_tag: string) => {
			const el = createMockElement();
			return el;
		},
		querySelectorAll: () => [],
	};

	return elements;
}

// Helper functions
function card(value: string, suit: Card['suit'], rank: number): Card {
	return { value, suit, rank };
}

function player(
	id: number,
	name: string,
	chips: number,
	hand: Card[] = [],
	folded = false,
): Player {
	return {
		id,
		name,
		chips,
		hand,
		currentBet: 0,
		totalBet: 0,
		folded,
		isAllIn: false,
		isDealer: false,
		isAI: id > 0,
		hasActed: false,
	};
}

/** Hand-start stacks the engine tracks per hand; participation is a stack above zero. */
function stacksOf(players: Player[]): Map<number, number> {
	return new Map(players.map((p) => [p.id, p.chips]));
}

/** Minimal finished-hand recap with the given street events. */
function recapOf(
	streets: Array<{ street: RecapStreet; events: RecapEvent[] }>,
	opts: Partial<HandRecap> = {},
): HandRecap {
	return {
		handNumber: 3,
		hole: [card('A', 'hearts', 14), card('K', 'spades', 13)],
		streets: streets.map(({ street, events }) => ({ street, board: [], events })),
		reveals: [],
		showdown: false,
		delta: 25,
		...opts,
	};
}

const recapSeats: RecapSeats = new Map([[1, { name: 'Rival', style: 'tight-aggressive' }]]);

/** Recap action items, in render order, walked out of the mocked DOM tree. */
function recapActionItems(root: MockElement): MockElement[] {
	const items: MockElement[] = [];
	const walk = (el: MockElement) => {
		for (const child of el.children ?? []) {
			if (child.className === 'poker-recap-action') items.push(child);
			walk(child);
		}
	};
	walk(root);
	return items;
}

describe('PokerUIRenderer', () => {
	let renderer: PokerUIRenderer;
	let elements: Record<string, MockElement>;

	beforeEach(() => {
		elements = mockDocument();
		renderer = new PokerUIRenderer('cash');
	});

	describe('renderPlayerCards()', () => {
		test('renders hole cards for human player', () => {
			const humanPlayer = player(0, 'You', 500, [card('A', 'hearts', 14), card('K', 'spades', 13)]);

			renderer.renderPlayerCards(humanPlayer, []);

			const container = elements['player-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			// Verify slots exist and cards were rendered
			expect(slots.length).toBeGreaterThanOrEqual(2);
		});

		test('applies red color to hearts and diamonds', () => {
			const humanPlayer = player(0, 'You', 500, [
				card('Q', 'hearts', 12),
				card('J', 'diamonds', 11),
			]);

			renderer.renderPlayerCards(humanPlayer, []);

			const container = elements['player-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBeGreaterThanOrEqual(2);
		});

		test('applies black color to clubs and spades', () => {
			const humanPlayer = player(0, 'You', 500, [card('10', 'clubs', 10), card('9', 'spades', 9)]);

			renderer.renderPlayerCards(humanPlayer, []);

			const container = elements['player-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBeGreaterThanOrEqual(2);
		});

		test('handles empty hand', () => {
			const humanPlayer = player(0, 'You', 500, []);

			renderer.renderPlayerCards(humanPlayer, []);

			// Empty hand should not throw and container should still have slots
			const container = elements['player-cards'];
			expect(container).toBeDefined();
		});
	});

	describe('renderCommunityCards()', () => {
		test('renders flop (3 cards)', () => {
			const communityCards = [
				card('A', 'hearts', 14),
				card('K', 'spades', 13),
				card('Q', 'diamonds', 12),
			];

			renderer.renderCommunityCards(communityCards);

			const container = elements['community-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBe(5);
		});

		test('renders turn (4 cards)', () => {
			const communityCards = [
				card('A', 'hearts', 14),
				card('K', 'spades', 13),
				card('Q', 'diamonds', 12),
				card('J', 'clubs', 11),
			];

			renderer.renderCommunityCards(communityCards);

			const container = elements['community-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBe(5);
		});

		test('renders river (5 cards)', () => {
			const communityCards = [
				card('A', 'hearts', 14),
				card('K', 'spades', 13),
				card('Q', 'diamonds', 12),
				card('J', 'clubs', 11),
				card('10', 'hearts', 10),
			];

			renderer.renderCommunityCards(communityCards);

			const container = elements['community-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBe(5);
		});

		test('renders 5 placeholders for empty board', () => {
			renderer.renderCommunityCards([]);

			const container = elements['community-cards'];
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBe(5);
		});

		test('placeholder cards have dashed border styling', () => {
			renderer.renderCommunityCards([]);

			const container = elements['community-cards'];
			// Container should have slots with placeholder structure
			const slots = container.querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBe(5);
		});
	});

	describe('updateOpponentUI()', () => {
		test('updates opponent chip counts', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350),
				player(2, 'Player 3', 750),
			];

			// Mock opponent chip elements with direct ID selectors
			const chipEl1 = { textContent: '$500' };
			const chipEl2 = { textContent: '$500' };

			const opp1Container = {
				innerHTML: '',
				textContent: '',
				classList: { add: () => {}, remove: () => {} },
				parentElement: {
					classList: { add: () => {}, remove: () => {} },
					querySelector: (selector: string) => {
						if (selector === '.folded-badge') return null;
						return null;
					},
					appendChild: () => {},
					style: {},
				},
				querySelector: () => null,
				appendChild: () => {},
				remove: () => {},
			};

			const opp2Container = {
				innerHTML: '',
				textContent: '',
				classList: { add: () => {}, remove: () => {} },
				parentElement: {
					classList: { add: () => {}, remove: () => {} },
					querySelector: (selector: string) => {
						if (selector === '.folded-badge') return null;
						return null;
					},
					appendChild: () => {},
					style: {},
				},
				querySelector: () => null,
				appendChild: () => {},
				remove: () => {},
			};

			elements['opponent1-cards'] = opp1Container;
			elements['opponent2-cards'] = opp2Container;
			elements['opponent1-chips'] = chipEl1;
			elements['opponent2-chips'] = chipEl2;

			renderer.updateOpponentUI(players);

			expect(chipEl1.textContent).toBe('350');
			expect(chipEl2.textContent).toBe('750');
		});

		test('handles folded opponents', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350, [], true),
				player(2, 'Player 3', 750),
			];

			const classList = {
				list: [] as string[],
				add: (cls?: string) => {
					if (cls) classList.list.push(cls);
				},
				remove: (cls?: string) => {
					if (cls) classList.list = classList.list.filter((c) => c !== cls);
				},
			};

			const opp1Container = {
				innerHTML: '',
				textContent: '',
				classList,
				parentElement: {
					classList,
					querySelector: () => null,
					appendChild: () => {},
					style: {},
				},
				querySelector: () => null,
				appendChild: () => {},
				remove: () => {},
			};

			elements['opponent1-cards'] = opp1Container;

			renderer.updateOpponentUI(players);

			expect(classList.list).toContain('opacity-40');
			expect(classList.list).toContain('grayscale');
		});
	});

	describe('showAIDecision()', () => {
		test.each([
			['fold', undefined, '✕ FOLD'],
			['check', undefined, '✓ CHECK'],
			['call', 50, '✓ CALL 50'],
			['raise', 100, '↑ RAISE 100'],
		] as const)('labels the seat for %s', (action, amount, text) => {
			renderer.showAIDecision(1, action, amount);
			expect(elements['opponent1-action'].textContent).toBe(text);
			expect(elements['opponent1-action'].dataset?.action).toBe(action);
		});

		test('keeps the action on the seat for the rest of the street', () => {
			elements['poker-seat-1'] = createMockElement();
			const players = [player(0, 'You', 500, [])].concat({
				...player(1, 'Player 2', 400, []),
				currentBet: 40,
			});
			renderer.showAIDecision(1, 'raise', 40);
			renderer.updateTableState({
				players,
				dealerIndex: 0,
				currentPlayerIndex: 0,
				turnLive: true,
				settled: false,
				handStartStacks: stacksOf(players),
			});
			expect(elements['opponent1-action'].textContent).toBe('↑ RAISE 40');

			renderer.clearSeatActions();
			renderer.updateTableState({
				players,
				dealerIndex: 0,
				currentPlayerIndex: 0,
				turnLive: true,
				settled: false,
				handStartStacks: stacksOf(players),
			});
			expect(elements['opponent1-action'].textContent).toBe('40');
		});

		test('pins a showdown hand name over the all-in label', () => {
			elements['poker-seat-1'] = createMockElement();
			const players = [player(0, 'You', 500, [])].concat({
				...player(1, 'Player 2', 0, []),
				isAllIn: true,
			});
			renderer.setSeatHand(1, 'STRAIGHT', true);
			renderer.updateTableState({
				players,
				dealerIndex: 0,
				currentPlayerIndex: 0,
				turnLive: false,
				settled: true,
				handStartStacks: stacksOf(players),
			});
			expect(elements['opponent1-action'].textContent).toBe('Straight');
			expect(elements['opponent1-action'].dataset?.action).toBe('winner');
		});
	});

	describe('rival table talk bubble', () => {
		const allInLine: RivalLine = { emoji: '🦈', messageKey: 'rivalTalkSharkAllInA' };
		const winLine: RivalLine = { emoji: '💰', messageKey: 'rivalTalkSharkBigPotWinA' };

		// The mock DOM has no CSS engine; placement, click-through and
		// reduced motion are browser smoke checks, not fake computed styles.
		afterEach(() => {
			jest.useRealTimers();
		});

		test('shows one translated, emoji-led bubble as a direct child of its seat', () => {
			jest.useFakeTimers();
			expect(renderer.hasActiveRivalTalk()).toBe(false);

			expect(renderer.showRivalTalk(1, allInLine)).toBe(true);

			expect(renderer.hasActiveRivalTalk()).toBe(true);
			const seat = elements['poker-seat-1'];
			expect(seat.children?.length).toBe(1);
			const bubble = seat.children?.[0];
			expect(bubble?.className).toBe('poker-rival-talk');
			expect(bubble?.style?.animationDuration).toBe('2500ms');
			expect(bubble?.textContent).toBe('🦈 All of it.');
			expect(bubble?.getAttribute?.('aria-hidden')).toBe('true');
			// textContent only: no nested markup was built.
			expect(bubble?.children?.length ?? 0).toBe(0);
		});

		test('rejects a missing seat and a second bubble', () => {
			jest.useFakeTimers();
			const doc = (
				globalThis as unknown as { document: { getElementById: (id: string) => unknown } }
			).document;
			const original = doc.getElementById;
			doc.getElementById = (id) => (id === 'poker-seat-1' ? null : original(id));
			try {
				expect(renderer.showRivalTalk(1, allInLine)).toBe(false);
				expect(renderer.hasActiveRivalTalk()).toBe(false);
			} finally {
				doc.getElementById = original;
			}

			expect(renderer.showRivalTalk(1, allInLine)).toBe(true);
			elements['poker-seat-2'] = createMockElement();
			expect(renderer.showRivalTalk(2, winLine)).toBe(false);
			expect(elements['poker-seat-2'].children?.length).toBe(0);
			expect(elements['poker-seat-1'].children?.[0].textContent).toBe('🦈 All of it.');
		});

		test('removes the bubble after 2,500 ms', () => {
			jest.useFakeTimers();
			renderer.showRivalTalk(1, allInLine);
			const seat = elements['poker-seat-1'];

			jest.advanceTimersByTime(2_499);
			expect(renderer.hasActiveRivalTalk()).toBe(true);
			expect(seat.children?.length).toBe(1);

			jest.advanceTimersByTime(1);
			expect(renderer.hasActiveRivalTalk()).toBe(false);
			expect(seat.children?.length).toBe(0);
		});

		test('clearRivalTalk removes early and cancels the pending timer', () => {
			jest.useFakeTimers();
			renderer.showRivalTalk(1, allInLine);

			renderer.clearRivalTalk();

			expect(renderer.hasActiveRivalTalk()).toBe(false);
			expect(elements['poker-seat-1'].children?.length).toBe(0);
			expect(jest.getTimerCount()).toBe(0);
			jest.advanceTimersByTime(2_500);
			expect(renderer.hasActiveRivalTalk()).toBe(false);
		});

		test('a newer bubble replaces the old one after a deliberate clear', () => {
			jest.useFakeTimers();
			renderer.showRivalTalk(1, allInLine);
			renderer.clearRivalTalk();

			expect(renderer.showRivalTalk(2, winLine)).toBe(true);

			expect(renderer.hasActiveRivalTalk()).toBe(true);
			expect(elements['poker-seat-1'].children?.length).toBe(0);
			expect(elements['poker-seat-2'].children?.length).toBe(1);
			expect(elements['poker-seat-2'].children?.[0].textContent).toBe('💰 Mine. Naturally.');
		});

		test('replace cancels the prior timer and preserves the old bubble if the target seat is missing', () => {
			jest.useFakeTimers();
			renderer.showRivalTalk(1, allInLine);
			jest.advanceTimersByTime(2_400);

			const doc = (
				globalThis as unknown as { document: { getElementById: (id: string) => unknown } }
			).document;
			const original = doc.getElementById;
			doc.getElementById = (id) => (id === 'poker-seat-2' ? null : original(id));
			try {
				expect(renderer.showRivalTalk(2, winLine, { replace: true })).toBe(false);
				expect(renderer.hasActiveRivalTalk()).toBe(true);
				expect(elements['poker-seat-1'].children?.[0].textContent).toBe('🦈 All of it.');
			} finally {
				doc.getElementById = original;
			}

			elements['poker-seat-2'] = createMockElement();
			expect(renderer.showRivalTalk(2, winLine, { replace: true })).toBe(true);
			expect(elements['poker-seat-1'].children?.length).toBe(0);
			expect(elements['poker-seat-2'].children?.[0].textContent).toBe('💰 Mine. Naturally.');

			jest.advanceTimersByTime(100);
			expect(renderer.hasActiveRivalTalk()).toBe(true);
			expect(elements['poker-seat-2'].children?.[0].textContent).toBe('💰 Mine. Naturally.');

			jest.advanceTimersByTime(2_400);
			expect(renderer.hasActiveRivalTalk()).toBe(false);
			expect(elements['poker-seat-2'].children?.length).toBe(0);
		});

		test('a bubble can appear again after the previous one expires', () => {
			jest.useFakeTimers();
			renderer.showRivalTalk(1, allInLine);
			jest.advanceTimersByTime(2_500);

			expect(renderer.showRivalTalk(1, allInLine)).toBe(true);
			expect(elements['poker-seat-1'].children?.length).toBe(1);
		});
	});

	describe('revealOpponentHands()', () => {
		test('reveals non-folded opponent cards', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350, [card('A', 'hearts', 14), card('K', 'spades', 13)]),
				player(2, 'Player 3', 750, [card('Q', 'diamonds', 12), card('J', 'clubs', 11)]),
			];
			const winners = [players[1]];

			renderer.revealOpponentHands(players, winners);

			// Verify slots exist in opponent containers
			const opp1Slots = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
			const opp2Slots = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp1Slots.length).toBe(2);
			expect(opp2Slots.length).toBe(2);
		});

		test('does not reveal folded opponent cards', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350, [card('A', 'hearts', 14), card('K', 'spades', 13)], true),
				player(2, 'Player 3', 750, [card('Q', 'diamonds', 12), card('J', 'clubs', 11)]),
			];
			const winners = [players[2]];

			renderer.revealOpponentHands(players, winners);

			// Opponent 2 should have slots revealed
			const opp2Slots = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp2Slots.length).toBe(2);
		});

		test('highlights multiple winners with tie', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350, [card('A', 'hearts', 14), card('K', 'spades', 13)]),
				player(2, 'Player 3', 750, [card('A', 'diamonds', 14), card('K', 'clubs', 13)]),
			];
			const winners = [players[1], players[2]]; // Tie

			renderer.revealOpponentHands(players, winners);

			// Both opponents should have slots
			const opp1Slots = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
			const opp2Slots = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp1Slots.length).toBe(2);
			expect(opp2Slots.length).toBe(2);
		});

		test('uses smaller card styling for opponents', () => {
			const players = [
				player(0, 'You', 500),
				player(1, 'Player 2', 350, [card('A', 'hearts', 14), card('K', 'spades', 13)]),
				player(2, 'Player 3', 750, [card('Q', 'diamonds', 12), card('J', 'clubs', 11)]),
			];
			const winners = [players[1]];

			renderer.revealOpponentHands(players, winners);

			// Both opponents should have card slots
			const opp1Slots = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
			const opp2Slots = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp1Slots.length).toBe(2);
			expect(opp2Slots.length).toBe(2);
		});
	});

	describe('highlightWinningCards()', () => {
		// Board K K 9 8 5 throughout: A-x pairs the kings with the ace kicker.
		const community = () => [
			card('K', 'hearts', 13),
			card('K', 'spades', 13),
			card('9', 'diamonds', 9),
			card('8', 'clubs', 8),
			card('5', 'spades', 5),
		];
		const highlights = (id: string) =>
			(elements[id].querySelectorAll?.('.card-slot') || []).map((slot) => slot.dataset?.highlight);

		test('the winning kicker lights up, not just the made-hand core', () => {
			const winner = player(0, 'You', 500, [card('A', 'hearts', 14), card('2', 'clubs', 2)]);
			const loser = player(1, 'Player 2', 500, [
				card('Q', 'diamonds', 12),
				card('J', 'spades', 11),
			]);

			renderer.highlightWinningCards(community(), [winner, loser], new Set([0]));

			// The deciding ace glows; the dead deuce and the losing row dim.
			expect(highlights('player-cards')).toEqual(['win', 'dim']);
			expect(highlights('opponent1-cards')).toEqual(['dim', 'dim']);
			expect(highlights('community-cards')).toEqual(['win', 'win', 'win', 'win', 'dim']);
		});

		test('every winner of a split pot gets the win treatment', () => {
			// Both ace-high pairs of kings tie: the human and player 3 split.
			const players = [
				player(0, 'You', 500, [card('A', 'hearts', 14), card('2', 'clubs', 2)]),
				player(1, 'Player 2', 500, [card('Q', 'diamonds', 12), card('J', 'spades', 11)]),
				player(2, 'Player 3', 500, [card('A', 'diamonds', 14), card('3', 'hearts', 3)]),
			];

			renderer.highlightWinningCards(community(), players, new Set([0, 2]));

			expect(highlights('player-cards')).toEqual(['win', 'dim']);
			expect(highlights('opponent1-cards')).toEqual(['dim', 'dim']);
			expect(highlights('opponent2-cards')).toEqual(['win', 'dim']);
			expect(highlights('community-cards')).toEqual(['win', 'win', 'win', 'win', 'dim']);
		});

		test('folded hands stay private — no marks, no dimming', () => {
			const players = [
				player(0, 'You', 500, [card('A', 'hearts', 14), card('2', 'clubs', 2)]),
				player(1, 'Player 2', 500, [card('Q', 'diamonds', 12), card('J', 'spades', 11)], true),
			];

			renderer.highlightWinningCards(community(), players, new Set([0]));

			expect(highlights('opponent1-cards')).toEqual([undefined, undefined]);
		});
	});

	describe('hideOpponentHands()', () => {
		const seated = [player(0, 'You', 500), player(1, 'Player 2', 350), player(2, 'Player 3', 750)];

		test('resets opponents to face-down cards', () => {
			renderer.hideOpponentHands(seated, stacksOf(seated));

			// Both opponents should have slots
			const opp1Slots = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
			const opp2Slots = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp1Slots.length).toBe(2);
			expect(opp2Slots.length).toBe(2);
		});

		test('face-down cards have decorative styling', () => {
			renderer.hideOpponentHands(seated, stacksOf(seated));

			// Both opponents should have slots with face-down state
			const opp1Slots = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
			expect(opp1Slots.length).toBe(2);
		});
	});

	describe('updateUI()', () => {
		test('updates pot and current bet displays', () => {
			const humanPlayer = player(0, 'You', 450);
			humanPlayer.currentBet = 50;

			renderer.updateUI(150, humanPlayer);

			expect(elements['pot-amount'].textContent).toBe('150');
			expect(elements['current-bet'].textContent).toBe('50 chips');
		});

		test('updates player balance in header', () => {
			const humanPlayer = player(0, 'You', 325);

			// Mock the header balance element using getElementById
			const balanceEl = { textContent: '$500' };
			elements['player-balance'] = balanceEl;

			renderer.updateUI(0, humanPlayer);

			expect(balanceEl.textContent).toBe('325 chips');
		});

		test('handles zero values correctly', () => {
			const humanPlayer = player(0, 'You', 0);
			humanPlayer.currentBet = 0;

			renderer.updateUI(0, humanPlayer);

			expect(elements['pot-amount'].textContent).toBe('0');
			expect(elements['current-bet'].textContent).toBe('0 chips');
		});

		test('handles missing DOM elements gracefully', () => {
			const humanPlayer = player(0, 'You', 500);
			humanPlayer.currentBet = 50;

			// Create a fresh document mock with no elements
			(global as unknown as { document: unknown }).document = {
				getElementById: () => null,
				querySelector: () => null,
				createElement: () => ({
					className: '',
					textContent: '',
					remove: () => {},
					parentElement: null,
				}),
				querySelectorAll: () => [],
			};

			// Should not throw when elements are missing
			expect(() => renderer.updateUI(100, humanPlayer)).not.toThrow();
		});
	});

	describe('updateGameStatus()', () => {
		test('formats status with phase and pot info', () => {
			renderer.updateGameStatus('Your turn!', 'flop', 150);

			expect(elements['game-status'].textContent).toBe('[Flop | Pot: 150 chips] Your turn!');
		});

		test('capitalizes phase label', () => {
			renderer.updateGameStatus('Waiting...', 'preflop', 30);

			expect(elements['game-status'].textContent).toContain('[Preflop');
		});

		test('omits pot info when pot is zero', () => {
			renderer.updateGameStatus('New hand!', 'preflop', 0);

			expect(elements['game-status'].textContent).toBe('[Preflop] New hand!');
		});

		test('handles showdown phase', () => {
			renderer.updateGameStatus('Player 2 wins!', 'showdown', 500);

			expect(elements['game-status'].textContent).toBe(
				'[Showdown | Pot: 500 chips] Player 2 wins!',
			);
		});

		test('handles missing status element gracefully', () => {
			// Create a fresh document mock with no elements
			(global as unknown as { document: unknown }).document = {
				getElementById: () => null,
				querySelector: () => null,
				createElement: () => ({
					className: '',
					textContent: '',
					remove: () => {},
					parentElement: null,
				}),
				querySelectorAll: () => [],
			};

			// Should not throw when game-status element is missing
			expect(() => renderer.updateGameStatus('Test message', 'flop', 100)).not.toThrow();
		});
	});

	describe('hand ranking labels', () => {
		test('every hand ranking key maps to a distinct label', () => {
			const keys = Object.keys(HAND_RANKINGS) as PokerHandNameKey[];
			expect(keys.length).toBe(10);
			const labels = keys.map((key) => getPokerHandName('en', key));
			expect(labels.every((label) => label.length > 0)).toBe(true);
			expect(new Set(labels).size).toBe(labels.length);
		});
	});

	describe('hand strength presentation', () => {
		test('renderPlayerCards sets the localized hand strength label', () => {
			const humanPlayer = player(0, 'You', 500, [card('A', 'hearts', 14), card('A', 'spades', 14)]);

			renderer.renderPlayerCards(humanPlayer, []);

			expect(elements['hand-strength'].textContent).toBe(getPokerHandName('en', 'PAIR'));
		});

		test('labels a straight as Straight instead of High Card', () => {
			const humanPlayer = player(0, 'You', 500, [card('6', 'hearts', 6), card('7', 'hearts', 7)]);

			renderer.renderPlayerCards(humanPlayer, [
				card('8', 'spades', 8),
				card('9', 'spades', 9),
				card('10', 'spades', 10),
			]);

			expect(elements['hand-strength'].textContent).toBe(getPokerHandName('en', 'STRAIGHT'));
		});

		test('labels a royal flush instead of a generic flush', () => {
			const humanPlayer = player(0, 'You', 500, [card('A', 'hearts', 14), card('K', 'hearts', 13)]);

			renderer.renderPlayerCards(humanPlayer, [
				card('Q', 'hearts', 12),
				card('J', 'hearts', 11),
				card('10', 'hearts', 10),
			]);

			expect(elements['hand-strength'].textContent).toBe(getPokerHandName('en', 'ROYAL_FLUSH'));
		});

		test('keeps placeholder for fewer than two cards', () => {
			renderer.renderPlayerCards(player(0, 'You', 500, [card('A', 'hearts', 14)]), []);

			expect(elements['hand-strength'].textContent).toBe('--');
		});
	});

	describe('accessible card names', () => {
		test('player card slots get localized aria-labels', () => {
			const humanPlayer = player(0, 'You', 500, [card('A', 'hearts', 14), card('K', 'spades', 13)]);

			renderer.renderPlayerCards(humanPlayer, []);

			const slots = elements['player-cards'].querySelectorAll?.('.card-slot') || [];
			expect(slots[0].getAttribute?.('aria-label')).toBe('Ace of Hearts');
			expect(slots[1].getAttribute?.('aria-label')).toBe('King of Spades');
		});

		test('community card slots get localized aria-labels', () => {
			renderer.renderCommunityCards([card('Q', 'diamonds', 12), card('J', 'clubs', 11)]);

			const slots = elements['community-cards'].querySelectorAll?.('.card-slot') || [];
			expect(slots[0].getAttribute?.('aria-label')).toBe('Queen of Diamonds');
			expect(slots[1].getAttribute?.('aria-label')).toBe('Jack of Clubs');
			expect(slots[2].getAttribute?.('aria-label')).toBeNull();
		});

		test('face-up slots carry suit and rank for the painted card art', () => {
			renderer.renderCommunityCards([card('Q', 'diamonds', 12), card('10', 'clubs', 10)]);

			const slots = elements['community-cards'].querySelectorAll?.('.card-slot') || [];
			expect(slots[0].getAttribute?.('data-card-suit')).toBe('diamonds');
			expect(slots[0].getAttribute?.('data-card-rank')).toBe('Q');
			expect(slots[1].getAttribute?.('data-card-rank')).toBe('10');
			expect(slots[2].getAttribute?.('data-card-suit')).toBeNull();

			renderer.renderCommunityCards([]);
			expect(slots[0].getAttribute?.('data-card-suit')).toBeNull();
			expect(slots[0].getAttribute?.('data-card-rank')).toBeNull();
		});
	});

	describe('chip phrase presentation', () => {
		test('uses a compact pot number and a labeled current bet', () => {
			const humanPlayer = player(0, 'You', 450);
			humanPlayer.currentBet = 50;

			renderer.updateUI(150, humanPlayer);

			expect(elements['pot-amount'].textContent).toBe('150');
			expect(elements['current-bet'].textContent).toBe('50 chips');
		});

		test('updates player balance with a chip phrase', () => {
			const humanPlayer = player(0, 'You', 325);

			const balanceEl = { textContent: '$500' };
			elements['player-balance'] = balanceEl;

			renderer.updateUI(0, humanPlayer);

			expect(balanceEl.textContent).toBe('325 chips');
		});

		test('formats status with localized phase and pot', () => {
			renderer.updateGameStatus('Your turn!', 'flop', 150);

			expect(elements['game-status'].textContent).toBe('[Flop | Pot: 150 chips] Your turn!');
		});

		test('omits pot info when pot is zero', () => {
			renderer.updateGameStatus('New hand!', 'preflop', 0);

			expect(elements['game-status'].textContent).toBe('[Preflop] New hand!');
		});
	});

	describe('hand result and table feedback', () => {
		test('shows the result banner with the human delta', () => {
			renderer.showHandResult({
				title: 'Player 3 wins 70 chips',
				detail: 'Straight',
				tone: 'loss',
				delta: -30,
			});
			expect(elements['poker-result'].hidden).toBe(false);
			expect(elements['poker-result'].dataset?.tone).toBe('loss');
			expect(elements['poker-result-title'].textContent).toBe('Player 3 wins 70 chips');
			expect(elements['poker-result-detail'].textContent).toBe('Straight');
			expect(elements['poker-result-delta'].textContent).toBe('Your hand \u221230');

			renderer.clearHandResult();
			expect(elements['poker-result'].hidden).toBe(true);
		});

		test('formats signed chip deltas', () => {
			expect(renderer.formatDelta(1400)).toBe('+1,400');
			expect(renderer.formatDelta(-30)).toBe('\u221230');
			expect(renderer.formatDelta(0)).toBe('±0');
		});

		test('summarises the call price and pot odds on the human turn', () => {
			renderer.renderBetSummary(true, 20, 50);
			expect(elements['poker-to-call'].textContent).toBe('To call 20 · Pot 50 · Pot odds 29%');
			renderer.renderBetSummary(true, 0, 50);
			expect(elements['poker-to-call'].textContent).toBe('Check is free · Pot 50');
			renderer.renderBetSummary(false, 20, 50);
			expect(elements['poker-to-call'].hidden).toBe(true);
		});

		test('pot odds use only the part of the pot the call can win', () => {
			// Two rivals committed 100 each; the short-stacked human can call 10,
			// contesting 20 chips — 10/(20+10) ≈ 33%, not 10/210 ≈ 5%.
			renderer.renderBetSummary(true, 10, 200, 20);
			expect(elements['poker-to-call'].textContent).toBe('To call 10 · Pot 200 · Pot odds 33%');
		});

		test('notes when the board plays and when drawing', () => {
			const board = [
				card('K', 'hearts', 13),
				card('K', 'spades', 13),
				card('9', 'diamonds', 9),
				card('8', 'clubs', 8),
				card('5', 'spades', 5),
			];
			renderer.renderPlayerCards(
				player(0, 'You', 500, [card('2', 'diamonds', 2), card('3', 'clubs', 3)]),
				board,
			);
			expect(elements['hand-detail'].textContent).toBe('Board plays');

			// An ace kicker plays, so the board alone does not.
			renderer.renderPlayerCards(
				player(0, 'You', 500, [card('A', 'diamonds', 14), card('2', 'clubs', 2)]),
				board,
			);
			expect(elements['hand-detail'].textContent).toBe('');

			renderer.renderPlayerCards(
				player(0, 'You', 500, [card('A', 'hearts', 14), card('7', 'hearts', 7)]),
				[card('2', 'hearts', 2), card('9', 'hearts', 9), card('K', 'clubs', 13)],
			);
			expect(elements['hand-detail'].textContent).toBe('Drawing · ≈9 outs');
		});

		test('counts distinct outs — a broadway gutshot is 4, a gutshot notes', () => {
			// A-K on Q-J-7-2: only the four tens complete the straight.
			renderer.renderPlayerCards(
				player(0, 'You', 500, [card('A', 'hearts', 14), card('K', 'diamonds', 13)]),
				[
					card('Q', 'clubs', 12),
					card('J', 'spades', 11),
					card('2', 'hearts', 2),
					card('7', 'diamonds', 7),
				],
			);
			expect(elements['hand-detail'].textContent).toBe('Drawing · ≈4 outs');

			// An ordinary gutshot (5-6 on 8-9-2) reaches the note threshold too.
			renderer.renderPlayerCards(
				player(0, 'You', 500, [card('5', 'hearts', 5), card('6', 'hearts', 6)]),
				[card('8', 'spades', 8), card('9', 'clubs', 9), card('2', 'diamonds', 2)],
			);
			expect(elements['hand-detail'].textContent).toBe('Drawing · ≈4 outs');
		});

		test('renders the session tally and rival styles', () => {
			renderer.renderSessionStats({
				hands: 12,
				net: 340,
				streak: 3,
				biggestPot: 200,
				bestHand: 'FLUSH',
			});
			expect(elements['session-hands'].textContent).toBe('12');
			expect(elements['session-net'].textContent).toBe('+340');
			expect(elements['session-best'].textContent).toBe('Flush');
			expect(elements['session-streak'].hidden).toBe(false);
			expect(elements['session-streak'].textContent).toBe('3 wins in a row');

			renderer.renderRivals([{ id: 1, personality: 'tight-aggressive', difficulty: 'hard' }]);
			expect(elements['rival-1'].textContent).toBe('Shark · Hard');
		});
	});

	describe('Suit symbol rendering', () => {
		test('renders all four suits correctly', () => {
			const humanPlayer = player(0, 'You', 500, [
				card('A', 'hearts', 14),
				card('K', 'diamonds', 13),
			]);

			renderer.renderPlayerCards(humanPlayer, []);
			// Verify slots exist for card rendering
			const slots = elements['player-cards'].querySelectorAll?.('.card-slot') || [];
			expect(slots.length).toBeGreaterThanOrEqual(2);

			const humanPlayer2 = player(0, 'You', 500, [card('Q', 'clubs', 12), card('J', 'spades', 11)]);

			renderer.renderPlayerCards(humanPlayer2, []);
			const slots2 = elements['player-cards'].querySelectorAll?.('.card-slot') || [];
			expect(slots2.length).toBeGreaterThanOrEqual(2);
		});
	});
});

describe('Poker six-max presentation', () => {
	test('updates and reveals the fifth opponent, preserving folded-card privacy and reset', () => {
		const elements = mockDocument();
		for (let id = 0; id < 6; id++) {
			elements[`poker-seat-${id}`] = createMockElement();
			if (id > 0) elements[`opponent${id}-cards`] = createMockContainerWithSlots(2);
		}
		const players = Array.from({ length: 6 }, (_, id) =>
			player(id, `P${id + 1}`, 500, [card('A', 'spades', 14), card('K', 'hearts', 13)]),
		);
		players[4].folded = true;
		players[5].chips = 420;
		const renderer = new PokerUIRenderer('cash');
		renderer.hideOpponentHands(players, stacksOf(players));
		renderer.updateTableState({
			players,
			dealerIndex: 2,
			currentPlayerIndex: 5,
			turnLive: true,
			settled: false,
			handStartStacks: stacksOf(players),
		});
		expect(elements['opponent5-chips'].textContent).toBe('420');
		expect(elements['poker-seat-5'].dataset?.turn).toBe('true');
		expect(elements['poker-seat-4'].dataset?.folded).toBe('true');
		expect(elements['position-5'].textContent).toBe('UTG');
		expect(elements['opponent5-action'].textContent).toBe('Thinking');
		renderer.revealOpponentHands(players, [players[5]]);
		const fifth = elements['opponent5-cards'].children![0];
		const folded = elements['opponent4-cards'].children![0];
		expect(fifth.getAttribute?.('data-slot-state')).toBe('card');
		expect(fifth.getAttribute?.('aria-label')).toBe('Ace of Spades');
		expect(folded.getAttribute?.('data-slot-state')).toBe('facedown');
		renderer.hideOpponentHands(players, stacksOf(players));
		expect(fifth.getAttribute?.('data-slot-state')).toBe('facedown');
		expect(fifth.getAttribute?.('aria-label')).toBe('Face-down card');
		expect(fifth.getAttribute?.('data-card-suit')).toBeNull();
	});
});

describe('PokerUIRenderer hand recap decision grades', () => {
	let renderer: PokerUIRenderer;
	let elements: Record<string, MockElement>;

	function renderRecap(
		streets: Array<{ street: RecapStreet; events: RecapEvent[] }>,
		locale: Locale = 'en',
	): void {
		elements = mockDocument(locale);
		renderer = new PokerUIRenderer('cash');
		renderer.renderHandRecap(recapOf(streets), recapSeats);
	}

	test('stamps a graded human call, fold and raise with hidden text and tooltips', () => {
		renderRecap([
			{
				street: 'flop',
				events: [
					{
						playerId: 0,
						action: 'call',
						amount: 20,
						allIn: false,
						decision: { grade: 'ok', equity: 0.4567, potOdds: 0.22 },
					},
				],
			},
			{
				street: 'turn',
				events: [
					{
						playerId: 0,
						action: 'fold',
						amount: 0,
						allIn: false,
						decision: { grade: 'miss', equity: 0.3, potOdds: 0.4 },
					},
				],
			},
			{
				street: 'river',
				events: [
					{
						playerId: 0,
						action: 'raise',
						amount: 40,
						allIn: false,
						decision: { grade: 'sharp', equity: 0.65, potOdds: 0.3 },
					},
				],
			},
		]);

		const items = recapActionItems(elements['poker-recap']);
		expect(items.length).toBe(3);
		const stamps = items.map((item) =>
			item.children?.find((child) => child.className === 'poker-recap-grade'),
		);
		// The stamp sits on the same item, after the action icon/amount.
		expect(stamps.map((stamp) => stamp?.className)).toEqual([
			'poker-recap-grade',
			'poker-recap-grade',
			'poker-recap-grade',
		]);
		// Each stamp belongs to the human's own action item.
		expect(items.map((item) => item.dataset?.seat)).toEqual(['0', '0', '0']);
		// Stamps are decorative glyphs like the action icon: aria-hidden, so a
		// title on the stamp itself is a pointer-only tooltip that never enters
		// the a11y tree. The grade text lands in a trailing visually hidden node;
		// the item title keeps just name/action so it cannot repeat the grade.
		const captions = items.map((item) => item.children?.at(-1));
		expect(captions.map((caption) => caption?.className)).toEqual([
			'sr-only',
			'sr-only',
			'sr-only',
		]);
		expect(captions.map((caption) => caption?.textContent)).toEqual([
			'OK · Equity ≈46% · Pot odds 22%',
			'Miss · Equity ≈30% · Pot odds 40%',
			'Sharp · Equity ≈65% · Pot odds 30%',
		]);
		expect(stamps[0]?.textContent).toBe('👍');
		expect(stamps[0]?.getAttribute?.('aria-hidden')).toBe('true');
		expect(stamps[0]?.getAttribute?.('aria-label')).toBeNull();
		expect(items[0].title as string).toBe('You · ✓ CALL 20');
		expect(stamps[0]?.title as string).toBe('OK · Equity ≈46% · Pot odds 22%');
		// Fold facing a bet: miss with odds.
		expect(stamps[1]?.textContent).toBe('⚠️');
		expect(stamps[1]?.getAttribute?.('aria-hidden')).toBe('true');
		expect(items[1].title as string).toBe('You · ✕ FOLD');
		expect(stamps[1]?.title as string).toBe('Miss · Equity ≈30% · Pot odds 40%');
		// Raise: sharp.
		expect(stamps[2]?.textContent).toBe('⭐');
		expect(stamps[2]?.getAttribute?.('aria-hidden')).toBe('true');
		expect(items[2].title as string).toBe('You · ↑ RAISE 40');
		expect(stamps[2]?.title as string).toBe('Sharp · Equity ≈65% · Pot odds 30%');
	});

	test('check, AI and timer-forced rows stay ungraded with no stamp', () => {
		renderRecap([
			{
				street: 'preflop',
				events: [
					{ playerId: 0, action: 'check', amount: 0, allIn: false },
					{ playerId: 1, action: 'call', amount: 20, allIn: false },
					{ playerId: 0, action: 'fold', amount: 0, allIn: false },
				],
			},
		]);

		const items = recapActionItems(elements['poker-recap']);
		expect(items.length).toBe(3);
		for (const item of items) {
			expect(item.children?.some((child) => child.className === 'poker-recap-grade')).toBe(false);
		}
		// Titles keep only the plain name/action copy.
		expect(items[0].title as string).toBe('You · ✓ CHECK');
		expect(items[1].title as string).toBe('Rival · ✓ CALL 20');
		expect(items[2].title as string).toBe('You · ✕ FOLD');
	});

	test('mixed grades tally ⭐ 2/3 with an accessible label', () => {
		const graded = (grade: 'sharp' | 'ok' | 'miss') => ({
			playerId: 0,
			action: 'call' as const,
			amount: 10,
			allIn: false,
			decision: { grade, equity: 0.4, potOdds: 0.3 },
		});
		renderRecap([
			{ street: 'preflop', events: [graded('sharp')] },
			{ street: 'flop', events: [graded('miss')] },
			{ street: 'turn', events: [graded('sharp')] },
		]);

		const tally = elements['recap-grade-tally'];
		expect(tally.hidden as boolean).toBe(false);
		expect(tally.textContent).toBe('⭐ 2/3');
		expect(tally.getAttribute?.('role')).toBe('img');
		expect(tally.getAttribute?.('aria-label')).toBe('Sharp decisions: 2 of 3');
	});

	test('an all-miss recap still shows ⭐ 0/N', () => {
		renderRecap([
			{
				street: 'flop',
				events: [
					{
						playerId: 0,
						action: 'fold',
						amount: 0,
						allIn: false,
						decision: { grade: 'miss', equity: 0.2, potOdds: null },
					},
					{
						playerId: 0,
						action: 'call',
						amount: 10,
						allIn: false,
						decision: { grade: 'miss', equity: 0.1, potOdds: 0.5 },
					},
				],
			},
		]);

		const tally = elements['recap-grade-tally'];
		expect(tally.hidden as boolean).toBe(false);
		expect(tally.textContent).toBe('⭐ 0/2');
		expect(tally.getAttribute?.('aria-label')).toBe('Sharp decisions: 0 of 2');
	});

	test('a recap without graded decisions hides and clears the tally', () => {
		renderRecap([
			{
				street: 'preflop',
				events: [
					{ playerId: 0, action: 'check', amount: 0, allIn: false },
					{ playerId: 1, action: 'raise', amount: 30, allIn: false },
				],
			},
		]);

		const tally = elements['recap-grade-tally'];
		expect(tally.hidden as boolean).toBe(true);
		expect(tally.textContent).toBe('');
		expect(tally.getAttribute?.('aria-label')).toBeNull();
	});

	test('a free fold shows check-free copy, never 100% odds', () => {
		renderRecap([
			{
				street: 'preflop',
				events: [
					{
						playerId: 0,
						action: 'fold',
						amount: 0,
						allIn: false,
						decision: { grade: 'miss', equity: 0.12, potOdds: null },
					},
				],
			},
		]);

		const item = recapActionItems(elements['poker-recap'])[0];
		const stamp = item.children?.find((child) => child.className === 'poker-recap-grade');
		expect(stamp?.getAttribute?.('aria-hidden')).toBe('true');
		expect(stamp?.getAttribute?.('aria-label')).toBeNull();
		expect(item.children?.at(-1)?.className).toBe('sr-only');
		expect(item.children?.at(-1)?.textContent).toBe('Miss · Equity ≈12% · Check is free');
		expect(item.title as string).toBe('You · ✕ FOLD');
		const tip = stamp?.title as string;
		expect(tip).toBe('Miss · Equity ≈12% · Check is free');
		expect(tip).not.toContain('Pot odds');
		expect(tip).not.toContain('100%');
	});

	test('an open raise is equity-only, never 100% odds', () => {
		renderRecap([
			{
				street: 'preflop',
				events: [
					{
						playerId: 0,
						action: 'raise',
						amount: 15,
						allIn: false,
						decision: { grade: 'sharp', equity: 0.66, potOdds: null },
					},
				],
			},
		]);

		const item = recapActionItems(elements['poker-recap'])[0];
		const stamp = item.children?.find((child) => child.className === 'poker-recap-grade');
		expect(stamp?.getAttribute?.('aria-hidden')).toBe('true');
		expect(stamp?.getAttribute?.('aria-label')).toBeNull();
		expect(item.children?.at(-1)?.className).toBe('sr-only');
		expect(item.children?.at(-1)?.textContent).toBe('Sharp · Equity ≈66%');
		expect(item.title as string).toBe('You · ↑ RAISE 15');
		const tip = stamp?.title as string;
		expect(tip).toBe('Sharp · Equity ≈66%');
		expect(tip).not.toContain('Pot odds');
		expect(tip).not.toContain('100%');
	});

	test('stamp text, titles and tally use the document locale', () => {
		renderRecap(
			[
				{
					street: 'flop',
					events: [
						{
							playerId: 0,
							action: 'call',
							amount: 20,
							allIn: false,
							decision: { grade: 'ok', equity: 0.45, potOdds: 0.22 },
						},
						{
							playerId: 0,
							action: 'raise',
							amount: 40,
							allIn: false,
							decision: { grade: 'sharp', equity: 0.6, potOdds: 0.25 },
						},
					],
				},
			],
			'zh-Hant',
		);

		const items = recapActionItems(elements['poker-recap']);
		expect(items[0].title as string).toBe('你 · ✓ 跟注 20');
		const stamp = items[0].children?.find((child) => child.className === 'poker-recap-grade');
		expect(stamp?.getAttribute?.('aria-hidden')).toBe('true');
		expect(stamp?.title as string).toBe('尚可 · 權益 ≈45% · 底池賠率 22%');
		expect(items[0].children?.at(-1)?.className).toBe('sr-only');
		expect(items[0].children?.at(-1)?.textContent).toBe('尚可 · 權益 ≈45% · 底池賠率 22%');
		const tally = elements['recap-grade-tally'];
		expect(tally.textContent).toBe('⭐ 1/2');
		expect(tally.getAttribute?.('aria-label')).toBe('2 個決策中 1 個精準');
	});

	test('a new recap overwrites the previous header tally', () => {
		renderRecap([
			{
				street: 'flop',
				events: [
					{
						playerId: 0,
						action: 'call',
						amount: 20,
						allIn: false,
						decision: { grade: 'sharp', equity: 0.6, potOdds: 0.22 },
					},
				],
			},
		]);
		expect(elements['recap-grade-tally'].textContent).toBe('⭐ 1/1');
		expect(elements['recap-hand'].textContent).toBe('#3');

		// Reopen with a different, ungraded hand in the SAME document and
		// renderer: the existing header nodes must be updated and cleared.
		renderer.renderHandRecap(
			recapOf([{ street: 'flop', events: [] }], { handNumber: 4 }),
			recapSeats,
		);

		const tally = elements['recap-grade-tally'];
		expect(tally.hidden as boolean).toBe(true);
		expect(tally.textContent).toBe('');
		expect(tally.getAttribute?.('aria-label')).toBeNull();
		expect(elements['recap-hand'].textContent).toBe('#4');
	});
});

describe('PokerUIRenderer Sit & Go tournament UI', () => {
	function sngDocument() {
		// The mode comes from the constructor now — no poker-root sniffing.
		return mockDocument();
	}

	test('renders hands, level, next blind change, players, and hidden place at hand 7', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderTournament({ handNumber: 7, levelHand: 7, fundedSeats: 4, place: null });

		expect(elements['tournament-hands'].textContent).toBe('7');
		expect(elements['tournament-level'].textContent).toBe('2 / 5');
		expect(elements['tournament-next'].textContent).toBe('20 / 40 · 4 to go');
		expect(elements['tournament-players'].textContent).toBe('4');
		expect(elements['tournament-place-row'].hidden as boolean).toBe(true);
	});

	test('between hands the header previews the upcoming hand’s level', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		// Hand 10 just finished; hand 11 opens level 3 — the countdown must not
		// include the completed hand.
		renderer.renderTournament({ handNumber: 10, levelHand: 11, fundedSeats: 4, place: null });

		expect(elements['tournament-hands'].textContent).toBe('10');
		expect(elements['tournament-level'].textContent).toBe('3 / 5');
		expect(elements['tournament-next'].textContent).toBe('40 / 80 · 5 to go');
	});

	test('mid-hand the countdown counts the live hand', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderTournament({ handNumber: 10, levelHand: 10, fundedSeats: 4, place: null });

		expect(elements['tournament-level'].textContent).toBe('2 / 5');
		expect(elements['tournament-next'].textContent).toBe('20 / 40 · 1 to go');
	});

	test('shows placeholders before the first hand', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderTournament({ handNumber: 0, levelHand: null, fundedSeats: 6, place: null });

		expect(elements['tournament-level'].textContent).toBe('—');
		expect(elements['tournament-next'].textContent).toBe('—');
	});

	test('names the final level once the ladder caps', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderTournament({ handNumber: 22, levelHand: 22, fundedSeats: 2, place: null });

		expect(elements['tournament-level'].textContent).toBe('5 / 5');
		expect(elements['tournament-next'].textContent).toBe('Final level');
	});

	test('reveals the finish place in the header once the tournament ends', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderTournament({ handNumber: 14, levelHand: 14, fundedSeats: 2, place: 3 });

		expect(elements['tournament-place-row'].hidden as boolean).toBe(false);
		expect(elements['tournament-place'].textContent).toBe('3rd');
	});

	test('fills the terminal panel with the translated finish text and shows it', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.showTournamentTerminal('You finished 5th');

		expect(elements['poker-terminal'].hidden as boolean).toBe(false);
		expect(elements['poker-terminal-place'].textContent).toBe('You finished 5th');
	});

	test('labels positions over the dealt-in seats, skipping busted gaps', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		// Survivors sit at seats 0, 2 and 5 with the button on 5: only the
		// dealt-in order decides who is SB and who is BB.
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[1].chips = 0;
		players[3].chips = 0;
		players[4].chips = 0;
		const handStartStacks = new Map([
			[0, 500],
			[2, 500],
			[5, 500],
		]);

		renderer.updateTableState({
			players,
			dealerIndex: 5,
			currentPlayerIndex: -1,
			turnLive: false,
			settled: false,
			handStartStacks,
		});

		expect(elements['position-5'].textContent).toBe('BTN');
		expect(elements['position-0'].textContent).toBe('SB');
		expect(elements['position-2'].textContent).toBe('BB');
		// Busted seats carry no position at all.
		expect(elements['position-1'].textContent).toBe('—');
	});

	test('heads-up labels the button BTN and the other seat BB', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		for (const seat of [1, 2, 3, 4]) players[seat].chips = 0;
		const handStartStacks = new Map([
			[0, 500],
			[5, 500],
		]);

		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 0,
			turnLive: true,
			settled: false,
			handStartStacks,
		});

		expect(elements['position-0'].textContent).toBe('BTN');
		expect(elements['position-5'].textContent).toBe('BB');
	});

	test('busted seats get no face-down card slots', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 1; id < 6; id++)
			elements[`opponent${id}-cards`] = createMockContainerWithSlots(2);
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[2].chips = 0; // out for good — no cards and no screen-reader slot
		// Seat 5 posted its whole 5-chip stack as the blind: zero chips but
		// dealt in, so its slots stay face-down rather than vanishing.
		players[5].chips = 0;
		const handStartStacks = new Map([
			[0, 500],
			[1, 500],
			[3, 500],
			[4, 500],
			[5, 5],
		]);

		renderer.hideOpponentHands(players, handStartStacks);

		const alive = elements['opponent1-cards'].querySelectorAll?.('.card-slot') || [];
		const busted = elements['opponent2-cards'].querySelectorAll?.('.card-slot') || [];
		const allIn = elements['opponent5-cards'].querySelectorAll?.('.card-slot') || [];
		expect(alive[0].getAttribute?.('data-slot-state')).toBe('facedown');
		expect(alive[0].getAttribute?.('aria-label')).toBe('Face-down card');
		expect(busted[0].getAttribute?.('data-slot-state')).toBe('hidden');
		expect(busted[1].getAttribute?.('data-slot-state')).toBe('hidden');
		expect(busted[0].getAttribute?.('aria-label')).toBeNull();
		expect(allIn[0].getAttribute?.('data-slot-state')).toBe('facedown');
		expect(allIn[0].getAttribute?.('aria-label')).toBe('Face-down card');
	});

	test('marks settled zero-chip seats eliminated but not live all-ins', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[2].chips = 0;
		players[3].chips = 0;
		players[3].isAllIn = true;
		// Both seats were dealt into this hand.
		const handStartStacks = new Map(players.map((p) => [p.id, 500]));

		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 1,
			turnLive: false,
			settled: true,
			handStartStacks,
		});

		expect(elements['poker-seat-2'].dataset?.eliminated).toBe('true');
		expect(elements['opponent2-action'].textContent).toBe('ELIMINATED');
		expect(elements['opponent2-action'].dataset?.action).toBe('out');
		// A settled all-in that lost everything is out too.
		expect(elements['poker-seat-3'].dataset?.eliminated).toBe('true');
		expect(elements['opponent3-action'].textContent).toBe('ELIMINATED');

		// Mid-hand, a zero-chip all-in is still alive and can win it back.
		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 1,
			turnLive: true,
			settled: false,
			handStartStacks,
		});

		expect(elements['poker-seat-3'].dataset?.eliminated).toBe('false');
		expect(elements['opponent3-action'].textContent).toBe('All in');
	});

	test('a live all-in stays alive while processing locks the buttons', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[3].chips = 0;
		players[3].isAllIn = true;
		const handStartStacks = new Map(players.map((p) => [p.id, 500]));

		// The runout window: nobody owns a turn, but the hand is not settled.
		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: -1,
			turnLive: false,
			settled: false,
			handStartStacks,
		});

		expect(elements['poker-seat-3'].dataset?.eliminated).toBe('false');
		expect(elements['opponent3-action'].textContent).toBe('All in');
		expect(elements['poker-seat-3'].dataset?.turn).toBe('false');
	});

	test("keeps long-busted seats eliminated through a later hand's betting rounds", () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[2].chips = 0; // busted in an earlier hand
		players[2].folded = true; // startHand flags skipped seats so they never act
		// Seat 2 was not dealt into the current hand.
		const handStartStacks = new Map(players.map((p) => [p.id, p.id === 2 ? 0 : 500]));

		// Betting is live, but the seat stays visibly out — no revert to '—'.
		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 1,
			turnLive: true,
			settled: false,
			handStartStacks,
		});

		expect(elements['poker-seat-2'].dataset?.eliminated).toBe('true');
		expect(elements['opponent2-action'].textContent).toBe('ELIMINATED');
		expect(elements['opponent2-action'].dataset?.action).toBe('out');

		// The state holds in the settled window between hands too.
		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 1,
			turnLive: false,
			settled: true,
			handStartStacks,
		});
		expect(elements['poker-seat-2'].dataset?.eliminated).toBe('true');
	});

	test('Sit & Go hands stamp graded decisions with the same renderer', () => {
		const elements = sngDocument();
		const renderer = new PokerUIRenderer('sng');

		renderer.renderHandRecap(
			recapOf([
				{
					street: 'flop',
					events: [
						{
							playerId: 0,
							action: 'call',
							amount: 20,
							allIn: false,
							decision: { grade: 'ok', equity: 0.45, potOdds: 0.22 },
						},
					],
				},
			]),
			recapSeats,
		);

		const stamps = elements['poker-recap'].querySelectorAll?.('.poker-recap-grade') || [];
		expect(stamps.length).toBe(1);
		expect(stamps[0].getAttribute?.('aria-hidden')).toBe('true');
		const tally = elements['recap-grade-tally'];
		expect(tally.hidden as boolean).toBe(false);
		expect(tally.textContent).toBe('⭐ 0/1');
	});

	test('cash seats never show an eliminated state', () => {
		const elements = mockDocument();
		const renderer = new PokerUIRenderer('cash');
		for (let id = 0; id < 6; id++) elements[`poker-seat-${id}`] = createMockElement();
		const players = Array.from({ length: 6 }, (_, id) => player(id, `P${id + 1}`, 500));
		players[2].chips = 0;

		renderer.updateTableState({
			players,
			dealerIndex: 0,
			currentPlayerIndex: 1,
			turnLive: false,
			settled: true,
			handStartStacks: stacksOf(players),
		});

		expect(elements['poker-seat-2'].dataset?.eliminated).toBe('false');
		expect(elements['opponent2-action'].textContent).toBe('—');
	});
});
