import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { winTier, type WinTier, type celebrateWin } from '../celebration/index';
import { getDocumentLocale } from '../i18n/locale';
import { formatChips } from '../i18n/messages/common';
import { canOfferGuestReset, resetGuestBankroll } from '../public-game-session';
import { bindSoundToggle, isSoundMuted, setSoundMuted } from '../sound-preference';
import type { BigTwoSfx, BigTwoSound } from './sound';
import {
	createPublicGameSettlementController,
	type PublicGameSettlementController,
} from '../wallet';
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
	// Restore every captured original; a property the fixture INTRODUCED (no
	// original descriptor existed — e.g. bun's globalThis has no `window`) is
	// deleted outright, so this suite never leaves globals it added behind.
	const restore = (name: string, original: PropertyDescriptor | undefined): void => {
		if (original) Object.defineProperty(globalThis, name, original);
		else delete (globalThis as Record<string, unknown>)[name];
	};
	restore('window', origWindow);
	restore('document', origDocument);
	restore('fetch', origFetch);
	restore('localStorage', origLocalStorage);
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
	const root = document.createElement('div');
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
	// The in-table mute control, mirroring big-two.astro's tc-tools button:
	// painted unmuted, localized labels, hidden until the binder marks it.
	const soundToggle = document.createElement('button');
	soundToggle.type = 'button';
	soundToggle.className = 'tc-icon shed-sound';
	soundToggle.setAttribute('data-sound-toggle', 'big-two');
	soundToggle.setAttribute('data-sound-label-on', 'Sound on');
	soundToggle.setAttribute('data-sound-label-off', 'Sound off');
	soundToggle.setAttribute('aria-pressed', 'true');
	soundToggle.setAttribute('aria-label', 'Sound on');
	header.appendChild(soundToggle);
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

	// Max-loss explainer with the stable hook the client re-renders (SSR text
	// mirrors the real page's default-stake copy).
	const maxLoss = document.createElement('p');
	maxLoss.className = 'shed-max-loss';
	maxLoss.setAttribute('data-max-loss', '');
	maxLoss.textContent = 'Chips are staked per point. Most one hand can cost: 39 chips.';
	root.appendChild(maxLoss);

	// The whole board carries the phase hook: the client hides it outside the
	// selecting phase (render-time toggle).
	stakeRow.setAttribute('data-stakes-board', '');

	// Rival seats 1–3 with counts, turn text and pass bubbles; the human seat
	// 0 (beside the hand) carries a count and the same turn-text mechanism.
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
	const youSeat = document.createElement('section');
	youSeat.setAttribute('data-seat', '0');
	youSeat.setAttribute('data-active', 'false');
	const youCount = document.createElement('span');
	youCount.setAttribute('data-seat-count', '');
	youCount.textContent = '13';
	const youTurn = document.createElement('p');
	youTurn.setAttribute('data-seat-turn', '');
	youSeat.appendChild(youCount);
	youSeat.appendChild(youTurn);
	root.appendChild(youSeat);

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

	// Mirrors the page: the out-of-chips status sits OUTSIDE the phase-hidden
	// stake board, next to the action dock.
	const outOfChips = document.createElement('p');
	outOfChips.id = 'big-two-out-of-chips';
	outOfChips.hidden = true;
	root.appendChild(outOfChips);

	const actions = document.createElement('div');
	actions.className = 'shed-actions';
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

/**
 * The page header's site-wide toggle, outside the game root exactly like the
 * real layout. The test binds it itself — the page binds it through
 * SoundToggle.astro's script.
 */
function addHeaderToggle(): { el: HTMLElement; button: HTMLButtonElement } {
	const el = document.createElement('div');
	const button = document.createElement('button');
	button.type = 'button';
	button.setAttribute('data-sound-toggle', '');
	button.setAttribute('data-sound-label-on', 'Sound on');
	button.setAttribute('data-sound-label-off', 'Sound muted');
	button.setAttribute('aria-pressed', 'true');
	el.appendChild(button);
	document.body.insertBefore(el, document.body.firstChild);
	return { el, button };
}

/**
 * Recording sound player stand-in for the injected `sound` dependency. It
 * models the browser's autoplay policy the way the real synth behaves: an
 * `unlock()` only opens the context when the mute preference is off, and a
 * cue only actually sounds when the preference is off AND the context is
 * unlocked — so every recorded cue carries an `audible` flag
 * (`!muted && unlocked`) instead of being dropped while muted. The ordered
 * `events` trail lets tests assert a cue only sounds after an unlock.
 * `atPlay` samples a caller counter (e.g. rng draws) at the instant each cue
 * fires.
 */
function soundSpy(atPlay?: () => number): {
	player: BigTwoSound;
	plays: BigTwoSfx[];
	audible: boolean[];
	playDraws: number[];
	unlockCount(): number;
	events: Array<BigTwoSfx | 'unlock'>;
} {
	const plays: BigTwoSfx[] = [];
	const audible: boolean[] = [];
	const playDraws: number[] = [];
	const events: Array<BigTwoSfx | 'unlock'> = [];
	let unlocks = 0;
	let unlocked = false;
	return {
		plays,
		audible,
		playDraws,
		events,
		player: {
			play(sfx) {
				plays.push(sfx);
				audible.push(!isSoundMuted() && unlocked);
				if (atPlay) playDraws.push(atPlay());
				events.push(sfx);
			},
			unlock() {
				// A muted unlock returns before touching the context, like the synth.
				if (isSoundMuted()) return;
				unlocked = true;
				unlocks += 1;
				events.push('unlock');
			},
		},
		unlockCount: () => unlocks,
	};
}

/**
 * Celebration stand-in with the real helper's return contract: it classifies
 * through `winTier` ('big'/'huge' for a qualifying win, null otherwise) but
 * renders nothing, so tests count invocations instead of overlay nodes — the
 * real overlay is reused per celebration and would hide duplicates.
 */
