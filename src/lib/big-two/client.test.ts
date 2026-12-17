import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { initBigTwoClient, createBigTwoClient } from './client';
import { STAKES } from './table';

// ---------------------------------------------------------------------------
// happy-dom globals (same pattern as three-card-showdown/client.init.test.ts)
// ---------------------------------------------------------------------------
const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const origLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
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
});

afterAll(() => {
	happyWindow.close();
	if (origWindow) Object.defineProperty(globalThis, 'window', origWindow);
	if (origDocument) Object.defineProperty(globalThis, 'document', origDocument);
	if (origFetch) Object.defineProperty(globalThis, 'fetch', origFetch);
	if (origLocalStorage) Object.defineProperty(globalThis, 'localStorage', origLocalStorage);
});

// ---------------------------------------------------------------------------
// DOM fixture helpers (mirror the real page contract in big-two.astro)
// ---------------------------------------------------------------------------
function makeCardSlot(): HTMLElement {
	const slot = document.createElement('div');
	slot.className = 'card-slot';
	slot.setAttribute('data-slot-state', 'placeholder');

	const placeholder = document.createElement('div');
	placeholder.className = 'card-placeholder';
	placeholder.setAttribute('data-placeholder', '');
	slot.appendChild(placeholder);

	const cardFace = document.createElement('div');
	cardFace.className = 'playing-card hidden';
	cardFace.setAttribute('data-card-face', '');
	const inner = document.createElement('div');
	inner.className = 'playing-card-inner';
	for (const corner of ['top', 'bottom']) {
		const cornerEl = document.createElement('div');
		cornerEl.className = `card-corner card-corner-${corner}`;
		const rank = document.createElement('span');
		rank.className = 'card-rank';
		rank.setAttribute('data-rank', '');
		const suit = document.createElement('span');
		suit.className = 'card-suit-small';
		suit.setAttribute('data-suit-small', '');
		cornerEl.appendChild(rank);
		cornerEl.appendChild(suit);
		inner.appendChild(cornerEl);
	}
	const suitCenter = document.createElement('span');
	suitCenter.className = 'card-suit-center';
	suitCenter.setAttribute('data-suit-center', '');
	inner.appendChild(suitCenter);
	cardFace.appendChild(inner);
	slot.appendChild(cardFace);

	const cardBack = document.createElement('div');
	cardBack.className = 'playing-card-back hidden';
	cardBack.setAttribute('data-card-back', '');
	slot.appendChild(cardBack);

	return slot;
}