function celebrateSpy(): {
	celebrate: typeof celebrateWin;
	calls: Array<Parameters<typeof celebrateWin>[0]>;
	tiers: WinTier[];
} {
	const calls: Array<Parameters<typeof celebrateWin>[0]> = [];
	const tiers: WinTier[] = [];
	return {
		celebrate(input) {
			calls.push(input);
			const tier = winTier(input.win, input.stake, input.multiples);
			if (tier !== null) tiers.push(tier);
			return tier;
		},
		calls,
		tiers,
	};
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

/**
 * Dispatch a real click that bypasses the disabled attribute: happy-dom's
 * `.click()` refuses to dispatch on disabled buttons, and its HTMLButtonElement
 * also drops dispatched MouseEvent clicks on them — a plain Event reaches the
 * handler, so a guard inside it is actually exercised.
 */
function forceClick(element: HTMLElement): void {
	element.dispatchEvent(new happyWindow.Event('click') as unknown as Event);
}

/** Let queued settlement promises resolve before asserting call counts. */
async function flushMicrotasks(): Promise<void> {
	await Promise.resolve();
}

/** Let a fetch/response promise chain settle before asserting a lifecycle refresh. */
async function flushFetch(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Records every fetch call so guest flows can prove zero wallet traffic. */
function installFetch(): { calls: Array<{ url: string }> } {
	const calls: Array<{ url: string }> = [];
	(globalThis as typeof globalThis & { fetch: typeof fetch }).fetch = (async (
		url: string | URL | Request,
	) => {
		const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
		calls.push({ url: urlStr });
		return {
			ok: false,
			status: 404,
			json: async () => ({}),
		} as unknown as Response;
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

function boardEl(): HTMLElement {
	return document.querySelector('[data-stakes-board]') as HTMLElement;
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

function pressedCardIds(): string[] {
	return cardButtons()
		.filter((button) => button.getAttribute('aria-pressed') === 'true')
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
			expect(stakeMirrors()).toEqual(['1 chip / point', '1 chip / point']);
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('a finished hand below the chip floor keeps the out-of-chips status visible', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Selecting with an affordable balance (≥ 39): the status stays hidden
			// while its board is the visible phase UI.
			expect(outOfChipsEl().hidden).toBe(true);
			expect(boardEl().hidden).toBe(false);

			// Seed 2 with an always-passing human at stake 25: Rock wins, the
			// human keeps 13 cards (−39 pts × 25 = −975) → the hand finishes with
			// 25 chips, below the 39-chip floor, in the finished phase where the
			// board is hidden.
			stakeButton(25).click();
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('25 chips');
			expect(outOfChipsEl().hidden).toBe(false);
			// The status must be unmasked: it is no descendant of the phase-hidden
			// board, and the board stays hidden while the status shows.
			// Boolean form: a raw closest() failure would stringify the whole DOM.
			expect(outOfChipsEl().closest('[data-stakes-board]') === null).toBe(true);
			expect(boardEl().hidden).toBe(true);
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

			// Start from a non-empty selection: stale picks must not survive a
			// pass recommendation (Play drops back to disabled, cards deselect).
			// (Seed 2 gives the human the 4♦4♥ pair — the 3♦ sits with the
			// Shark, so these are pickable opening cards.)
			pressCard('4:diamonds');
			pressCard('4:hearts');
			expect(playButton().disabled).toBe(true); // a pair cannot beat a full house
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
			expect(leadSlotStates()).toEqual(['hidden', 'hidden', 'hidden', 'hidden', 'hidden']);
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
						refreshAccountBalance: async () => null,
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

	test('an adopted balance below the chip floor shows the status on the finished hand', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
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
						completeRound: async () => {},
						resetGuestBalance: () => false,
						refreshAccountBalance: async () => null,
					};
				},
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Seed 2 at the pre-selected stake 1 finishes with 961 chips: above
			// the floor, so the finished hand reports nothing.
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(outOfChipsEl().hidden).toBe(true);

			// The controller adopts a sub-floor balance after the settle; the
			// finished hand stays on screen and the status shows unmasked while
			// the board remains phase-hidden.
			adoptHook(10);
			renderHook();
			expect(resultEl().hidden).toBe(false);
			expect(outOfChipsEl().hidden).toBe(false);
			// Boolean form: a raw closest() failure would stringify the whole DOM.
			expect(outOfChipsEl().closest('[data-stakes-board]') === null).toBe(true);
			expect(boardEl().hidden).toBe(true);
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
				'Chips are staked per point. Most one hand can cost: 39 chips.',
			);

			// Selecting stake 25 raises the worst-case cost to 975.
			stakeButton(25).click();
			expect(maxLossEl().textContent).toBe(
				'Chips are staked per point. Most one hand can cost: 975 chips.',
			);

			// Locking stake 10 at Deal re-renders the explainer from the lock.
			stakeButton(10).click();
			dealButton().click();
			expect(maxLossEl().textContent).toBe(
				'Chips are staked per point. Most one hand can cost: 390 chips.',
			);
		} finally {
			root.remove();
		}
	});
});

// ---------------------------------------------------------------------------
// Single settlement per hand (HPA-1064): the finished session must commit and
// render BEFORE `completeRound(netDelta, localBalance)` runs, the call must
// happen exactly once per completed hand and never on abandonment. All of it
// is proven against real seeded hands through an injected recording
// controller — the wallet's own retry/idempotency tests are not duplicated.
// ---------------------------------------------------------------------------
interface CompleteRoundCall {
	netDelta: number;
	localBalance: number;
	/** DOM state at spy entry: proves the finished session committed first. */
	resultHiddenAtEntry: boolean;
	readoutAtEntry: string;
}

interface SettlementSpy {
	createSettlement: (
		options: Parameters<typeof createPublicGameSettlementController>[0],
	) => PublicGameSettlementController;
	/** The captured `options.render` — re-render without a user event. */
	render: () => void;
	/** The captured `options.onAdoptBalance` — adopt an authoritative balance. */
	adopt: (balance: number) => void;
	/** The captured `options.onResetRound` — the recovery reset path. */
	resetRound: () => void;
	/** Every account-balance refresh requested through this controller. */
	refreshAccountBalanceCalls: number[];
	setBlocked: (value: boolean) => void;
}

/**
 * Recording settlement controller with the real shape. Captures the client's
 * adoption/reset hooks, mirrors the real `syncBalance` DOM sync and gates a
 * guest reset on the same balance rule as the real controller.
 */
function installSettlementSpy(
	calls: CompleteRoundCall[],
	options: {
		guestMode?: boolean;
		userId?: string;
		refreshedBalance?: number | null;
		refreshAccountBalance?: () => Promise<number | null>;
		startingBalance?: number;
	} = {},
): SettlementSpy {
	const guestMode = options.guestMode ?? true;
	const userId = options.userId ?? 'anonymous';
	let renderHook: () => void = () => {};
	let adoptHook: (balance: number) => void = () => {};
	let resetHook: () => void = () => {};
	let blocked = false;
	const refreshAccountBalanceCalls: number[] = [];
	const controller: PublicGameSettlementController = {
		isGuestMode: guestMode,
		clientUserId: userId,
		startingBalance: options.startingBalance ?? 1000,
		get isBlocked() {
			return blocked;
		},
		statusMessage: null,
		syncBalance(balance: number) {
			const locale = getDocumentLocale(document);
			const primary = document.getElementById('chip-balance');
			if (primary) primary.textContent = formatChips(balance, locale);
			document.querySelectorAll<HTMLElement>('[data-chip-balance]').forEach((el) => {
				el.textContent = formatChips(balance, locale);
			});
		},
		completeRound: async (netDelta, localBalance) => {
			calls.push({
				netDelta,
				localBalance,
				resultHiddenAtEntry: Boolean(resultEl().hidden),
				readoutAtEntry: readoutEl().textContent ?? '',
			});
		},
		refreshAccountBalance: async () => {
			refreshAccountBalanceCalls.push(1);
			if (options.refreshAccountBalance) return options.refreshAccountBalance();
			return options.refreshedBalance ?? null;
		},
		resetGuestBalance(localBalance: number): boolean {
			if (!guestMode || !canOfferGuestReset(true, localBalance)) return false;
			adoptHook(resetGuestBankroll('big-two', userId));
			return true;
		},
	};
	return {
		createSettlement: (creationOptions) => {
			renderHook = creationOptions.render;
			adoptHook = creationOptions.onAdoptBalance;
			resetHook = creationOptions.onResetRound;
			return controller;
		},
		render: () => renderHook(),
		adopt: (balance) => adoptHook(balance),
		resetRound: () => resetHook(),
		refreshAccountBalanceCalls,
		setBlocked: (value) => {
			blocked = value;
		},
	};
}

/** One hint-following human step: Hint, then commit its play or its pass. */
function followHint(): void {
	hintButton().click();
	if (!playButton().disabled) playButton().click();
	else if (!passButton().disabled) passButton().click();
	else throw new Error(`Hint produced no legal move: ${readoutEl().textContent}`);
}

/** Drive an active hand to the result: the human follows Hint, bots fire. */
function playToResult(timers: ReturnType<typeof createTimers>): void {
	for (let steps = 0; steps < 400; steps += 1) {
		if (!resultEl().hidden) return;
		if (!hintButton().disabled) followHint();
		else timers.advance(450);
	}
	throw new Error('Hand never finished within 400 steps');
}

/**
 * Recorder drive for the lost-cancellation schedule: pass on the human turn,
 * otherwise fire the next captured callback (stale ones no-op via the
 * hand-identity guard; the newest one carries the live hand).
 */
function driveRecorderToResult(recorded: Array<() => void>, cursor: { index: number }): void {
	for (let guard = 0; guard < 300; guard += 1) {
		if (!resultEl().hidden) return;
		if (!passButton().disabled) {
			passButton().click();
			continue;
		}
		recorded[cursor.index]?.();
		cursor.index += 1;
	}
	throw new Error('Hand never finished within 300 recorder steps');
}

describe('createBigTwoClient — single settlement per hand', () => {
	test('a human finish settles exactly once, after the finished session is committed', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(219),
			});

			// Seed 219 at stake 5: following Hint every turn, seat 0 goes out by
			// 29 points → `netDelta = deltas[0] * stake = 145`.
			stakeButton(5).click();
			dealButton().click();
			playToResult(timers);

			// Exactly one call, with the committed result already on screen.
			expect(settlementCalls).toEqual([
				{
					netDelta: 145,
					localBalance: 1145,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);
			expect(resultPart('winner').textContent).toBe('You win the hand!');
			expect(resultPart('delta').textContent).toBe('+145 chips');
			expect(resultPart('balance').textContent).toBe('1,145 chips');
			expect(balanceEl().textContent).toBe('1,145 chips'); // syncBalance ran
			expect(readoutEl().textContent).toBe('Hand complete.');
			expect(newHandButton().hidden).toBe(false);
			expect(guestResetButton().hidden).toBe(true); // 1145 is no reset case
			expect(calls).toEqual([]); // the injected controller made zero requests
		} finally {
			root.remove();
		}
	});

	test('a bot finish settles exactly once, after the finished session is committed', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Seed 2 at stake 1: the human always passes, Rock goes out → −39.
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);

			expect(settlementCalls).toEqual([
				{
					netDelta: -39,
					localBalance: 961,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);
			expect(resultPart('winner').textContent).toBe('Rock wins the hand.');
			expect(resultPart('counts').textContent).toBe('You: 13 · Shark: 1 · Maniac: 2 · Rock: 0');
			expect(resultPart('delta').textContent).toBe('−39 chips');
			expect(resultPart('balance').textContent).toBe('961 chips');
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('a rival finish clears cards pre-selected during a rival turn', () => {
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
			pressCard(visibleCardIds()[0]!);
			expect(pressedCardIds()).toHaveLength(1);

			for (let step = 0; step < 51 && resultEl().hidden; step += 1) {
				if (!passButton().disabled) {
					passButton().click();
					// Passing clears the picker; select again while a rival is acting.
					pressCard(visibleCardIds()[0]!);
				} else {
					timers.advance(450);
				}
			}

			expect(resultEl().hidden).toBe(false);
			expect(pressedCardIds()).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('a rival finish disables the remaining card buttons until the next deal', () => {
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
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			const remaining = cardButtons().filter((button) => !button.hidden);
			expect(remaining).toHaveLength(13);
			for (const button of remaining) expect(button.disabled).toBe(true);

			newHandButton().click();
			dealButton().click();
			for (const button of cardButtons().filter((candidate) => !candidate.hidden)) {
				expect(button.disabled).toBe(false);
			}
		} finally {
			root.remove();
		}
	});

	test('re-renders, repeated clicks and obsolete timers never settle twice', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const recorded: Array<() => void> = [];
		const cursor = { index: 0 };
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: (fn) => {
					recorded.push(fn);
					return recorded.length;
				},
				cancel: () => {
					// Lost cancellations: every captured callback stays invokable,
					// like the obsolete-timer scenario the guard protects.
				},
				random: makeRng(2),
			});

			// Hand 1: Rock goes out at stake 1 — one call.
			dealButton().click();
			driveRecorderToResult(recorded, cursor);
			expect(settlementCalls).toEqual([
				{
					netDelta: -39,
					localBalance: 961,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);

			// Repeated clicks and several re-renders after finish: no second call.
			for (let round = 0; round < 3; round += 1) {
				playButton().click();
				newHandButton().click(); // first click reopens selection, rest no-op
				spy.render();
			}
			expect(settlementCalls).toHaveLength(1);
			expect(resultEl().hidden).toBe(true); // the last New Hand took effect

			// Redeal, then fire EVERY callback captured before it: the obsolete
			// timers must neither disturb the fresh hand nor settle again.
			dealButton().click();
			expect(visibleCardIds()).toHaveLength(13);
			const snapshot = {
				ids: visibleCardIds(),
				counts: [seatCount(1), seatCount(2), seatCount(3)],
				author: leadAuthor(),
				combo: leadCombo(),
				readout: readoutEl().textContent,
			};
			for (let index = 0; index < cursor.index; index += 1) recorded[index]?.();
			expect(visibleCardIds()).toEqual(snapshot.ids);
			expect([seatCount(1), seatCount(2), seatCount(3)]).toEqual(snapshot.counts);
			expect(leadAuthor()).toBe(snapshot.author);
			expect(leadCombo()).toBe(snapshot.combo);
			expect(readoutEl().textContent).toBe(snapshot.readout);
			expect(settlementCalls).toHaveLength(1);

			// Hand 2 completes: exactly one NEW call — one per completed hand.
			driveRecorderToResult(recorded, cursor);
			expect(settlementCalls).toEqual([
				{
					netDelta: -39,
					localBalance: 961,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
				{
					netDelta: -39,
					localBalance: 922,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);
			expect(resultPart('winner').textContent).toBe('Shark wins the hand.');
		} finally {
			root.remove();
		}
	});

	test('an abandoned or re-initialized hand never settles', async () => {
		localStorage.clear();
		installFetch();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const timers = createTimers();
		const rootA = buildBigTwoDOM(1000);
		try {
			createBigTwoClient({
				root: rootA,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Deal and play a few bot turns: an active hand with a live bot
			// timer pending, mid-hand.
			stakeButton(5).click();
			dealButton().click();
			expect(timers.pending()).toBe(1);
			timers.advance(450);
			timers.advance(450);
			expect(resultEl().hidden).toBe(true);
			expect(timers.pending()).toBe(1);
			expect(settlementCalls).toEqual([]);

			// Abandoning the page fires pagehide — the very event the client
			// listens to — and it must cancel the pending bot timer.
			happyWindow.dispatchEvent(new happyWindow.Event('pagehide'));
			expect(timers.pending()).toBe(0);

			// Advance past any surviving schedule and flush microtasks: nothing
			// fires and nothing settles.
			timers.advance(10 * 450);
			await flushMicrotasks();
			expect(settlementCalls).toEqual([]);

			// The page is gone; nothing left behind settles either.
			rootA.remove();
			timers.advance(10 * 450);
			await flushMicrotasks();
			expect(settlementCalls).toEqual([]);

			// Reload-equivalent re-init: a fresh client owes nothing for hand A.
			const rootB = buildBigTwoDOM(1000);
			try {
				const timersB = createTimers();
				createBigTwoClient({
					root: rootB,
					createSettlement: spy.createSettlement,
					schedule: timersB.schedule,
					cancel: timersB.cancel,
					random: makeRng(2),
				});
				stakeButton(5).click();
				dealButton().click();
				for (let step = 0; step < 3; step += 1) stepOnce(timersB);
				expect(resultEl().hidden).toBe(true);
				expect(settlementCalls).toEqual([]);
			} finally {
				rootB.remove();
			}
		} finally {
			rootA.remove();
		}
	});

	test('a blocked controller disables redeal; adopted balances re-validate affordability', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, { guestMode: false, userId: 'user-7' });
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Finish hand 1 at stake 1 (Rock wins): one call.
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(settlementCalls).toHaveLength(1);

			// While the controller is blocked the redeal control is disabled and
			// its handler refuses: the finished hand stays untouched. A disabled
			// button swallows .click(), so dispatch a real click event that
			// bypasses the attribute — otherwise the guard would go untested.
			spy.setBlocked(true);
			spy.render();
			expect(newHandButton().hidden).toBe(false);
			expect(newHandButton().disabled).toBe(true);
			forceClick(newHandButton());
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('winner').textContent).toBe('Rock wins the hand.');
			expect(resultPart('balance').textContent).toBe('961 chips');
			expect(leadAuthor()).toBe('Rock');
			expect(leadCombo()).not.toBe('—');
			expect(visibleCardIds()).toHaveLength(13);
			expect(readoutEl().textContent).toBe('Hand complete.');
			expect(stakeButton(1).disabled).toBe(true); // no stake board revealed
			expect(dealButton().disabled).toBe(true);
			expect(settlementCalls).toHaveLength(1);

			// Unblock, then adopt an authoritative balance: the real controller
			// renders right after adopting, and the finished banner re-renders
			// with the adopted balance; New Hand re-validates affordability. The
			// same direct dispatch now DOES start the new hand, proving the
			// blocked assertions above are discriminating.
			spy.setBlocked(false);
			spy.adopt(100);
			spy.render();
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('100 chips');
			expect(resultPart('delta').textContent).toBe('−39 chips');
			expect(newHandButton().disabled).toBe(false);
			forceClick(newHandButton());
			expect(resultEl().hidden).toBe(true);
			expect(balanceEl().textContent).toBe('100 chips');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			for (const stake of [5, 10, 25] as const) {
				expect(stakeButton(stake).disabled).toBe(true);
				expect(stakeReason(stake).textContent).toBe(`Requires ${39 * stake} chips`);
			}
			expect(outOfChipsEl().hidden).toBe(true);

			// An adopted balance below every stake shows the out-of-chips state.
			spy.adopt(20);
			spy.render();
			expect(balanceEl().textContent).toBe('20 chips');
			for (const stake of STAKES) {
				expect(stakeButton(stake).disabled).toBe(true);
				expect(stakeButton(stake).getAttribute('aria-pressed')).toBe('false');
			}
			expect(outOfChipsEl().hidden).toBe(false);
			expect(dealButton().disabled).toBe(true);
			expect(settlementCalls).toHaveLength(1); // adoption never settles
		} finally {
			root.remove();
		}
	});

	test('a guest reset between hands adopts the default bankroll without settling', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Finish at stake 1: 961 remains, so a guest reset is offered.
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(settlementCalls).toHaveLength(1);
			expect(guestResetButton().hidden).toBe(false);

			guestResetButton().click();
			expect(settlementCalls).toHaveLength(1); // a reset never settles
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('1000');
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(resultEl().hidden).toBe(true);
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(dealButton().disabled).toBe(false);
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('a finished-hand guest reset restores the previous affordable stake', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Seed 2 at stake 25 costs the always-passing human 39 × 25 and
			// finishes at 25 chips; resetting then makes stake 25 affordable again.
			stakeButton(25).click();
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('25 chips');
			expect(guestResetButton().hidden).toBe(false);

			guestResetButton().click();
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(stakeButton(25).getAttribute('aria-pressed')).toBe('true');
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('false');
			expect(dealButton().disabled).toBe(false);
			expect(settlementCalls).toHaveLength(1);
		} finally {
			root.remove();
		}
	});

	test('every deal resets the combo sort — guest reset and recovery reset paths included', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Sorting the opening fan really reorders it (seed 2: rank order
			// starts 4♦, combo order starts 6♠).
			dealButton().click();
			const rankFirst = visibleCardIds()[0];
			sortButton().click();
			expect(sortButton().getAttribute('aria-pressed')).toBe('true');
			expect(visibleCardIds()[0]).not.toBe(rankFirst);

			// Play the hand out, then take the guest-reset path back to stake
			// selection: the sort state may linger while selecting, but the NEXT
			// deal must open unsorted again.
			playToResult(timers);
			expect(resultEl().hidden).toBe(false);
			guestResetButton().click();
			// The reset itself must clear the sort state while selecting — not
			// only the next deal.
			expect(sortButton().getAttribute('aria-pressed')).toBe('false');
			dealButton().click();
			expect(sortButton().getAttribute('aria-pressed')).toBe('false');
			const dealtFirst = visibleCardIds()[0];
			sortButton().click();
			expect(visibleCardIds()[0]).not.toBe(dealtFirst);

			// Same guarantee through the settlement-recovery reset path: go in
			// combo-sorted, finish, reset, deal rank-ordered. The real
			// controller re-renders after onResetRound, so the spy does too.
			playToResult(timers);
			expect(resultEl().hidden).toBe(false);
			spy.resetRound();
			spy.render();
			// Same guarantee while selecting after the recovery reset (X7).
			expect(sortButton().getAttribute('aria-pressed')).toBe('false');
			dealButton().click();
			expect(sortButton().getAttribute('aria-pressed')).toBe('false');
		} finally {
			root.remove();
		}
	});
});