function buildBigTwoDOM(initialBalance: number): HTMLElement {
	const root = document.createElement('main');
	root.id = 'big-two-root';
	root.setAttribute('data-user-id', 'anonymous');
	root.dataset.guestMode = 'true';
	root.dataset.initialBalance = String(initialBalance);

	const header = document.createElement('div');
	const balanceEl = document.createElement('span');
	balanceEl.id = 'chip-balance';
	balanceEl.setAttribute('data-chip-balance', '');
	balanceEl.textContent = `${initialBalance} chips`;
	header.appendChild(balanceEl);
	const stakePill = document.createElement('p');
	stakePill.id = 'big-two-stake-readout';
	const pillMirror = document.createElement('span');
	pillMirror.setAttribute('data-stake-mirror', '');
	stakePill.appendChild(pillMirror);
	header.appendChild(stakePill);
	root.appendChild(header);

	// Stake board: four options with stable sibling reason hooks, Deal, and
	// the out-of-chips status.
	const stakeRow = document.createElement('div');
	for (const stake of STAKES) {
		const option = document.createElement('div');
		const button = document.createElement('button');
		button.type = 'button';
		button.setAttribute('data-stake', String(stake));
		button.setAttribute('aria-pressed', stake === 1 ? 'true' : 'false');
		button.textContent = String(stake);
		const reason = document.createElement('span');
		reason.id = `big-two-stake-reason-${stake}`;
		reason.setAttribute('data-stake-reason', String(stake));
		reason.hidden = true;
		option.appendChild(button);
		option.appendChild(reason);
		stakeRow.appendChild(option);
	}
	const dealBtn = document.createElement('button');
	dealBtn.id = 'big-two-deal';
	dealBtn.type = 'button';
	dealBtn.textContent = 'Deal';
	stakeRow.appendChild(dealBtn);
	root.appendChild(stakeRow);

	const outOfChips = document.createElement('p');
	outOfChips.id = 'big-two-out-of-chips';
	outOfChips.hidden = true;
	root.appendChild(outOfChips);

	// Max-loss explainer with the stable hook the client re-renders (SSR text
	// mirrors the real page's default-stake copy).
	const maxLoss = document.createElement('p');
	maxLoss.className = 'bt-max-loss';
	maxLoss.setAttribute('data-max-loss', '');
	maxLoss.textContent = 'Chips are staked per remaining card. One hand can cost at most 39 chips.';
	root.appendChild(maxLoss);

	// Rival seats 1–3 with counts, turn text and pass bubbles.
	for (const seat of [1, 2, 3] as const) {
		const section = document.createElement('section');
		section.setAttribute('data-seat', String(seat));
		section.setAttribute('data-active', 'false');
		const count = document.createElement('span');
		count.setAttribute('data-seat-count', '');
		count.textContent = '13';
		const turn = document.createElement('p');
		turn.setAttribute('data-seat-turn', '');
		const bubble = document.createElement('span');
		bubble.setAttribute('data-seat-pass', '');
		bubble.hidden = true;
		section.appendChild(count);
		section.appendChild(turn);
		section.appendChild(bubble);
		root.appendChild(section);
	}

	// Lead region: author, combo, five painted slots, next-leader prompt.
	const lead = document.createElement('div');
	lead.id = 'big-two-lead';
	const author = document.createElement('span');
	author.id = 'big-two-lead-author';
	author.textContent = '—';
	const combo = document.createElement('span');
	combo.id = 'big-two-lead-combo';
	combo.textContent = '—';
	lead.appendChild(author);
	lead.appendChild(combo);
	const leadCards = document.createElement('div');
	leadCards.className = 'bt-lead-cards';
	for (let index = 0; index < 5; index += 1) leadCards.appendChild(makeCardSlot());
	lead.appendChild(leadCards);
	const prompt = document.createElement('p');
	prompt.id = 'big-two-lead-prompt';
	prompt.hidden = true;
	lead.appendChild(prompt);
	root.appendChild(lead);

	const readout = document.createElement('p');
	readout.id = 'big-two-readout';
	readout.setAttribute('role', 'status');
	readout.textContent = 'Choose a stake, then deal.';
	root.appendChild(readout);

	const result = document.createElement('div');
	result.id = 'big-two-result';
	result.hidden = true;
	for (const suffix of ['winner', 'counts', 'delta', 'balance']) {
		const span = document.createElement('span');
		span.id = `big-two-result-${suffix}`;
		result.appendChild(span);
	}
	root.appendChild(result);

	const hand = document.createElement('section');
	hand.id = 'big-two-hand';
	for (let index = 0; index < 13; index += 1) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'big-two-card';
		button.setAttribute('data-card-id', '');
		button.setAttribute('aria-pressed', 'false');
		button.hidden = true;
		button.appendChild(makeCardSlot());
		hand.appendChild(button);
	}
	root.appendChild(hand);

	const actions = document.createElement('div');
	actions.className = 'bt-actions';
	for (const id of [
		'big-two-pass',
		'big-two-hint',
		'big-two-sort',
		'big-two-play',
		'big-two-new-hand',
	]) {
		const button = document.createElement('button');
		button.id = id;
		button.type = 'button';
		button.disabled = id !== 'big-two-new-hand';
		if (id === 'big-two-sort') button.setAttribute('aria-pressed', 'false');
		if (id === 'big-two-new-hand') button.hidden = true;
		actions.appendChild(button);
	}
	root.appendChild(actions);

	const recoveryHost = document.createElement('div');
	recoveryHost.id = 'big-two-recovery-host';
	root.appendChild(recoveryHost);

	const guestReset = document.createElement('button');
	guestReset.id = 'btn-guest-reset';
	guestReset.type = 'button';
	guestReset.hidden = true;
	const guestResetCaption = document.createElement('p');
	guestResetCaption.id = 'btn-guest-reset-caption';
	guestResetCaption.hidden = true;
	root.appendChild(guestReset);
	root.appendChild(guestResetCaption);

	const phoneNote = document.createElement('p');
	phoneNote.className = 'bt-phone-note';
	const mirror = document.createElement('span');
	mirror.setAttribute('data-stake-mirror', '');
	phoneNote.appendChild(mirror);
	root.appendChild(phoneNote);

	document.body.appendChild(root);
	return root;
}

/** Seeded LCG, identical to the Playwright journey's capture-phase seeding. */
function makeRng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** Manual fake timers: one 450 ms entry per scheduled bot turn. */
function createTimers() {
	let now = 0;
	let seq = 0;
	const timers = new Map<number, { fn: () => void; fireAt: number }>();
	return {
		schedule(fn: () => void, delay: number): number {
			seq += 1;
			timers.set(seq, { fn, fireAt: now + delay });
			return seq;
		},
		cancel(handle: unknown): void {
			timers.delete(handle as number);
		},
		advance(step: number): void {
			now += step;
			for (;;) {
				const due = [...timers.entries()]
					.filter(([, timer]) => timer.fireAt <= now)
					.sort((a, b) => a[1].fireAt - b[1].fireAt || a[0] - b[0]);
				if (due.length === 0) break;
				for (const [id, timer] of due) {
					timers.delete(id);
					timer.fn();
				}
			}
		},
		pending(): number {
			return timers.size;
		},
	};
}

/** Recording schedule with a lost cancellation — for stale-callback runs. */
function createRecorder() {
	const recorded: Array<() => void> = [];
	return {
		recorded,
		schedule(fn: () => void): number {
			recorded.push(fn);
			return recorded.length;
		},
		cancel(): void {
			// Deliberately lost, like the stale scenario the guard protects.
		},
	};
}

/**
 * One deterministic client step for a known-seed rotation: the human passes
 * whenever offered, otherwise the pending bot timer fires.
 */
function stepOnce(timers: ReturnType<typeof createTimers>): void {
	if (!passButton().disabled) passButton().click();
	else timers.advance(450);
}

interface MockResponse {
	ok: boolean;
	status: number;
	json: () => Promise<unknown>;
}

/** Records every fetch call so guest flows can prove zero wallet traffic. */
function installFetch(): { calls: Array<{ url: string }> } {
	const calls: Array<{ url: string }> = [];
	(globalThis as typeof globalThis & { fetch: typeof fetch }).fetch = (async (
		url: string | URL | Request,
	) => {
		const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
		calls.push({ url: urlStr });
		const response: MockResponse = {
			ok: false,
			status: 404,
			json: async () => ({}),
		};
		return response as unknown as Response;
	}) as unknown as typeof fetch;
	return { calls };
}

// ---------------------------------------------------------------------------
// Locators
// ---------------------------------------------------------------------------
function stakeButton(stake: number): HTMLButtonElement {
	return document.querySelector<HTMLButtonElement>(`[data-stake="${stake}"]`)!;
}

function stakeReason(stake: number): HTMLElement {
	return document.getElementById(`big-two-stake-reason-${stake}`) as HTMLElement;
}

function dealButton(): HTMLButtonElement {
	return document.getElementById('big-two-deal') as HTMLButtonElement;
}

function playButton(): HTMLButtonElement {
	return document.getElementById('big-two-play') as HTMLButtonElement;
}

function passButton(): HTMLButtonElement {
	return document.getElementById('big-two-pass') as HTMLButtonElement;
}

function hintButton(): HTMLButtonElement {
	return document.getElementById('big-two-hint') as HTMLButtonElement;
}

function sortButton(): HTMLButtonElement {
	return document.getElementById('big-two-sort') as HTMLButtonElement;
}

function newHandButton(): HTMLButtonElement {
	return document.getElementById('big-two-new-hand') as HTMLButtonElement;
}

function guestResetButton(): HTMLButtonElement {
	return document.getElementById('btn-guest-reset') as HTMLButtonElement;
}