/**
 * Dispatch a gesture on the happy-dom window: its dispatchEvent wants its own
 * Event type, not lib.dom's, so the window-level casts stay in one helper.
 */
function fireGesture(type: string): void {
	happyWindow.dispatchEvent(
		new happyWindow.Event(type) as Parameters<typeof happyWindow.dispatchEvent>[0],
	);
}

/** Fire a page lifecycle event; `persisted` marks a bfcache restore. */
function fireLifecycle(type: 'pagehide' | 'pageshow', persisted = false): void {
	happyWindow.dispatchEvent(
		Object.assign(new happyWindow.Event(type), { persisted }) as Parameters<
			typeof happyWindow.dispatchEvent
		>[0],
	);
}

// ---------------------------------------------------------------------------
// bfcache restore (W8): pagehide tears the bot timer and gesture listeners
// down; a persisted pageshow must re-arm both, and when the restored session
// sits on a bot's turn, schedule exactly one bot turn — never on a human turn.
// ---------------------------------------------------------------------------
describe('createBigTwoClient — bfcache restore', () => {
	test('a persisted guest pageshow between hands reloads the bankroll before the next result persists', () => {
		localStorage.clear();
		localStorage.setItem('big-two-bankroll:anonymous', '20');
		installFetch();
		const root = buildBigTwoDOM(20);
		const timers = createTimers();
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});
			expect(dealButton().disabled).toBe(true);

			localStorage.setItem('big-two-bankroll:anonymous', '1145');
			fireLifecycle('pageshow', true);

			expect(balanceEl().textContent).toBe('1,145 chips');
			expect(stakeButton(25).disabled).toBe(false);
			expect(dealButton().disabled).toBe(false);

			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('1,106 chips');
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('1106');
		} finally {
			root.remove();
		}
	});

	test('a persisted guest pageshow during play reloads the bankroll without replacing the active hand', () => {
		localStorage.clear();
		localStorage.setItem('big-two-bankroll:anonymous', '1000');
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
			const cardsBefore = visibleCardIds();
			expect(cardsBefore).toHaveLength(13);
			expect(stakeMirrors()).toEqual(['1 chip / point', '1 chip / point']);
			pressCard(cardsBefore[0]!);
			expect(pressedCardIds()).toEqual([cardsBefore[0]]);

			fireLifecycle('pagehide');
			localStorage.setItem('big-two-bankroll:anonymous', '961');
			fireLifecycle('pageshow', true);

			expect(balanceEl().textContent).toBe('961 chips');
			expect(visibleCardIds()).toEqual(cardsBefore);
			expect(pressedCardIds()).toEqual([cardsBefore[0]]);
			expect(stakeMirrors()).toEqual(['1 chip / point', '1 chip / point']);
			expect(timers.pending()).toBe(1);

			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('922 chips');
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('922');
		} finally {
			root.remove();
		}
	});

	test('a persisted guest pageshow during a stake-25 hand resumes while covered and returns to selection when uncovered', () => {
		localStorage.clear();
		localStorage.setItem('big-two-bankroll:anonymous', '1000');
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		let seed = makeRng(2);
		try {
			createBigTwoClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: () => seed(),
			});

			stakeButton(25).click();
			dealButton().click();
			const cardsBefore = visibleCardIds();
			expect(cardsBefore).toHaveLength(13);
			pressCard(cardsBefore[0]!);
			expect(timers.pending()).toBe(1);

			// 1,000 chips still covers 39 × 25, so the active hand resumes.
			fireLifecycle('pagehide');
			fireLifecycle('pageshow', true);
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(visibleCardIds()).toEqual(cardsBefore);
			expect(pressedCardIds()).toEqual([cardsBefore[0]]);
			expect(stakeMirrors()).toEqual(['25 chips / point', '25 chips / point']);
			expect(timers.pending()).toBe(1);

			// Another hand leaves 961 chips: the locked stake is no longer
			// covered, so the resumed hand is dropped for stake selection.
			fireLifecycle('pagehide');
			localStorage.setItem('big-two-bankroll:anonymous', '961');
			fireLifecycle('pageshow', true);
			expect(balanceEl().textContent).toBe('961 chips');
			expect(visibleCardIds()).toEqual([]);
			expect(pressedCardIds()).toEqual([]);
			expect(timers.pending()).toBe(0);
			expect(resultEl().hidden).toBe(true);
			expect(boardEl().hidden).toBe(false);
			expect(stakeButton(25).disabled).toBe(true);
			expect(stakeButton(25).getAttribute('aria-pressed')).toBe('false');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(dealButton().disabled).toBe(false);
			expect(guestResetButton().hidden).toBe(false);
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('961');

			// A fresh deal at the affordable stake still settles normally.
			seed = makeRng(2);
			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('922 chips');
			expect(localStorage.getItem('big-two-bankroll:anonymous')).toBe('922');
		} finally {
			root.remove();
		}
	});

	test('a persisted pageshow on a bot turn re-arms gestures and schedules exactly one turn', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			// Seed 2: the Shark holds the 3♦, so the first pending timer is a
			// bot turn.
			dealButton().click();
			expect(timers.pending()).toBe(1);

			// Leaving the page tears the timer and gesture listeners down.
			fireLifecycle('pagehide');
			expect(timers.pending()).toBe(0);
			fireGesture('pointerdown');
			expect(sound.unlockCount()).toBe(0); // listeners are gone

			// Restored from the back/forward cache mid-bot-turn: exactly one
			// new turn — repeated events must not stack timers — and gestures
			// unlock again.
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(1);
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(1);
			fireGesture('pointerdown');
			expect(sound.unlockCount()).toBe(1);

			// The re-armed timer really plays the bot's move.
			timers.advance(450);
			expect(leadAuthor()).toBe('Shark');

			// Restoring on the HUMAN's turn schedules nothing: bots keep their
			// own pacing, human time is unlimited.
			timers.advance(450); // Maniac beats
			timers.advance(450); // Rock passes — human's turn, no timer
			expect(timers.pending()).toBe(0);
			fireLifecycle('pagehide');
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(0);
		} finally {
			root.remove();
		}
	});

	test('a persisted pageshow on stake selection refreshes affordability before re-enabling Deal', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshedBalance: 40,
		});
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			stakeButton(25).click();
			expect(dealButton().disabled).toBe(false);

			fireLifecycle('pageshow', true);
			expect(dealButton().disabled).toBe(true);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(balanceEl().textContent).toBe('40 chips');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			for (const stake of [5, 10, 25]) {
				expect(stakeButton(stake).disabled).toBe(true);
				expect(stakeButton(stake).getAttribute('aria-pressed')).toBe('false');
			}
			expect(outOfChipsEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('a restored finished hand refreshes affordability before redeal', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(79);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshedBalance: 20,
			startingBalance: 79,
		});
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			for (let steps = 0; steps < 400 && resultEl().hidden; steps += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('40 chips');

			fireLifecycle('pageshow', true);
			expect(resultEl().hidden).toBe(false);
			expect(spy.refreshAccountBalanceCalls).toEqual([]);

			newHandButton().click();
			expect(resultEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(true);
			forceClick(dealButton());
			expect(visibleCardIds()).toEqual([]);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(balanceEl().textContent).toBe('20 chips');
			expect(stakeButton(1).disabled).toBe(true);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('false');
			expect(outOfChipsEl().hidden).toBe(false);
			expect(dealButton().disabled).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('a restored finished hand refreshes the recovery-reset balance before redeal', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(79);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshedBalance: 20,
			startingBalance: 79,
		});
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			for (let steps = 0; steps < 400 && resultEl().hidden; steps += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			fireLifecycle('pageshow', true);

			// The real recovery reset first adopts the controller's cached baseline.
			spy.adopt(79);
			spy.resetRound();
			spy.render();
			expect(resultEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(true);
			forceClick(dealButton());
			expect(visibleCardIds()).toEqual([]);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(balanceEl().textContent).toBe('20 chips');
			expect(dealButton().disabled).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('a second restored pageshow queues a fresh balance refresh and ignores the older response', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const refreshResolvers: Array<(balance: number | null) => void> = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshAccountBalance: () =>
				new Promise((resolve) => {
					refreshResolvers.push(resolve);
				}),
		});
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			fireLifecycle('pageshow', true);
			fireLifecycle('pageshow', true);
			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(dealButton().disabled).toBe(true);

			refreshResolvers[0]!(20);
			await flushFetch();
			expect(spy.refreshAccountBalanceCalls).toEqual([1, 1]);
			expect(stakeButton(1).disabled).toBe(false);
			expect(dealButton().disabled).toBe(true);

			refreshResolvers[1]!(40);
			await flushFetch();
			expect(balanceEl().textContent).toBe('40 chips');
			expect(dealButton().disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('a failed stake-selection balance refresh keeps Deal disabled', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, { guestMode: false, userId: 'user-7' });
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			expect(dealButton().disabled).toBe(false);
			fireLifecycle('pageshow', true);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(dealButton().disabled).toBe(true);
			expect(readoutEl().textContent).toBe(
				'Could not refresh your chip balance. Reload the page before dealing.',
			);
		} finally {
			root.remove();
		}
	});

	test('a persisted pageshow during play locks the active stake but refreshes before redeal', async () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshedBalance: 20,
		});
		try {
			createBigTwoClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			stakeButton(1).click();
			dealButton().click();
			fireLifecycle('pagehide');
			fireLifecycle('pageshow', true);

			expect(spy.refreshAccountBalanceCalls).toEqual([]);
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');

			for (let steps = 0; steps < 400 && resultEl().hidden; steps += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			newHandButton().click();
			expect(dealButton().disabled).toBe(true);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(balanceEl().textContent).toBe('20 chips');
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('false');
		} finally {
			root.remove();
		}
	});

	test('a non-persisted pageshow changes nothing', () => {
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
			fireLifecycle('pageshow'); // plain load/rescroll: persisted === false
			expect(timers.pending()).toBe(1);
		} finally {
			root.remove();
		}
	});
});