function readoutEl(): HTMLElement {
	return document.getElementById('big-two-readout') as HTMLElement;
}

function balanceEl(): HTMLElement {
	return document.getElementById('chip-balance') as HTMLElement;
}

function outOfChipsEl(): HTMLElement {
	return document.getElementById('big-two-out-of-chips') as HTMLElement;
}

function maxLossEl(): HTMLElement {
	return document.querySelector<HTMLElement>('[data-max-loss]') as HTMLElement;
}

function seatCountEl(seat: number): HTMLElement {
	return seatSection(seat).querySelector<HTMLElement>('[data-seat-count]')!;
}

function resultEl(): HTMLElement {
	return document.getElementById('big-two-result') as HTMLElement;
}

function resultPart(suffix: string): HTMLElement {
	return document.getElementById(`big-two-result-${suffix}`) as HTMLElement;
}

function seatSection(seat: number): HTMLElement {
	return document.querySelector<HTMLElement>(`[data-seat="${seat}"]`)!;
}

function seatCount(seat: number): string {
	return seatSection(seat).querySelector<HTMLElement>('[data-seat-count]')!.textContent ?? '';
}

function seatBubbleHidden(seat: number): boolean {
	return Boolean(seatSection(seat).querySelector<HTMLElement>('[data-seat-pass]')!.hidden);
}

function leadAuthor(): string {
	return document.getElementById('big-two-lead-author')!.textContent ?? '';
}

function leadCombo(): string {
	return document.getElementById('big-two-lead-combo')!.textContent ?? '';
}

function leadPrompt(): HTMLElement {
	return document.getElementById('big-two-lead-prompt') as HTMLElement;
}

function leadSlotStates(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#big-two-lead .card-slot')].map((slot) =>
		slot.getAttribute('data-slot-state'),
	);
}

function cardButtons(): HTMLButtonElement[] {
	return [...document.querySelectorAll<HTMLButtonElement>('#big-two-hand .big-two-card')];
}

function visibleCardIds(): string[] {
	return cardButtons()
		.filter((button) => !button.hidden)
		.map((button) => button.dataset.cardId ?? '');
}

function cardLabel(id: string): string | null {
	return (
		cardButtons()
			.find((button) => button.dataset.cardId === id)
			?.getAttribute('aria-label') ?? null
	);
}

function pressCard(id: string): void {
	cardButtons()
		.find((button) => button.dataset.cardId === id)
		?.click();
}

function stakeMirrors(): string[] {
	return [...document.querySelectorAll<HTMLElement>('[data-stake-mirror]')].map(
		(el) => el.textContent ?? '',
	);
}

// ---------------------------------------------------------------------------
// Tests — deterministic hands (seeded rng), guest settlement, zero traffic.
// Seed 9: seat 0 opens with 3♦ (hand 3♦3♣3♠ 4♣5♠ 7♣7♠ 9♣9♥ 10♦ J♣ K♦K♥).
// Seed 2: Shark opens 3♦3♣3♥7♣7♠; Rock wins; human keeps 13 cards (−39 pts).
// ---------------------------------------------------------------------------
describe('createBigTwoClient — guest table flow', () => {
	test('out-of-chips board re-syncs through a guest reset and never calls fetch', () => {
		localStorage.clear();
		localStorage.setItem('big-two-bankroll:anonymous', '20');
		const { calls } = installFetch();
		const root = buildBigTwoDOM(20);
		try {
			initBigTwoClient();

			// Nothing is affordable: every stake disabled and explained.
			expect(balanceEl().textContent).toBe('20 chips');
			for (const stake of STAKES) {
				expect(stakeButton(stake).disabled).toBe(true);
				expect(stakeButton(stake).getAttribute('aria-pressed')).toBe('false');
				expect(stakeReason(stake).hidden).toBe(false);
				expect(stakeReason(stake).textContent).toBe(`Requires ${39 * stake} chips`);
				expect(stakeButton(stake).getAttribute('aria-describedby')).toBe(
					`big-two-stake-reason-${stake}`,
				);
			}
			expect(outOfChipsEl().hidden).toBe(false);
			expect(dealButton().disabled).toBe(true);
			expect(readoutEl().textContent).toBe('Choose a stake, then deal.');
			expect(stakeMirrors()).toEqual(['—', '—']);

			// Guest reset (between hands): balance adopted, board re-synced.
			expect(guestResetButton().hidden).toBe(false);
			guestResetButton().click();
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('1000');
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			for (const stake of STAKES) {
				expect(stakeReason(stake).hidden).toBe(true);
				expect(stakeReason(stake).textContent).toBe('');
				expect(stakeButton(stake).getAttribute('aria-describedby')).toBe(null);
			}
			expect(outOfChipsEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(false);
			expect(stakeMirrors()).toEqual(['1 chip / card', '1 chip / card']);
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('deal renders the fan with identity and names; Play stays behind the 3♦ opening', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(9),
			});

			// SSR placeholder contract before the deal: hidden, identity-less.
			for (const button of cardButtons()) {
				expect(button.hidden).toBe(true);
				expect(button.dataset.cardId).toBe('');
				expect(button.getAttribute('aria-label')).toBe(null);
			}
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(dealButton().disabled).toBe(false);

			dealButton().click();

			// Rank-ordered fan with ids and localized accessible names.
			expect(visibleCardIds()).toEqual([
				'3:diamonds',
				'3:clubs',
				'3:spades',
				'4:clubs',
				'5:spades',
				'7:clubs',
				'7:spades',
				'9:clubs',
				'9:hearts',
				'10:diamonds',
				'11:clubs',
				'13:diamonds',
				'13:hearts',
			]);
			expect(cardLabel('13:hearts')).toBe('King of Hearts');
			expect(readoutEl().textContent).toBe('Your lead — pick cards to play.');
			expect(playButton().disabled).toBe(true);
			expect(passButton().disabled).toBe(true); // holding the lead
			expect(hintButton().disabled).toBe(false);
			expect(sortButton().disabled).toBe(false);
			expect(passButton().disabled).toBe(true);

			// A pair without the 3♦: opening-card-required, Play stays disabled.
			pressCard('3:clubs');
			expect(
				cardButtons()
					.find((b) => b.dataset.cardId === '3:clubs')!
					.getAttribute('aria-pressed'),
			).toBe('true');
			pressCard('3:spades');
			expect(playButton().disabled).toBe(true);
			expect(readoutEl().textContent).toBe('The first play of the hand must include the 3♦.');

			// An unpaired pick: invalid-combo feedback.
			pressCard('3:clubs');
			pressCard('3:spades');
			pressCard('4:clubs');
			pressCard('5:spades');
			expect(playButton().disabled).toBe(true);
			expect(readoutEl().textContent).toBe('That card combination is not a legal Big Two combo.');

			// The mandated 3♦ alone is a valid opener: Play enables.
			pressCard('4:clubs');
			pressCard('5:spades');
			pressCard('3:diamonds');
			expect(playButton().disabled).toBe(false);
			expect(readoutEl().textContent).toBe('Single');
			expect(calls).toEqual([]);
			expect(timers.pending()).toBe(0); // human to act — no bot timer
		} finally {
			root.remove();
		}
	});

	test('Hint selects the opening suggestion without playing it', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(9),
			});

			dealButton().click();
			hintButton().click();

			// Suggestion 3♦3♣3♠7♣7♠ is selected, announced, playable — not played.
			for (const id of ['3:diamonds', '3:clubs', '3:spades', '7:clubs', '7:spades']) {
				expect(
					cardButtons()
						.find((b) => b.dataset.cardId === id)!
						.getAttribute('aria-pressed'),
				).toBe('true');
			}
			expect(playButton().disabled).toBe(false);
			expect(readoutEl().textContent).toBe('Hint suggests Full House.');
			expect(leadAuthor()).toBe('—');
			expect(leadCombo()).toBe('—');
			expect(seatCount(1)).toBe('13');
			expect(timers.pending()).toBe(0);
		} finally {
			root.remove();
		}
	});

	test('Hint recommends passing over an unbeatable lead without committing a move', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			timers.advance(450); // Shark leads a full house
			timers.advance(450); // Maniac beats with five cards
			timers.advance(450); // Rock passes — now the human decides

			expect(leadAuthor()).toBe('Maniac');
			expect(leadCombo()).toBe('Full House');
			expect(hintButton().disabled).toBe(false);

			hintButton().click();
			expect(readoutEl().textContent).toBe('Hint recommends passing.');
			expect(playButton().disabled).toBe(true);
			for (const button of cardButtons()) {
				expect(button.getAttribute('aria-pressed')).toBe('false');
			}
			expect(leadAuthor()).toBe('Maniac'); // nothing was played
			expect(seatCount(1)).toBe('8');
			expect(timers.pending()).toBe(0);
		} finally {
			root.remove();
		}
	});

	test('rival turns, pass bubbles and the trick reset after three passes', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			expect(seatSection(1).getAttribute('data-active')).toBe('true');
			expect(seatSection(2).getAttribute('data-active')).toBe('false');
			expect(readoutEl().textContent).toBe('Waiting for Shark…');
			expect(passButton().disabled).toBe(true);

			timers.advance(450); // Shark leads 3♦3♣3♥7♣7♠
			expect(leadAuthor()).toBe('Shark');
			expect(leadCombo()).toBe('Full House');
			expect(leadSlotStates()).toEqual(['card', 'card', 'card', 'card', 'card']);
			expect(seatSection(1).getAttribute('data-active')).toBe('false');
			expect(seatSection(2).getAttribute('data-active')).toBe('true');
			expect(readoutEl().textContent).toBe('Waiting for Maniac…');
			expect(passButton().disabled).toBe(true); // outside the human turn

			timers.advance(450); // Maniac beats with five cards
			expect(leadAuthor()).toBe('Maniac');
			expect(leadCombo()).toBe('Full House');
			expect(seatSection(3).getAttribute('data-active')).toBe('true');
			expect(readoutEl().textContent).toBe('Waiting for Rock…');

			timers.advance(450); // Rock passes: bubble until Rock acts again
			expect(seatBubbleHidden(3)).toBe(false);
			// The trick moved to the human: rivals idle, Pass offered.
			expect(seatSection(1).getAttribute('data-active')).toBe('false');
			expect(readoutEl().textContent).toBe('Your turn — pick cards to play, or pass.');
			expect(passButton().disabled).toBe(false); // human may pass the lead

			passButton().click();
			expect(seatSection(1).getAttribute('data-active')).toBe('true');
			expect(readoutEl().textContent).toBe('Waiting for Shark…');
			expect(seatBubbleHidden(3)).toBe(false);
			expect(passButton().disabled).toBe(true);

			timers.advance(450); // Shark passes — third pass resets the trick
			expect(leadAuthor()).toBe('—');
			expect(leadCombo()).toBe('—');
			expect(leadSlotStates()).toEqual([
				'placeholder',
				'placeholder',
				'placeholder',
				'placeholder',
				'placeholder',
			]);
			expect(leadPrompt().hidden).toBe(false);
			expect(leadPrompt().textContent).toBe('Maniac leads next.');
			expect(seatBubbleHidden(1)).toBe(true);
			expect(seatBubbleHidden(2)).toBe(true);
			expect(seatBubbleHidden(3)).toBe(true);
			expect(seatSection(2).getAttribute('data-active')).toBe('true');
			expect(readoutEl().textContent).toBe('Waiting for Maniac…');
			expect(passButton().disabled).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('seeded playthrough finishes once, settles locally, and stale callbacks after a redeal do nothing', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		const recorder = createRecorder();
		try {
			createBigTwoClient({
				root,
				schedule: recorder.schedule,
				cancel: recorder.cancel,
				random: makeRng(2),
			});

			dealButton().click();

			// Drive to the result: pass on the human turn, fire the next bot
			// callback otherwise (39 bot moves, 12 passes for this seed).
			let cursor = 0;
			for (let guard = 0; guard < 300; guard += 1) {
				if (!resultEl().hidden) break;
				if (!passButton().disabled) {
					passButton().click();
					continue;
				}
				const callback = recorder.recorded[cursor];
				cursor += 1;
				callback?.();
			}
			expect(resultEl().hidden).toBe(false);

			// One result banner: winner, remaining counts, signed delta, balance.
			expect(resultPart('winner').textContent).toBe('Rock wins the hand.');
			expect(resultPart('counts').textContent).toBe('You: 13 · Shark: 1 · Maniac: 2 · Rock: 0');
			expect(resultPart('delta').textContent).toBe('−39 chips');
			expect(resultPart('balance').textContent).toBe('961 chips');
			expect(balanceEl().textContent).toBe('961 chips');
			expect(readoutEl().textContent).toBe('Hand complete.');
			expect(newHandButton().hidden).toBe(false);
			expect(newHandButton().disabled).toBe(false);
			expect(guestResetButton().hidden).toBe(false);
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('961');
			expect(calls).toEqual([]);

			// New Hand: the fan resets and the affordable stake stays selected.
			newHandButton().click();
			expect(resultEl().hidden).toBe(true);
			expect(visibleCardIds()).toEqual([]);
			for (const button of cardButtons()) {
				expect(button.dataset.cardId).toBe('');
				expect(button.getAttribute('aria-label')).toBe(null);
			}
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(readoutEl().textContent).toBe('Choose a stake, then deal.');
			expect(dealButton().disabled).toBe(false);

			// Redeal: a fresh hand object, then every callback captured before
			// the redeal must no-op through the hand-reference guard.
			dealButton().click();
			expect(visibleCardIds()).toHaveLength(13);
			const staleCount = cursor; // callbacks scheduled before the redeal
			const snapshot = {
				ids: visibleCardIds(),
				counts: [seatCount(1), seatCount(2), seatCount(3)],
				author: leadAuthor(),
				combo: leadCombo(),
				readout: readoutEl().textContent,
			};
			for (let index = 0; index < staleCount; index += 1) {
				recorder.recorded[index]?.();
			}
			expect(visibleCardIds()).toEqual(snapshot.ids);
			expect([seatCount(1), seatCount(2), seatCount(3)]).toEqual(snapshot.counts);
			expect(leadAuthor()).toBe(snapshot.author);
			expect(leadCombo()).toBe(snapshot.combo);
			expect(readoutEl().textContent).toBe(snapshot.readout);
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('signed-in adoption keeps the finished result on screen with the adopted balance', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const completeRoundCalls: Array<{ netDelta: number; localBalance: number }> = [];
		let adoptHook: (balance: number) => void = () => {};
		let renderHook: () => void = () => {};
		try {
			createBigTwoClient({
				root,
				createSettlement: (options) => {
					adoptHook = options.onAdoptBalance;
					renderHook = options.render;
					return {
						isGuestMode: false,
						clientUserId: 'user-7',
						startingBalance: 1000,
						isBlocked: false,
						statusMessage: null,
						syncBalance() {},
						completeRound: async (netDelta, localBalance) => {
							completeRoundCalls.push({ netDelta, localBalance });
						},
						resetGuestBalance: () => false,
					};
				},
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Deal with the pre-selected default stake, then drive seed 2 to
			// Rock's win: 51 steps of bots plus human passes.
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(newHandButton().hidden).toBe(false);
			expect(leadAuthor()).toBe('Rock');
			expect(resultPart('balance').textContent).toBe('961 chips');
			expect(completeRoundCalls).toEqual([{ netDelta: -39, localBalance: 961 }]);
			expect(calls).toEqual([]);
			expect(guestResetButton().hidden).toBe(true); // signed-in: no guest reset

			// After a successful settle the controller adopts the authoritative
			// balance and renders — the finished hand must survive that adoption.
			adoptHook(1234);
			renderHook();

			expect(resultEl().hidden).toBe(false);
			expect(newHandButton().hidden).toBe(false);
			expect(newHandButton().disabled).toBe(false);
			expect(leadAuthor()).toBe('Rock');
			expect(leadCombo()).not.toBe('—');
			expect(visibleCardIds()).toHaveLength(13);
			expect(readoutEl().textContent).toBe('Hand complete.');
			expect(resultPart('winner').textContent).toBe('Rock wins the hand.');
			expect(resultPart('delta').textContent).toBe('−39 chips');
			expect(resultPart('balance').textContent).toBe('1,234 chips');
		} finally {
			root.remove();
		}
	});

	test('a Pass bubble survives a later beat and clears only on acting or reset', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(202),
			});

			dealButton().click();
			// Seed 202 rotation (Shark opens): steps 0–16 end with Shark passing
			// on Rock's lead — the pass leaves the lead standing.
			for (let step = 0; step < 17; step += 1) stepOnce(timers);
			expect(leadAuthor()).toBe('Rock');
			expect(seatBubbleHidden(1)).toBe(false);

			// Maniac then Rock each beat the lead; Shark never acted again, so his
			// bubble must survive both beats.
			stepOnce(timers); // step 17: Maniac plays
			stepOnce(timers); // step 18: Rock beats Maniac
			expect(leadAuthor()).toBe('Rock');
			expect(seatBubbleHidden(1)).toBe(false);
			expect(seatBubbleHidden(2)).toBe(true);
			expect(seatBubbleHidden(3)).toBe(true);

			// Shark's bubble clears the moment Shark acts again.
			stepOnce(timers); // step 19: the human passes
			stepOnce(timers); // step 20: Shark beats Rock's lead
			expect(leadAuthor()).toBe('Shark');
			expect(seatBubbleHidden(1)).toBe(true);

			// Maniac and Rock pass, and the human's pass is the third — the trick
			// resets and every bubble clears.
			stepOnce(timers); // step 21: Maniac passes
			expect(seatBubbleHidden(2)).toBe(false);
			stepOnce(timers); // step 22: Rock passes
			expect(seatBubbleHidden(3)).toBe(false);
			stepOnce(timers); // step 23: the human passes — trick resets
			expect(leadAuthor()).toBe('—');
			expect(seatBubbleHidden(1)).toBe(true);
			expect(seatBubbleHidden(2)).toBe(true);
			expect(seatBubbleHidden(3)).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('data-low lands on the seat count element from four cards down', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			for (const seat of [1, 2, 3] as const) {
				expect(seatSection(seat).getAttribute('data-low')).toBe(null);
				expect(seatCountEl(seat).getAttribute('data-low')).toBe(null);
				expect(seatCount(seat)).toBe('13');
			}

			// Seed 2 rotation: step 21 leaves Maniac holding exactly 4 cards.
			for (let step = 0; step < 22; step += 1) stepOnce(timers);
			expect(seatCount(2)).toBe('4');
			expect(seatCountEl(2).getAttribute('data-low')).toBe(null);

			// Step 25 drops Maniac to 3: the count carries the low alarm…
			for (let step = 0; step < 4; step += 1) stepOnce(timers);
			expect(seatCount(2)).toBe('3');
			expect(seatCountEl(2).getAttribute('data-low')).toBe('true');
			expect(seatSection(2).getAttribute('data-low')).toBe(null);

			// …and step 40 leaves Shark with his last card.
			for (let step = 0; step < 15; step += 1) stepOnce(timers);
			expect(seatCount(1)).toBe('1');
			expect(seatCountEl(1).getAttribute('data-low')).toBe('true');
		} finally {
			root.remove();
		}
	});

	test('the max-loss explainer follows the effective stake', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		try {
			createBigTwoClient({ root, random: makeRng(9) });

			// Nothing dearer chosen yet: the board default of 1 is in effect.
			expect(maxLossEl().textContent).toBe(
				'Chips are staked per remaining card. One hand can cost at most 39 chips.',
			);

			// Selecting stake 25 raises the worst-case cost to 975.
			stakeButton(25).click();
			expect(maxLossEl().textContent).toBe(
				'Chips are staked per remaining card. One hand can cost at most 975 chips.',
			);

			// Locking stake 10 at Deal re-renders the explainer from the lock.
			stakeButton(10).click();
			dealButton().click();
			expect(maxLossEl().textContent).toBe(
				'Chips are staked per remaining card. One hand can cost at most 390 chips.',
			);
		} finally {
			root.remove();
		}
	});
});