// ---------------------------------------------------------------------------
// Table sound (HPA-1064): cues ride successful transitions only, the win cue
// yields to the celebration, the in-table mute button binds once and stays in
// sync with the header, and audio unlocks from the first user gesture.
// ---------------------------------------------------------------------------
describe('createBigTwoClient — table sound', () => {
	test('Deal plays exactly one deal cue after the seeded shuffle', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		let draws = 0;
		const seed = makeRng(9);
		const sound = soundSpy(() => draws);
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: () => {
					draws += 1;
					return seed();
				},
			});
			expect(sound.plays).toEqual([]);

			dealButton().click();

			// One cue, after the transition: the fake recorded the rng draw
			// count at the instant `deal` sounded — all 51 shuffle draws (52
			// cards, one Fisher–Yates draw per swap) are consumed before the
			// cue, and the fan is the known seed-9 hand.
			expect(sound.plays).toEqual(['deal']);
			expect(sound.playDraws).toEqual([51]);
			expect(visibleCardIds()).toHaveLength(13);
			expect(visibleCardIds()[0]).toBe('3:diamonds');
		} finally {
			root.remove();
		}
	});

	test('successful plays and passes carry their cues in action order', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			timers.advance(450); // Shark leads a full house
			timers.advance(450); // Maniac beats it
			timers.advance(450); // Rock passes
			expect(leadCombo()).toBe('Full House');
			expect(sound.plays).toEqual(['deal', 'play', 'play', 'pass']);
		} finally {
			root.remove();
		}
	});

	test('a loss plays exactly one lose cue and never a win effect', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(2),
			});

			dealButton().click();
			for (let step = 0; step < 51; step += 1) stepOnce(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('delta').textContent).toBe('−39 chips');
			expect(celebrate.calls).toHaveLength(0);
			expect(sound.plays.filter((sfx) => sfx === 'lose')).toHaveLength(1);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});

	test('an ordinary win plays exactly one win cue without the celebration', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(22),
			});

			// Seed 22, hint-driven at stake 1: seat 0 goes out for 11 points —
			// below the 30-point big tier. Exactly one win effect: the classify
			// call returns null (no tiered celebration) and the cue is the ONLY
			// win effect.
			dealButton().click();
			playToResult(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('delta').textContent).toBe('+11 chips');
			expect(celebrate.calls).toHaveLength(1);
			expect(celebrate.tiers).toEqual([]);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(1);
			expect(sound.plays.filter((sfx) => sfx === 'lose')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});

	test('a qualifying win ships the celebration instead of the ordinary cue', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(73),
			});

			// Seed 73, hint-driven at stake 1: seat 0 goes out for 45 points —
			// a big-tier win whose celebration owns the audio, so the client
			// must not stack the ordinary cue on top. Invocation counts, not
			// overlay nodes: the real overlay is reused per celebration, so a
			// duplicate call would still leave exactly one node.
			dealButton().click();
			playToResult(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('delta').textContent).toBe('+45 chips');
			expect(celebrate.calls).toHaveLength(1);
			expect(celebrate.tiers).toEqual(['big']);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(0);
			expect(sound.plays.filter((sfx) => sfx === 'lose')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});

	test('the table toggle binds once and syncs both ways with the header', () => {
		localStorage.clear();
		installFetch();
		const header = addHeaderToggle();
		const root = buildBigTwoDOM(1000);
		try {
			createBigTwoClient({ root, sound: soundSpy().player, random: makeRng(9) });

			const tableBtn = root.querySelector<HTMLButtonElement>(
				'button[data-sound-toggle="big-two"]',
			)!;
			// Bound exactly once: visible, painted unmuted, labeled.
			expect(tableBtn.getAttribute('data-sound-bound')).toBe('true');
			expect(tableBtn.getAttribute('aria-pressed')).toBe('true');
			expect(tableBtn.getAttribute('aria-label')).toBe('Sound on');

			// The header script's binding, as SoundToggle.astro runs it.
			bindSoundToggle(header.button);

			// Table click mutes BOTH buttons and flips BOTH labels.
			tableBtn.click();
			expect(tableBtn.getAttribute('aria-pressed')).toBe('false');
			expect(header.button.getAttribute('aria-pressed')).toBe('false');
			expect(tableBtn.getAttribute('aria-label')).toBe('Sound off');
			expect(header.button.getAttribute('aria-label')).toBe('Sound muted');
			expect(localStorage.getItem('casino_sound_muted')).toBe('true');

			// Header click unmutes BOTH back (the other direction).
			header.button.click();
			expect(tableBtn.getAttribute('aria-pressed')).toBe('true');
			expect(header.button.getAttribute('aria-pressed')).toBe('true');
			expect(tableBtn.getAttribute('aria-label')).toBe('Sound on');
			expect(header.button.getAttribute('aria-label')).toBe('Sound on');
			expect(localStorage.getItem('casino_sound_muted')).toBe('false');
		} finally {
			header.el.remove();
			root.remove();
		}
	});

	test('audio unlocks from every user gesture', () => {
		localStorage.clear();
		installFetch();
		const root = buildBigTwoDOM(1000);
		const sound = soundSpy();
		try {
			createBigTwoClient({ root, sound: sound.player, random: makeRng(9) });
			expect(sound.unlockCount()).toBe(0);

			fireGesture('pointerdown');
			expect(sound.unlockCount()).toBe(1);
			// The keydown gesture path unlocks too…
			fireGesture('keydown');
			expect(sound.unlockCount()).toBe(2);
			// …and the listeners persist: every later gesture re-unlocks, so a
			// player who mutes mid-session never loses the unlock path.
			fireGesture('pointerdown');
			fireGesture('keydown');
			expect(sound.unlockCount()).toBe(4);
		} finally {
			root.remove();
		}
	});

	test('unmuting via the table toggle makes the very next cue audible', () => {
		localStorage.clear();
		localStorage.setItem('casino_sound_muted', 'true');
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(9),
			});

			// Muted and locked: both gesture types fire, and a muted unlock is
			// a no-op — nothing is recorded, nothing would resume.
			fireGesture('pointerdown');
			fireGesture('keydown');
			expect(sound.unlockCount()).toBe(0);

			// Unmuting through the TABLE toggle runs inside the click gesture,
			// so its callback unlocks right then: exactly one unlock, recorded
			// after the unmute.
			root.querySelector<HTMLButtonElement>('button[data-sound-toggle="big-two"]')!.click();
			expect(sound.unlockCount()).toBe(1);

			// The very next cue arrives with NO further gesture: a programmatic
			// click dispatches no pointerdown/keydown, so the fake would stay
			// locked unless the unmute click itself had opened the context.
			dealButton().click();
			expect(sound.plays).toEqual(['deal']);
			expect(sound.audible).toEqual([true]);
			expect(sound.unlockCount()).toBe(1);
			expect(sound.events.indexOf('unlock')).toBeLessThan(sound.events.indexOf('deal'));
		} finally {
			root.remove();
		}
	});

	test('control: unmuting through the preference alone leaves the next cue locked', () => {
		localStorage.clear();
		localStorage.setItem('casino_sound_muted', 'true');
		installFetch();
		const root = buildBigTwoDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		try {
			createBigTwoClient({
				root,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(9),
			});

			// The same muted, locked start…
			fireGesture('pointerdown');
			fireGesture('keydown');
			expect(sound.unlockCount()).toBe(0);

			// …but the unmute bypasses the bound toggle, so its callback — and
			// with it the only in-gesture unlock — never runs.
			setSoundMuted(false);
			expect(sound.unlockCount()).toBe(0);

			// No gesture follows: the next cue stays locked (inaudible) even
			// though the preference itself is unmuted.
			dealButton().click();
			expect(sound.plays).toEqual(['deal']);
			expect(sound.audible).toEqual([false]);
			expect(sound.unlockCount()).toBe(0);
		} finally {
			root.remove();
		}
	});
});
