import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { WIN_TIER_MULTIPLES, winTier, type WinTier, type celebrateWin } from '../celebration/index';
import { getDocumentLocale } from '../i18n/locale';
import { formatChips } from '../i18n/messages/common';
import { canOfferGuestReset, resetGuestBankroll } from '../public-game-session';
import { bindSoundToggle, isSoundMuted, setSoundMuted } from '../sound-preference';
import type { LandlordSfx, LandlordSound } from './sound';
import {
	createPublicGameSettlementController,
	type PublicGameSettlementController,
} from '../wallet';
import { LANDLORD_DECK, cardStrength } from './rules';
import { createLandlordClient, initLandlordClient, landlordCardId, toSlotCard } from './client';
import { STAKES, multiplierBreakdown } from './table';
import { analyzeTurn, createLandlordHand, viewFor } from './game';
import { suggestAction as suggestHint } from './bots';
import {
	CAPPED_SPRING_DEAL,
	dealRngFor,
	makeRandom,
	simulateClientHand,
	type ClientSimResult,
	type ClientSimStep,
} from './fixtures';
import type { LandlordAction, LandlordCard, LandlordTurnView } from './types';

// ---------------------------------------------------------------------------
// happy-dom globals — a FRESH Window per test (mechanics mirror
// big-two/client.test.ts): every pagehide/pageshow/gesture listener a test's
// client attaches lives on that test's own window, so a client can never
// receive a lifecycle event fired after its fixture is gone.
// ---------------------------------------------------------------------------
const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const origLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let happyWindow: Window;

function installHappyWindow(window: Window): void {
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: window,
	});
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: window.document,
	});
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: window.localStorage,
	});
}

function restoreHappyGlobals(): void {
	// Restore every captured original; a property the fixture INTRODUCED (no
	// original descriptor existed) is deleted outright, so this suite never
	// leaves globals it added behind.
	const restore = (name: string, original: PropertyDescriptor | undefined): void => {
		if (original) Object.defineProperty(globalThis, name, original);
		else delete (globalThis as Record<string, unknown>)[name];
	};
	restore('window', origWindow);
	restore('document', origDocument);
	restore('fetch', origFetch);
	restore('localStorage', origLocalStorage);
}

beforeEach(() => {
	happyWindow = new Window();
	installHappyWindow(happyWindow);
});

afterEach(() => {
	happyWindow.close();
	restoreHappyGlobals();
});

// ---------------------------------------------------------------------------
// DOM fixture helpers (mirror the real page contract in
// fight-the-landlord.astro)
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

function makeSeatSection(seat: number): HTMLElement {
	const section = document.createElement('section');
	section.setAttribute('data-seat', String(seat));
	section.setAttribute('data-active', 'false');
	const count = document.createElement('span');
	count.setAttribute('data-seat-count', '');
	count.textContent = '17';
	const turn = document.createElement('p');
	turn.setAttribute('data-seat-turn', '');
	const bubble = document.createElement('span');
	bubble.setAttribute('data-seat-bubble', '');
	bubble.hidden = true;
	section.appendChild(count);
	section.appendChild(turn);
	section.appendChild(bubble);
	// The badge mirrors the page contract: the webp artwork img + a text
	// label, and the badge itself is a DIRECT child of the seat section —
	// never inside the aria-hidden portrait (finding 4).
	const badge = document.createElement('span');
	badge.setAttribute('data-seat-badge', '');
	badge.hidden = true;
	const art = document.createElement('img');
	art.setAttribute('data-badge-art', '');
	art.alt = '';
	const label = document.createElement('span');
	label.setAttribute('data-badge-label', '');
	badge.appendChild(art);
	badge.appendChild(label);
	section.appendChild(badge);
	return section;
}

function buildLandlordDOM(initialBalance: number): HTMLElement {
	const root = document.createElement('div');
	root.id = 'fight-the-landlord-root';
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
	stakePill.id = 'fight-the-landlord-stake-readout';
	const pillMirror = document.createElement('span');
	pillMirror.setAttribute('data-stake-mirror', '');
	stakePill.appendChild(pillMirror);
	header.appendChild(stakePill);
	const soundToggle = document.createElement('button');
	soundToggle.type = 'button';
	soundToggle.className = 'tc-icon shed-sound';
	soundToggle.setAttribute('data-sound-toggle', 'fight-the-landlord');
	soundToggle.setAttribute('data-sound-label-on', 'Sound on');
	soundToggle.setAttribute('data-sound-label-off', 'Sound off');
	soundToggle.setAttribute('aria-pressed', 'true');
	soundToggle.setAttribute('aria-label', 'Sound on');
	header.appendChild(soundToggle);
	root.appendChild(header);

	// Stake board: three options with stable sibling reason hooks, Deal, and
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
		reason.id = `fight-the-landlord-stake-reason-${stake}`;
		reason.setAttribute('data-stake-reason', String(stake));
		reason.hidden = true;
		option.appendChild(button);
		option.appendChild(reason);
		stakeRow.appendChild(option);
	}
	const dealBtn = document.createElement('button');
	dealBtn.id = 'fight-the-landlord-deal';
	dealBtn.type = 'button';
	dealBtn.textContent = 'Deal';
	stakeRow.appendChild(dealBtn);
	root.appendChild(stakeRow);

	const maxLoss = document.createElement('p');
	maxLoss.className = 'shed-max-loss';
	maxLoss.setAttribute('data-max-loss', '');
	maxLoss.textContent = 'Most one hand can cost: 64 chips.';
	root.appendChild(maxLoss);

	stakeRow.setAttribute('data-stakes-board', '');

	// Rival seats 1–2 with counts, turn text, bubble and badge hooks.
	for (const seat of [1, 2] as const) {
		root.appendChild(makeSeatSection(seat));
	}

	// Centre band: kitty (3 painted slots) · lead (20 painted slots) ·
	// multiplier box.
	const centre = document.createElement('div');
	const kitty = document.createElement('section');
	kitty.id = 'fight-the-landlord-kitty';
	const kittyCards = document.createElement('div');
	kittyCards.id = 'fight-the-landlord-kitty-cards';
	for (let index = 0; index < 3; index += 1) kittyCards.appendChild(makeCardSlot());
	kitty.appendChild(kittyCards);
	centre.appendChild(kitty);

	const lead = document.createElement('div');
	lead.id = 'fight-the-landlord-lead';
	const author = document.createElement('span');
	author.id = 'fight-the-landlord-lead-author';
	author.textContent = '—';
	const combo = document.createElement('span');
	combo.id = 'fight-the-landlord-lead-combo';
	combo.textContent = '—';
	lead.appendChild(author);
	lead.appendChild(combo);
	const leadCards = document.createElement('div');
	leadCards.id = 'fight-the-landlord-lead-cards';
	for (let index = 0; index < 20; index += 1) leadCards.appendChild(makeCardSlot());
	lead.appendChild(leadCards);
	const prompt = document.createElement('p');
	prompt.id = 'fight-the-landlord-lead-prompt';
	prompt.hidden = true;
	lead.appendChild(prompt);
	centre.appendChild(lead);

	const multiplier = document.createElement('section');
	multiplier.id = 'fight-the-landlord-multiplier';
	multiplier.hidden = true;
	const multiplierTotal = document.createElement('span');
	multiplierTotal.id = 'fight-the-landlord-multiplier-total';
	multiplierTotal.setAttribute('data-multiplier-total', '');
	const multiplierChips = document.createElement('p');
	multiplierChips.id = 'fight-the-landlord-multiplier-chips';
	multiplierChips.setAttribute('data-multiplier-chips', '');
	const multiplierCaption = document.createElement('p');
	multiplierCaption.id = 'fight-the-landlord-multiplier-caption';
	multiplierCaption.setAttribute('data-multiplier-caption', '');
	multiplier.appendChild(multiplierTotal);
	multiplier.appendChild(multiplierChips);
	multiplier.appendChild(multiplierCaption);
	centre.appendChild(multiplier);
	root.appendChild(centre);

	const readout = document.createElement('p');
	readout.id = 'fight-the-landlord-readout';
	readout.setAttribute('role', 'status');
	readout.textContent = 'Choose a stake, then deal.';
	root.appendChild(readout);

	const result = document.createElement('div');
	result.id = 'fight-the-landlord-result';
	result.hidden = true;
	for (const suffix of ['winner', 'counts', 'multiplier', 'delta', 'balance']) {
		const span = document.createElement('span');
		span.id = `fight-the-landlord-result-${suffix}`;
		result.appendChild(span);
	}
	root.appendChild(result);

	// The human seat beside the hand.
	root.appendChild(makeSeatSection(0));

	const hand = document.createElement('section');
	hand.id = 'fight-the-landlord-hand';
	for (const rowId of ['fight-the-landlord-hand-top', 'fight-the-landlord-hand-bottom']) {
		const row = document.createElement('div');
		row.id = rowId;
		for (let index = 0; index < 10; index += 1) {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'landlord-card';
			button.setAttribute('data-card-id', '');
			button.setAttribute('aria-pressed', 'false');
			button.hidden = true;
			button.appendChild(makeCardSlot());
			row.appendChild(button);
		}
		hand.appendChild(row);
	}
	root.appendChild(hand);

	const outOfChips = document.createElement('p');
	outOfChips.id = 'fight-the-landlord-out-of-chips';
	outOfChips.hidden = true;
	root.appendChild(outOfChips);

	const actions = document.createElement('div');
	actions.className = 'shed-actions';
	const biddingBar = document.createElement('div');
	biddingBar.id = 'fight-the-landlord-bidding-bar';
	biddingBar.hidden = true;
	const bidPass = document.createElement('button');
	bidPass.id = 'fight-the-landlord-bid-pass';
	bidPass.type = 'button';
	bidPass.disabled = true;
	biddingBar.appendChild(bidPass);
	for (const value of [1, 2, 3]) {
		const bid = document.createElement('button');
		bid.id = `fight-the-landlord-bid-${value}`;
		bid.type = 'button';
		bid.disabled = true;
		biddingBar.appendChild(bid);
	}
	actions.appendChild(biddingBar);
	const biddingCaption = document.createElement('p');
	biddingCaption.id = 'fight-the-landlord-bidding-caption';
	biddingCaption.hidden = true;
	actions.appendChild(biddingCaption);
	const playBar = document.createElement('div');
	playBar.id = 'fight-the-landlord-play-bar';
	for (const id of [
		'fight-the-landlord-pass',
		'fight-the-landlord-hint',
		'fight-the-landlord-play',
		'fight-the-landlord-new-hand',
	]) {
		const button = document.createElement('button');
		button.id = id;
		button.type = 'button';
		button.disabled = id !== 'fight-the-landlord-new-hand';
		if (id === 'fight-the-landlord-new-hand') button.hidden = true;
		playBar.appendChild(button);
	}
	actions.appendChild(playBar);
	root.appendChild(actions);

	const recoveryHost = document.createElement('div');
	recoveryHost.id = 'fight-the-landlord-recovery-host';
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
	phoneNote.className = 'll-phone-note';
	const mirror = document.createElement('span');
	mirror.setAttribute('data-stake-mirror', '');
	phoneNote.appendChild(mirror);
	root.appendChild(phoneNote);

	document.body.appendChild(root);
	return root;
}

/**
 * The page header's site-wide toggle, outside the game root exactly like the
 * real layout. The test binds it itself — the page binds it through the
 * layout's sound script.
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
 * Recording sound player stand-in for the injected `sound` dependency. An
 * `unlock()` only opens the context when the mute preference is off, and a
 * cue only sounds when the preference is off AND the context is unlocked —
 * every recorded cue carries an `audible` flag (`!muted && unlocked`).
 */
function soundSpy(atPlay?: () => number): {
	player: LandlordSound;
	plays: LandlordSfx[];
	audible: boolean[];
	playDraws: number[];
	unlockCount(): number;
	events: Array<LandlordSfx | 'unlock'>;
} {
	const plays: LandlordSfx[] = [];
	const audible: boolean[] = [];
	const playDraws: number[] = [];
	const events: Array<LandlordSfx | 'unlock'> = [];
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
 * renders nothing, so tests count invocations instead of overlay nodes.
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

/** Seeded LCG — the SAME stream the shared fixtures search on, so a found
    seed's deal is reproducible through the client's injected `random`. */
const makeRng = makeRandom;

/** The page's deal LCG — the exact closure the Playwright journey installs
    on the Deal click (advance-then-return, 32-bit imul 1664525). It is a
    DIFFERENT stream from `makeRandom`, so makeRng(5161) deals another hand
    than the e2e seed-L deal; this helper lets a unit test replay the very
    journey the spec pins. */
function pageDealRng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/**
 * Manual fake timers: one entry per armed next-step (a 450 ms bot action or
 * the 1.2 s redeal).
 */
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

/**
 * Dispatch a real click that bypasses the disabled attribute: happy-dom's
 * `.click()` refuses to dispatch on disabled buttons — a plain Event reaches
 * the handler, so a guard inside it is actually exercised.
 */
function forceClick(element: HTMLElement): void {
	element.dispatchEvent(new happyWindow.Event('click') as unknown as Event);
}

/** Let queued settlement promises resolve before asserting call counts. */
async function flushMicrotasks(): Promise<void> {
	await Promise.resolve();
}

/** Let a fetch/response promise chain settle before asserting a refresh. */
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
	return document.getElementById(`fight-the-landlord-stake-reason-${stake}`) as HTMLElement;
}

function dealButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-deal') as HTMLButtonElement;
}

function playButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-play') as HTMLButtonElement;
}

function passButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-pass') as HTMLButtonElement;
}

function hintButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-hint') as HTMLButtonElement;
}

function newHandButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-new-hand') as HTMLButtonElement;
}

function bidButton(value: 1 | 2 | 3): HTMLButtonElement {
	return document.getElementById(`fight-the-landlord-bid-${value}`) as HTMLButtonElement;
}

function bidPassButton(): HTMLButtonElement {
	return document.getElementById('fight-the-landlord-bid-pass') as HTMLButtonElement;
}

function biddingBar(): HTMLElement {
	return document.getElementById('fight-the-landlord-bidding-bar') as HTMLElement;
}

function biddingCaption(): HTMLElement {
	return document.getElementById('fight-the-landlord-bidding-caption') as HTMLElement;
}

function playBar(): HTMLElement {
	return document.getElementById('fight-the-landlord-play-bar') as HTMLElement;
}

function readoutEl(): HTMLElement {
	return document.getElementById('fight-the-landlord-readout') as HTMLElement;
}

function balanceEl(): HTMLElement {
	return document.getElementById('chip-balance') as HTMLElement;
}

function outOfChipsEl(): HTMLElement {
	return document.getElementById('fight-the-landlord-out-of-chips') as HTMLElement;
}

function resultEl(): HTMLElement {
	return document.getElementById('fight-the-landlord-result') as HTMLElement;
}

function resultPart(suffix: string): HTMLElement {
	return document.getElementById(`fight-the-landlord-result-${suffix}`) as HTMLElement;
}

/** The final breakdown line the result banner announces with the outcome. */
function resultMultiplierText(): string {
	return resultPart('multiplier').textContent ?? '';
}

function boardEl(): HTMLElement {
	return document.querySelector('[data-stakes-board]') as HTMLElement;
}

function leadAuthor(): string {
	return document.getElementById('fight-the-landlord-lead-author')!.textContent ?? '';
}

function leadCombo(): string {
	return document.getElementById('fight-the-landlord-lead-combo')!.textContent ?? '';
}

function leadPrompt(): HTMLElement {
	return document.getElementById('fight-the-landlord-lead-prompt') as HTMLElement;
}

function leadCardsEl(): HTMLElement {
	return document.getElementById('fight-the-landlord-lead-cards') as HTMLElement;
}

function leadSlotStates(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-lead-cards .card-slot')].map(
		(slot) => slot.getAttribute('data-slot-state'),
	);
}

function leadLabels(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-lead-cards .card-slot')].map(
		(slot) => slot.getAttribute('aria-label'),
	);
}

function kittySlotStates(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-kitty-cards .card-slot')].map(
		(slot) => slot.getAttribute('data-slot-state'),
	);
}

function kittyLabels(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-kitty-cards .card-slot')].map(
		(slot) => slot.getAttribute('aria-label'),
	);
}

function leadRoles(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-lead-cards .card-slot')].map(
		(slot) => slot.getAttribute('role'),
	);
}

function kittyRoles(): (string | null)[] {
	return [...document.querySelectorAll<Element>('#fight-the-landlord-kitty-cards .card-slot')].map(
		(slot) => slot.getAttribute('role'),
	);
}

function multiplierBox(): HTMLElement {
	return document.getElementById('fight-the-landlord-multiplier') as HTMLElement;
}

function multiplierTotal(): string {
	return document.getElementById('fight-the-landlord-multiplier-total')?.textContent ?? '';
}

function multiplierChips(): string[] {
	return [
		...document.querySelectorAll<HTMLElement>('#fight-the-landlord-multiplier-chips span'),
	].map((chip) => chip.textContent ?? '');
}

function multiplierCaption(): string {
	return document.getElementById('fight-the-landlord-multiplier-caption')?.textContent ?? '';
}

function seatSection(seat: number): HTMLElement {
	return document.querySelector<HTMLElement>(`[data-seat="${seat}"]`)!;
}

function seatCount(seat: number): string {
	return seatSection(seat).querySelector<HTMLElement>('[data-seat-count]')!.textContent ?? '';
}

function seatBubble(seat: number): HTMLElement {
	return seatSection(seat).querySelector<HTMLElement>('[data-seat-bubble]')!;
}

function seatBadge(seat: number): HTMLElement {
	return seatSection(seat).querySelector<HTMLElement>('[data-seat-badge]')!;
}

function seatBadgeArt(seat: number): string {
	return (
		seatBadge(seat).querySelector<HTMLImageElement>('[data-badge-art]')?.getAttribute('src') ?? ''
	);
}

function handRowEl(rowId: string): HTMLElement {
	return document.getElementById(rowId) as HTMLElement;
}

function leadCountAttr(): string {
	return leadCardsEl().getAttribute('data-lead-count') ?? '';
}

function leadCountVar(): string {
	return leadCardsEl().style.getPropertyValue('--ll-lead-count');
}

function leadOverlap(): boolean {
	return leadCardsEl().hasAttribute('data-lead-overlap');
}

function cardButtons(): HTMLButtonElement[] {
	return [
		...document.querySelectorAll<HTMLButtonElement>('#fight-the-landlord-hand .landlord-card'),
	];
}

function handRowIds(rowId: string): string[] {
	return [...document.querySelectorAll<HTMLButtonElement>(`#${rowId} .landlord-card`)]
		.filter((button) => !button.hidden)
		.map((button) => button.dataset.cardId ?? '');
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

/** Press one visible hand card. Throws when no VISIBLE card matches, so a
    silent no-op can never stand in for a real toggle. */
function pressCard(id: string): void {
	const button = cardButtons().find(
		(candidate) => candidate.dataset.cardId === id && !candidate.hidden,
	);
	if (!button) throw new Error(`pressCard: no visible card matches ${id}`);
	button.click();
}

function stakeMirrors(): string[] {
	return [...document.querySelectorAll<HTMLElement>('[data-stake-mirror]')].map(
		(el) => el.textContent ?? '',
	);
}

function guestResetButton(): HTMLButtonElement {
	return document.getElementById('btn-guest-reset') as HTMLButtonElement;
}

// ---------------------------------------------------------------------------
// Scripted-deal drivers: every client test replays the exact deterministic
// trace `simulateClientHand` records for its seed — seat-0 actions through
// the page's controls, rival actions through one 450 ms timer each.
// ---------------------------------------------------------------------------

/** Seat-0 script: bid 3 whenever legal, then follow the Hint policy. */
function hintAfterBid3(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') {
		const analysis = analyzeTurn(view);
		if (analysis.phase !== 'bidding' || !analysis.bids.includes(3)) return null;
		return { type: 'bid', value: 3 };
	}
	if (view.phase !== 'playing' || view.trick.turn !== 0) return null;
	return suggestHint(view, 'hint');
}

/** Seat-0 script: always bid 0 / pass (bot-finish scenarios). */
function alwaysPass(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') return { type: 'bid', value: 0 };
	return view.phase === 'playing' && view.trick.turn === 0 ? { type: 'pass' } : null;
}

/** Seat-0 script: pass the auction, then follow the Hint policy (the farmer
    scenario's search script — bidding 3 here would change seat 0's role). */
function hintAfterBid0(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') return { type: 'bid', value: 0 };
	if (view.phase !== 'playing' || view.trick.turn !== 0) return null;
	return suggestHint(view, 'hint');
}

/**
 * Seat-0 script for the constructed capped-spring deal: bid 3, then lead
 * only unbeatable plays — 2-singles first, then bombs, then the A-high
 * pair-run, the rocket and the pair of 2s — and pass on every follow. Both
 * rivals' policies cannot answer any of these leads, so they pass every
 * trick and the landlord spring lands with each bomb and the rocket
 * doubling.
 */
function springChooser(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') {
		const analysis = analyzeTurn(view);
		if (analysis.phase !== 'bidding' || !analysis.bids.includes(3)) return null;
		return { type: 'bid', value: 3 };
	}
	if (view.phase !== 'playing') return null;
	if (view.trick.lead !== null) return { type: 'pass' };
	const analysis = analyzeTurn(view);
	if (analysis.phase !== 'playing') return null;
	const singles2 = analysis.legal.filter(
		(entry) => entry.combo.category === 'single' && entry.combo.coreRank === 15,
	);
	if (singles2.length > 0) return { type: 'play', cards: singles2[0]!.cards };
	const bombs = analysis.legal.filter((entry) => entry.combo.category === 'bomb');
	if (bombs.length > 0) {
		bombs.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
		return { type: 'play', cards: bombs[0]!.cards };
	}
	const straights = analysis.legal.filter(
		(entry) => entry.combo.category === 'straight' && entry.combo.coreRank === 14,
	);
	straights.sort((a, b) => b.combo.count - a.combo.count);
	if (straights.length > 0) return { type: 'play', cards: straights[0]!.cards };
	const pairRuns = analysis.legal.filter(
		(entry) => entry.combo.category === 'pair-run' && entry.combo.coreRank === 14,
	);
	pairRuns.sort((a, b) => b.combo.count - a.combo.count);
	if (pairRuns.length > 0) return { type: 'play', cards: pairRuns[0]!.cards };
	const rocket = analysis.legal.find((entry) => entry.combo.category === 'rocket');
	if (rocket) return { type: 'play', cards: rocket.cards };
	const pairOf2s = analysis.legal.find(
		(entry) => entry.combo.category === 'pair' && entry.combo.coreRank === 15,
	);
	if (pairOf2s) return { type: 'play', cards: pairOf2s.cards };
	return null;
}

/** Rocket-mid variant of the capped-spring script: bombs, then the A-high
    pair-run, then the ROCKET, and only then the pair of 2s — unlike
    {@link springChooser}, the rocket is not the final play, so a visible
    card remains in hand to toggle after the rocket's transition. */
function rocketMidChooser(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') {
		const analysis = analyzeTurn(view);
		if (analysis.phase !== 'bidding' || !analysis.bids.includes(3)) return null;
		return { type: 'bid', value: 3 };
	}
	if (view.phase !== 'playing') return null;
	if (view.trick.lead !== null) return { type: 'pass' };
	const analysis = analyzeTurn(view);
	if (analysis.phase !== 'playing') return null;
	const bombs = analysis.legal.filter((entry) => entry.combo.category === 'bomb');
	if (bombs.length > 0) {
		bombs.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
		return { type: 'play', cards: bombs[0]!.cards };
	}
	const pairRuns = analysis.legal.filter(
		(entry) => entry.combo.category === 'pair-run' && entry.combo.coreRank === 14,
	);
	pairRuns.sort((a, b) => b.combo.count - a.combo.count);
	if (pairRuns.length > 0) return { type: 'play', cards: pairRuns[0]!.cards };
	const rocket = analysis.legal.find((entry) => entry.combo.category === 'rocket');
	if (rocket) return { type: 'play', cards: rocket.cards };
	const pairOf2s = analysis.legal.find(
		(entry) => entry.combo.category === 'pair' && entry.combo.coreRank === 15,
	);
	if (pairOf2s) return { type: 'play', cards: pairOf2s.cards };
	return null;
}

/** The constructed farmer-capped deal: seat 1 takes the 👑 at bid 3 while
 *  seat 0 holds four quads (3–6) plus a bare 7. Seat 0 passes the auction,
 *  bombs every rival lead, and the bid-3 hand multiplies past the ×32 cap
 *  from seat 0's FARMER view (3 × 2⁵ = 96 → engine cap 32, no role double).
 *  Deck slices follow {@link dealRngFor}: [0,17) seat 0, [17,34) rival,
 *  [34,51) rival, [51,54) kitty. */
const FARMER_CAPPED_DEAL: readonly LandlordCard[] = (() => {
	const atStrength = (strength: number): readonly LandlordCard[] =>
		LANDLORD_DECK.filter((card) => cardStrength(card) === strength);
	const seat0 = [
		...atStrength(3),
		...atStrength(4),
		...atStrength(5),
		...atStrength(6),
		atStrength(7)[0]!,
	];
	// The strongest possible rival hand so the Shark profile bids 3.
	const seat1 = [
		...atStrength(16),
		...atStrength(17),
		...atStrength(15),
		...atStrength(14),
		...atStrength(13),
		...atStrength(12).slice(0, 2),
		atStrength(11)[0]!,
	];
	if (seat0.length !== 17 || seat1.length !== 17) {
		throw new Error('FARMER_CAPPED_DEAL construction broken');
	}
	const used = new Set([...seat0, ...seat1]);
	const rest = LANDLORD_DECK.filter((card) => !used.has(card));
	return Object.freeze([...seat0, ...seat1, ...rest.slice(0, 17), ...rest.slice(17)]);
})();

/** Seat-0 script for {@link FARMER_CAPPED_DEAL}: pass the auction, spend
 *  bombs whenever legal (lowest first), otherwise pass. */
function farmerCappedChooser(view: LandlordTurnView): LandlordAction | null {
	if (view.phase === 'bidding') return { type: 'bid', value: 0 };
	if (view.phase !== 'playing' || view.trick.turn !== 0) return null;
	const analysis = analyzeTurn(view);
	if (analysis.phase !== 'playing') return null;
	const bombs = analysis.legal.filter((entry) => entry.combo.category === 'bomb');
	if (bombs.length > 0) {
		bombs.sort((a, b) => a.combo.coreRank - b.combo.coreRank);
		return { type: 'play', cards: bombs[0]!.cards };
	}
	return { type: 'pass' };
}

/** Replay one recorded step through the page's controls and timers. */
function playSimStep(step: ClientSimStep, timers: ReturnType<typeof createTimers>): void {
	if (step.seat === 0) {
		const action = step.action;
		if (action.type === 'bid') {
			if (action.value === 0) bidPassButton().click();
			else bidButton(action.value).click();
		} else if (action.type === 'pass') {
			passButton().click();
		} else {
			for (const card of action.cards) pressCard(landlordCardId(card));
			playButton().click();
		}
	} else {
		timers.advance(450);
	}
}

/** Replay a whole recorded trace. */
function replaySim(sim: ClientSimResult, timers: ReturnType<typeof createTimers>): void {
	for (const step of sim.steps) playSimStep(step, timers);
}

/** One hint-following human step during trick play: Hint, then commit. */
function followHint(): void {
	hintButton().click();
	if (!playButton().disabled) playButton().click();
	else if (!passButton().disabled) passButton().click();
	else throw new Error(`Hint produced no legal move: ${readoutEl().textContent}`);
}

/** Drive an active hand to the result: bid 3 on your bidding turn, then
    follow Hint, firing bot timers while rivals act. */
function driveHintToResult(timers: ReturnType<typeof createTimers>): void {
	for (let steps = 0; steps < 400; steps += 1) {
		if (resultEl().hidden === false) return;
		if (biddingBar().hidden === false) {
			if (!bidButton(3).disabled) bidButton(3).click();
			else if (!bidPassButton().disabled) bidPassButton().click();
			else timers.advance(450);
			continue;
		}
		if (!hintButton().disabled) followHint();
		else timers.advance(450);
	}
	throw new Error('Hand never finished within 400 steps');
}

/** Recorder drive for the lost-cancellation schedule: bid 0 / pass on the
    human turn, otherwise fire the next captured callback (stale ones no-op
    via the hand-identity guard). */
function driveRecorderToResult(recorded: Array<() => void>, cursor: { index: number }): void {
	for (let guard = 0; guard < 300; guard += 1) {
		if (resultEl().hidden === false) return;
		if (biddingBar().hidden === false) {
			if (!bidPassButton().disabled) bidPassButton().click();
			else {
				recorded[cursor.index]?.();
				cursor.index += 1;
			}
			continue;
		}
		if (!passButton().disabled) {
			passButton().click();
			continue;
		}
		recorded[cursor.index]?.();
		cursor.index += 1;
	}
	throw new Error('Hand never finished within 300 recorder steps');
}

/** Dispatch the lifecycle event the client reads `persisted` from. */
function fireLifecycle(type: 'pagehide' | 'pageshow', persisted = false): void {
	const event = new happyWindow.Event(type, { bubbles: false });
	Object.defineProperty(event, 'persisted', { value: persisted });
	happyWindow.dispatchEvent(event);
}

// ---------------------------------------------------------------------------
// Fixed scenario seeds (deterministic, found through the shared fixtures'
// simulateClientHand searches — each comment states what the seed holds).
// ---------------------------------------------------------------------------
const SEED_BOT_BID = 1; // Shark opens with bid 1, Maniac wins at 2; always-passing seat 0 loses −2 at stake 1
const SEED_BOTH_JOKERS = 2; // seat 0 holds both jokers in its 17-card bidding hand
const SEED_YOUR_TURN = 4; // startingSeat 0: nothing is armed after the deal
const SEED_STRAIGHT12 = 16; // seat 0 bids 3; its 20-card hand holds a 12-card straight

/** Seed 4 (the SEED_YOUR_TURN deal): seat 0 bids 3; its 20-card hand holds
    the 6-card straight 5–10, the first overlap-regime lead count. */
const SEED_SIX_STRAIGHT = 4;
const SIX_STRAIGHT_IDS = [
	'5:hearts',
	'6:clubs',
	'7:diamonds',
	'8:diamonds',
	'9:hearts',
	'10:clubs',
];
const SEED_BOMB_LEAD = 10; // seat 0 bids 3 and holds a K♠ bomb to lead
const SEED_BOMB_VS_ROCKET_HINT = 572; // the Maniac bids 3; a rival bomb is answered by Hint's rocket
const SEED_ALL_PASS = 319; // every seat passes the auction
const SEED_FARMER_WIN = 6; // seat 0 passes, follows Hint, wins as a Farmer for +6 at stake 1
const SEED_LANDLORD_WIN = 8; // seat 0 bids 3, follows Hint, wins for +6 at stake 1 (×30 at stake 5)

/** Seed 16's recorded straight: seat 0 leads it first after the award. */
const STRAIGHT12_IDS = [
	'3:diamonds',
	'4:spades',
	'5:hearts',
	'6:hearts',
	'7:hearts',
	'8:hearts',
	'9:hearts',
	'10:hearts',
	'11:hearts',
	'12:clubs',
	'13:diamonds',
	'14:clubs',
];

/** Seed 10's recorded bomb: seat 0 leads it first after the award. */
const BOMB_IDS = ['13:hearts', '13:diamonds', '13:clubs', '13:spades'];

/** Seed 8025582: seat 0 bids 3 and its 20-card hand is exactly one 20-card
    pair run (5..A), so leading it empties the hand and wins on the spot. */
const SEED_PAIR_RUN = 8025582;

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
			adoptHook(resetGuestBankroll('fight-the-landlord', userId));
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

// ---------------------------------------------------------------------------
// Tests — deterministic hands (seeded rng), guest settlement, zero traffic.
// ---------------------------------------------------------------------------
describe('fight-the-landlord client — card mapping', () => {
	test('toSlotCard gives court-letter ranks and the two joker faces', () => {
		expect(toSlotCard({ rank: 3, suit: 'diamonds' })).toEqual({ rank: '3', suit: 'diamonds' });
		expect(toSlotCard({ rank: 10, suit: 'spades' })).toEqual({ rank: '10', suit: 'spades' });
		expect(toSlotCard({ rank: 11, suit: 'clubs' })).toEqual({ rank: 'J', suit: 'clubs' });
		expect(toSlotCard({ rank: 12, suit: 'hearts' })).toEqual({ rank: 'Q', suit: 'hearts' });
		expect(toSlotCard({ rank: 13, suit: 'diamonds' })).toEqual({ rank: 'K', suit: 'diamonds' });
		expect(toSlotCard({ rank: 14, suit: 'spades' })).toEqual({ rank: 'A', suit: 'spades' });
		expect(toSlotCard({ joker: 'red' })).toEqual({ rank: 'JOKER', suit: 'joker-red' });
		expect(toSlotCard({ joker: 'black' })).toEqual({ rank: 'JOKER', suit: 'joker-black' });
	});

	test('landlordCardId returns distinct ids for all 54 deck cards and throws on junk', () => {
		const ids = LANDLORD_DECK.map(landlordCardId);
		expect(ids).toHaveLength(54);
		expect(new Set(ids).size).toBe(54);
		expect(ids).toContain('joker:red');
		expect(ids).toContain('joker:black');
		expect(() => landlordCardId({ rank: 15 } as unknown as LandlordCard)).toThrow();
		expect(() => landlordCardId({ joker: 'green' } as unknown as LandlordCard)).toThrow();
	});

	test('the client keeps both jokers selected across a re-render', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: dealRngFor(CAPPED_SPRING_DEAL.deck),
			});
			dealButton().click();
			// Seat 0 opens with bid 3: the 20-card hand holds both jokers.
			bidButton(3).click();
			// Both jokers are clicked through the page's card buttons.
			pressCard('joker:red');
			pressCard('joker:black');
			expect(pressedCardIds()).toEqual(['joker:red', 'joker:black']);
			// A client re-render (not a click) re-projects the same selection:
			// both stay pressed, still with their distinct ids.
			spy.render();
			const pressed = cardButtons().filter(
				(button) => button.getAttribute('aria-pressed') === 'true',
			);
			expect(pressed.map((button) => button.dataset.cardId)).toEqual(['joker:red', 'joker:black']);
			expect(new Set(pressed.map((button) => button.dataset.cardId)).size).toBe(2);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — card names', () => {
	test('hand buttons carry localized names; face-down and hidden slots have none', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOTH_JOKERS),
			});
			for (const button of cardButtons()) {
				expect(button.hidden).toBe(true);
				expect(button.dataset.cardId).toBe('');
				expect(button.getAttribute('aria-label')).toBe(null);
			}

			dealButton().click();
			const ids = visibleCardIds();
			expect(ids).toHaveLength(17);
			for (const id of ids) {
				const label = cardLabel(id);
				expect(label).not.toBe(null);
				expect(label).not.toBe('');
			}
			// Seed 2 holds both jokers: the two colors are named distinctly.
			expect(cardLabel('joker:red')).toBe('Red Joker');
			expect(cardLabel('joker:black')).toBe('Black Joker');
			// Hand buttons are native <button>s: the accessible name alone is
			// correct — no presentational role is added for them.
			const jokerButton = cardButtons().find(
				(button) => button.dataset.cardId === 'joker:red' && !button.hidden,
			);
			expect(jokerButton?.tagName).toBe('BUTTON');
			expect(jokerButton?.getAttribute('aria-label')).toBe('Red Joker');
			// The hidden kitty and the empty lead never leak a card name — and
			// no presentational role either (naming a generic div is ignored).
			for (const label of kittyLabels()) expect(label).toBe(null);
			for (const label of leadLabels()) expect(label).toBe(null);
			for (const role of kittyRoles()) expect(role).toBe(null);
			for (const role of leadRoles()) expect(role).toBe(null);
		} finally {
			root.remove();
		}
	});

	test('face-up kitty slots carry localized names; hidden lead slots have none', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_STRAIGHT12),
			});
			dealButton().click();
			bidButton(3).click();
			// Seed 16's kitty (5♥ 5♠ black joker) is face up and named.
			const kitty = kittyLabels();
			expect(kitty.every((label) => label !== null && label !== '')).toBe(true);
			expect(kitty).toContain('Black Joker');
			expect(kitty).toContain('5 of Hearts');
			// The named slots are generic <div>s: each must also carry
			// role="img" or assistive tech ignores the aria-label.
			for (const role of kittyRoles()) expect(role).toBe('img');
			// No play has landed yet: every lead slot is hidden and anonymous.
			for (const label of leadLabels()) expect(label).toBe(null);
			for (const role of leadRoles()) expect(role).toBe(null);
			// One played card puts one face-up lead slot up: role="img" plus
			// the localized name; the unused slots stay anonymous (no label,
			// no role).
			const leadCardId = visibleCardIds()[0]!;
			const playedName = cardLabel(leadCardId);
			expect(playedName).not.toBe(null);
			pressCard(leadCardId);
			playButton().click();
			expect(leadRoles()[0]).toBe('img');
			expect(leadLabels()[0]).toBe(playedName);
			for (const role of leadRoles().slice(1)) expect(role).toBe(null);
			for (const label of leadLabels().slice(1)) expect(label).toBe(null);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — bidding', () => {
	test('enabled bids mirror analyzeTurn; bubbles come from bidHistory; the award swaps the bar', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		const firstBotBid = sim.steps[0]!.action as Extract<LandlordAction, { type: 'bid' }>;
		const yourStep = sim.steps.find((step) => step.seat === 0)!;
		const expectedBids = analyzeTurn(viewFor(yourStep.before, 0));
		expect(expectedBids.phase).toBe('bidding');
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();

			// A rival's bidding turn: no bid is enabled, hand cards are disabled.
			expect(timers.pending()).toBe(1);
			expect(bidPassButton().disabled).toBe(true);
			expect(bidButton(1).disabled).toBe(true);
			expect(bidButton(2).disabled).toBe(true);
			expect(bidButton(3).disabled).toBe(true);
			for (const button of cardButtons().filter((button) => !button.hidden)) {
				expect(button.disabled).toBe(true);
			}

			timers.advance(450);
			// The opener's bubble shows its recorded bid from bidHistory.
			expect(seatBubble(2).hidden).toBe(false);
			expect(seatBubble(2).textContent).toBe(`🔔 ${firstBotBid.value}`);
			// Your turn: exactly the bids above the high bid are enabled.
			const enabled = [0, 1, 2, 3].filter((value) =>
				value === 0 ? !bidPassButton().disabled : !bidButton(value as 1 | 2 | 3).disabled,
			);
			expect(enabled).toEqual([...(expectedBids as { bids: readonly (0 | 1 | 2 | 3)[] }).bids]);

			// Your 3 ends the auction: the bidding bar is replaced by the play bar.
			bidButton(3).click();
			expect(biddingBar().hidden).toBe(true);
			expect(biddingCaption().hidden).toBe(true);
			expect(playBar().hidden).toBe(false);
			// Seat 0 is the Landlord: 20 cards, enabled again.
			expect(visibleCardIds()).toHaveLength(20);
			for (const button of cardButtons().filter((button) => !button.hidden)) {
				expect(button.disabled).toBe(false);
			}
		} finally {
			root.remove();
		}
	});

	test('a forced off-turn numeric bid click returns quietly', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			expect(bidButton(1).disabled).toBe(true);
			const readoutBefore = readoutEl().textContent;

			forceClick(bidButton(1));

			expect(readoutEl().textContent).toBe(readoutBefore);
			expect(seatBubble(2).hidden).toBe(true);
			expect(timers.pending()).toBe(1);
		} finally {
			root.remove();
		}
	});

	test('hand buttons stay disabled during bidding, after an all-pass and at the result', () => {
		localStorage.clear();
		installFetch();
		const timers = createTimers();
		const passSim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;

		const root = buildLandlordDOM(1000);
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();
			replaySim(passSim, timers);
			expect(readoutEl().textContent).toContain('passed');
			for (const button of cardButtons().filter((button) => !button.hidden)) {
				expect(button.disabled).toBe(true);
			}
		} finally {
			root.remove();
		}

		const lossSim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		const rootB = buildLandlordDOM(1000);
		try {
			createLandlordClient({
				root: rootB,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			replaySim(lossSim, timers);
			expect(resultEl().hidden).toBe(false);
			for (const button of cardButtons().filter((button) => !button.hidden)) {
				expect(button.disabled).toBe(true);
			}
		} finally {
			rootB.remove();
		}
	});
});

describe('fight-the-landlord client — kitty and badges', () => {
	test('the kitty is face down before the award and face up after it; badges follow roles', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_STRAIGHT12),
			});
			dealButton().click();
			expect(kittySlotStates()).toEqual(['facedown', 'facedown', 'facedown']);
			for (const seat of [0, 1, 2] as const) expect(seatBadge(seat).hidden).toBe(true);

			// Bid 3 awards the Landlord role: kitty face up, badges on all seats.
			bidButton(3).click();
			expect(kittySlotStates()).toEqual(['card', 'card', 'card']);
			expect(seatBadge(0).hidden).toBe(false);
			expect(seatBadge(0).getAttribute('data-role')).toBe('landlord');
			expect(seatBadge(0).textContent).toContain('Landlord');
			expect(seatBadge(1).hidden).toBe(false);
			expect(seatBadge(1).getAttribute('data-role')).toBe('farmer');
			expect(seatBadge(1).textContent).toContain('Farmer');
			expect(seatBadge(2).hidden).toBe(false);
			expect(seatBadge(2).getAttribute('data-role')).toBe('farmer');
			// The badge shows the specified artwork, not a glyph.
			expect(seatBadgeArt(0)).toContain('badge-landlord.webp');
			expect(seatBadgeArt(1)).toContain('badge-farmer.webp');
			expect(seatBadgeArt(2)).toContain('badge-farmer.webp');
			// Badge and label live OUTSIDE every aria-hidden subtree.
			for (const seat of [0, 1, 2] as const) {
				expect(seatBadge(seat).closest('[aria-hidden="true"]')).toBe(null);
				expect(seatBadge(seat).querySelector('[data-badge-label]')!.textContent).not.toBe('');
			}
		} finally {
			root.remove();
		}
	});

	test('badges and the face-up kitty persist through the result', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_LANDLORD_WIN, hintAfterBid3)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_LANDLORD_WIN),
			});
			dealButton().click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);
			expect(kittySlotStates().every((state) => state === 'card')).toBe(true);
			expect(seatBadge(0).getAttribute('data-role')).toBe('landlord');
			expect(seatBadge(1).getAttribute('data-role')).toBe('farmer');
			expect(seatBadge(2).getAttribute('data-role')).toBe('farmer');
		} finally {
			root.remove();
		}
	});

	test('an all-passed deal shows no badges and keeps the kitty face down', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();
			replaySim(sim, timers);
			expect(readoutEl().textContent).toContain('passed');
			for (const seat of [0, 1, 2] as const) expect(seatBadge(seat).hidden).toBe(true);
			expect(kittySlotStates()).toEqual(['facedown', 'facedown', 'facedown']);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — constructed capped-spring deal', () => {
	test('dealRngFor makes the real engine deal exactly the constructed hands, kitty and seat', () => {
		const dealt = createLandlordHand(dealRngFor(CAPPED_SPRING_DEAL.deck));
		expect(dealt.startingSeat).toBe(0);
		expect(dealt.hands).toEqual(CAPPED_SPRING_DEAL.hands);
		expect(dealt.kitty).toEqual(CAPPED_SPRING_DEAL.kitty);
	});
});

describe('fight-the-landlord client — multiplier box', () => {
	test('bidding caption and chips appear with the first positive bid', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			// Hidden before the first positive bid.
			expect(multiplierBox().hidden).toBe(true);
			timers.advance(450);
			// A positive bid exists: the box shows the bid chip and caption.
			expect(multiplierBox().hidden).toBe(false);
			expect(multiplierTotal()).toBe('×1');
			expect(multiplierChips()).toEqual(['🔔 1']);
			expect(multiplierCaption()).toBe('bid × bombs · the Landlord pays or collects double');
		} finally {
			root.remove();
		}
	});

	test('Landlord and Farmer captions follow your role', () => {
		localStorage.clear();
		installFetch();
		const timers = createTimers();

		// Landlord role: 👑 chip, total = winning bid × 2.
		const landlordRoot = buildLandlordDOM(1000);
		try {
			createLandlordClient({
				root: landlordRoot,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_LANDLORD_WIN),
			});
			dealButton().click();
			// Wait out any rival bidding turns before raising to 3.
			for (let waits = 0; waits < 4 && bidButton(3).disabled; waits += 1) timers.advance(450);
			bidButton(3).click();
			expect(multiplierTotal()).toBe('×6');
			expect(multiplierChips()).toEqual(['🔔 3', '👑 ×2']);
			expect(multiplierCaption()).toBe(
				'bid × bombs × Landlord (pays or collects from both Farmers)',
			);
		} finally {
			landlordRoot.remove();
		}

		// Farmer role at the result: the same total without the 👑 chip.
		const farmerRoot = buildLandlordDOM(1000);
		const farmerSim = simulateClientHand(SEED_FARMER_WIN, hintAfterBid0)!;
		try {
			createLandlordClient({
				root: farmerRoot,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_FARMER_WIN),
			});
			dealButton().click();
			replaySim(farmerSim, timers);
			expect(resultEl().hidden).toBe(false);
			expect(multiplierBox().hidden).toBe(false);
			expect(multiplierChips()).not.toContain('👑 ×2');
			expect(multiplierCaption()).toBe('bid × bombs (you pay or collect from the Landlord)');
		} finally {
			farmerRoot.remove();
		}
	});

	test('the rendered capped-spring result shows ×64 with the cap caption', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		const sim = simulateClientHand(dealRngFor(CAPPED_SPRING_DEAL.deck), springChooser)!;
		const result = sim.hand.phase === 'result' ? sim.hand.result : null;
		expect(result).not.toBe(null);
		expect(result!.landlordSeat).toBe(0);
		expect(result!.springKind).toBe('spring');
		expect(result!.finalMultiplier).toBe(32);
		const bombFactor = 2 ** result!.bombCount;
		try {
			createLandlordClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: dealRngFor(CAPPED_SPRING_DEAL.deck),
			});
			dealButton().click();
			bidButton(3).click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);
			// seat 0 wins the capped spring: deltas[0] = +2 × 32.
			expect(resultPart('delta').textContent).toBe('+64 chips');
			// The banner itself carries the final breakdown (spec Result),
			// including the cap notice.
			expect(resultMultiplierText()).toBe(
				`×64 · 🔔 3 · 💣 ×${bombFactor} · 👑 ×2 · 🌸 ×2 · Hand capped at ×32`,
			);
			expect(multiplierBox().hidden).toBe(false);
			expect(multiplierTotal()).toBe('×64');
			expect(multiplierChips()).toEqual(['🔔 3', `💣 ×${bombFactor}`, '👑 ×2', '🌸 ×2']);
			expect(multiplierCaption()).toBe('Hand capped at ×32 · Landlord ×2');
			// The rocket and bombs played their own cues along the way.
			expect(sound.plays).toContain('rocket');
			expect(sound.plays).toContain('bomb');
			// +64 at stake 1 clears the huge points tier (≥60): the celebration
			// owns the audio, so no ordinary win cue stacks on top.
			expect(celebrate.calls).toEqual([
				{ win: 64, stake: 1, multiples: WIN_TIER_MULTIPLES.points },
			]);
			expect(celebrate.tiers).toEqual(['huge']);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});

	test('the seed-5161 guest Landlord journey pins the uncapped ×24 result breakdown', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		// The same deal and policy as the Playwright seed-L journey: the page's
		// deal LCG, seat 0 raises to 3, then follows Hint.
		const sim = simulateClientHand(pageDealRng(5161), hintAfterBid3)!;
		const result = sim.hand.phase === 'result' ? sim.hand.result : null;
		expect(result).not.toBe(null);
		expect(result!.landlordSeat).toBe(0);
		expect(result!.winningBid).toBe(3);
		expect(result!.bombCount).toBe(2);
		expect(result!.springKind).toBe('none');
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: pageDealRng(5161),
			});
			stakeButton(5).click();
			dealButton().click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);
			// The Landlord win pays deltas[0] × stake = 24 × 5.
			expect(resultPart('winner').textContent).toBe('The Landlord wins the hand! You win!');
			expect(resultPart('delta').textContent).toBe('+120 chips');
			// The banner itself carries the final breakdown (spec Result): bid 3,
			// two bomb-likes (the Maniac's bomb answered by your rocket), the
			// Landlord double — ×24, under the cap, no spring chip.
			expect(resultMultiplierText()).toBe('×24 · 🔔 3 · 💣 ×4 · 👑 ×2');
			expect(multiplierBox().hidden).toBe(false);
			expect(multiplierTotal()).toBe('×24');
			expect(multiplierChips()).toEqual(['🔔 3', '💣 ×4', '👑 ×2']);
			expect(multiplierCaption()).toBe(
				'bid × bombs × Landlord (pays or collects from both Farmers)',
			);
			// The result view's breakdown projection mirrors the banner exactly.
			expect(multiplierBreakdown(viewFor(sim.hand, 0) as LandlordTurnView)).toEqual({
				total: 24,
				bid: 3,
				bombFactor: 4,
				landlordFactor: 2,
				springFactor: 1,
				capped: false,
			});
		} finally {
			root.remove();
		}
	});

	test('a Farmer capped run keeps the cap caption without a ×1 role tail', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(dealRngFor(FARMER_CAPPED_DEAL), farmerCappedChooser)!;
		const result = sim.hand.phase === 'result' ? sim.hand.result : null;
		expect(result).not.toBe(null);
		expect(result!.landlordSeat).toBe(1);
		expect(result!.winningBid).toBe(3);
		// bid × bombs crosses the engine cap from seat 0's farmer view.
		expect(result!.winningBid * 2 ** result!.bombCount).toBeGreaterThan(32);
		expect(result!.finalMultiplier).toBe(32);
		const bombFactor = 2 ** result!.bombCount;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: dealRngFor(FARMER_CAPPED_DEAL),
			});
			dealButton().click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);
			// Farmer view: the engine cap with NO 👑 role double.
			expect(multiplierBox().hidden).toBe(false);
			expect(multiplierTotal()).toBe('×32');
			expect(multiplierChips()).toEqual(['🔔 3', `💣 ×${bombFactor}`]);
			// The capped caption drops the meaningless "Farmer ×1" tail and
			// reads like the normal Farmer caption after the cap notice.
			expect(multiplierCaption()).toBe(
				'Hand capped at ×32 · bid × bombs (you pay or collect from the Landlord)',
			);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — lead band', () => {
	test('a 12-card straight shows exactly 12 visible slots', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_STRAIGHT12),
			});
			dealButton().click();
			// 17 bidding cards: both rows show (7 cards in the bottom row).
			expect(handRowEl('fight-the-landlord-hand-bottom').hidden).toBe(false);
			// No lead yet: the count hook reads 0, gaps stay side by side.
			expect(leadCountAttr()).toBe('0');
			expect(leadCountVar()).toBe('0');
			expect(leadOverlap()).toBe(false);
			bidButton(3).click();
			// 20 cards after the award: the bottom row still shows.
			expect(handRowEl('fight-the-landlord-hand-bottom').hidden).toBe(false);
			for (const id of STRAIGHT12_IDS) pressCard(id);
			expect(pressedCardIds()).toEqual([...STRAIGHT12_IDS].reverse());
			playButton().click();
			const states = leadSlotStates();
			expect(states.filter((state) => state === 'card')).toHaveLength(12);
			expect(states.filter((state) => state === 'hidden')).toHaveLength(8);
			// The client writes the visible lead count for the CSS overlap step
			// and switches the band to the overlap regime.
			expect(leadCountAttr()).toBe('12');
			expect(leadCountVar()).toBe('12');
			expect(leadOverlap()).toBe(true);
			// 8 cards remain: the bottom row is hidden at 10 cards or fewer.
			expect(handRowEl('fight-the-landlord-hand-bottom').hidden).toBe(true);
			// Face-up lead slots carry the same localized names as hand buttons;
			// the eight unused slots stay anonymous.
			const labels = leadLabels();
			expect(labels.filter((label) => label !== null && label !== '')).toHaveLength(12);
			expect(labels[0]).toBe('3 of Diamonds');
			expect(leadAuthor()).toBe('You');
			expect(leadCombo()).toBe('Straight');
		} finally {
			root.remove();
		}
	});

	test('a 20-card pair run fills the whole band', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_PAIR_RUN),
			});
			dealButton().click();
			bidButton(3).click();
			// The whole 20-card hand is one pair run: select everything and lead.
			const ids = visibleCardIds();
			expect(ids).toHaveLength(20);
			for (const id of ids) pressCard(id);
			playButton().click();
			const states = leadSlotStates();
			expect(states.filter((state) => state === 'card')).toHaveLength(20);
			expect(states.filter((state) => state === 'hidden')).toHaveLength(0);
			expect(leadCombo()).toBe('Pair Run');
			// A 20-card play pins the widest overlap step input; the emptied hand
			// hides the bottom row.
			expect(leadCountAttr()).toBe('20');
			expect(leadCountVar()).toBe('20');
			expect(leadOverlap()).toBe(true);
			expect(handRowEl('fight-the-landlord-hand-bottom').hidden).toBe(true);
		} finally {
			root.remove();
		}
	});

	test('a 6-card straight flips the band to the overlap regime (R13 boundary)', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_SIX_STRAIGHT),
			});
			dealButton().click();
			bidButton(3).click();
			for (const id of SIX_STRAIGHT_IDS) pressCard(id);
			playButton().click();
			const states = leadSlotStates();
			expect(states.filter((state) => state === 'card')).toHaveLength(6);
			expect(states.filter((state) => state === 'hidden')).toHaveLength(14);
			// Exactly the hook contract the CSS consumes: six is the first count
			// that switches every gap to the band-width-derived overlap step
			// (with the 4 px step floor), five and under stay at 8 px gaps.
			expect(leadCountAttr()).toBe('6');
			expect(leadCountVar()).toBe('6');
			expect(leadOverlap()).toBe(true);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — hand and actions', () => {
	test('strongest-first order across both rows; Hint selects without playing', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_YOUR_TURN),
			});
			dealButton().click();
			// Seed 4 opens on YOUR bidding turn: no timer armed, bid enabled.
			expect(timers.pending()).toBe(0);
			expect(bidButton(3).disabled).toBe(false);
			bidButton(3).click();

			const topRow = handRowIds('fight-the-landlord-hand-top');
			const bottomRow = handRowIds('fight-the-landlord-hand-bottom');
			const all = [...topRow, ...bottomRow];
			expect(all).toHaveLength(20);
			const strengths = all.map((id) => {
				const card = LANDLORD_DECK.find((candidate) => landlordCardId(candidate) === id)!;
				return cardStrength(card);
			});
			const sorted = [...strengths].sort((a, b) => b - a);
			expect(strengths).toEqual(sorted);
			// Ten per row, strongest row on top.
			expect(topRow).toHaveLength(10);
			expect(bottomRow).toHaveLength(10);

			// Hint selects its suggestion; nothing is committed.
			hintButton().click();
			const pressed = pressedCardIds();
			expect(pressed.length).toBeGreaterThan(0);
			expect(leadSlotStates().every((state) => state !== 'card')).toBe(true);
			expect(pressedCardIds()).toEqual(pressed);
		} finally {
			root.remove();
		}
	});

	test('Pass is disabled on your lead; invalid selections explain themselves; picks clear after actions', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_STRAIGHT12),
			});
			dealButton().click();
			bidButton(3).click();

			// A nonsense two-card selection is rejected in the readout.
			const ids = visibleCardIds();
			pressCard(ids[0]!);
			pressCard(ids[1]!);
			playButton().click();
			expect(readoutEl().textContent).toBe('That card combination is not a legal combo.');

			// Play the recorded straight: the pick clears, both rivals pass the
			// unbeatable lead, and the trick clears back to your lead — where
			// Pass must stay disabled.
			for (const id of pressedCardIds()) pressCard(id);
			for (const id of STRAIGHT12_IDS) pressCard(id);
			playButton().click();
			expect(pressedCardIds()).toEqual([]);
			timers.advance(450);
			timers.advance(450);
			// Both rivals passed: the trick cleared, the lead emptied and the
			// prompt hands the lead back to you, where Pass cannot apply.
			expect(leadSlotStates().every((state) => state !== 'card')).toBe(true);
			expect(leadAuthor()).toBe('—');
			expect(leadPrompt().hidden).toBe(false);
			expect(passButton().disabled).toBe(true);

			// A hint pick is cleared again after committing a play or pass.
			followHint();
			expect(pressedCardIds()).toEqual([]);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — scheduling', () => {
	test('one timer per bot turn in both phases, none on your turn, and a 1.2 s redeal after an all-pass', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();

			// Exactly one armed timer per rival bidding turn; your own turn arms
			// nothing (seed 319's auction may not even reach seat 0).
			for (const step of sim.steps) {
				if (step.seat === 0) {
					expect(timers.pending()).toBe(0);
					playSimStep(step, timers);
				} else {
					expect(timers.pending()).toBe(1);
					playSimStep(step, timers);
				}
			}
			// The all-passed pause arms exactly one 1200 ms redeal.
			expect(timers.pending()).toBe(1);
			timers.advance(450);
			expect(timers.pending()).toBe(1);
			const cardsBeforeRedeal = visibleCardIds();
			timers.advance(750);
			// The redeal replaced the hand at the same locked stake.
			expect(timers.pending()).toBeLessThanOrEqual(1);
			expect(visibleCardIds()).not.toEqual(cardsBeforeRedeal);
			expect(stakeMirrors()[0]).not.toBe('—');
		} finally {
			root.remove();
		}
	});

	test('a fired bot timer leaves no stale handle for pagehide to cancel', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const cancelCalls: unknown[] = [];
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: (handle) => {
					cancelCalls.push(handle);
					timers.cancel(handle);
				},
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			timers.advance(450); // seat 2 bids; your bidding turn arms nothing
			expect(timers.pending()).toBe(0);

			const cancelCountBefore = cancelCalls.length;
			fireLifecycle('pagehide');
			expect(cancelCalls).toHaveLength(cancelCountBefore);
		} finally {
			root.remove();
		}
	});

	test('a fired all-pass redeal timer leaves no stale handle for pagehide to cancel', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const cancelCalls: unknown[] = [];
		const passSim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		const baseRandom = makeRng(SEED_ALL_PASS);
		let draws = 0;
		// Each deal consumes 53 shuffle draws and one seat draw. Force every seat
		// draw to seat 0 so the redeal arms no bot timer after the pause.
		const random = () => {
			draws += 1;
			return draws % 54 === 0 ? 0 : baseRandom();
		};
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: (handle) => {
					cancelCalls.push(handle);
					timers.cancel(handle);
				},
				random,
			});
			dealButton().click();
			replaySim(passSim, timers);
			expect(readoutEl().textContent).toContain('passed');
			timers.advance(1200);
			expect(readoutEl().textContent).not.toContain('passed');
			expect(timers.pending()).toBe(0);

			const cancelCountBefore = cancelCalls.length;
			fireLifecycle('pagehide');
			expect(cancelCalls).toHaveLength(cancelCountBefore);
		} finally {
			root.remove();
		}
	});

	test('a stale callback after a redeal or New Hand does nothing; timers clear on finish and pagehide', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const passSim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			replaySim(passSim, timers);
			expect(resultEl().hidden).toBe(false);
			// Finished: nothing pending.
			expect(timers.pending()).toBe(0);
			newHandButton().click();
			expect(timers.pending()).toBe(0);
			// A stale callback after the New Hand does nothing (no hand active).
			timers.advance(10 * 1200);
			expect(resultEl().hidden).toBe(true);
			expect(boardEl().hidden).toBe(false);

			// pagehide tears the pending timer down. The fresh deal may open on
			// your bidding turn (nothing armed) — pass once to arm a rival's.
			dealButton().click();
			if (timers.pending() === 0) bidPassButton().click();
			expect(timers.pending()).toBe(1);
			fireLifecycle('pagehide');
			expect(timers.pending()).toBe(0);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — back/forward cache', () => {
	test('a persisted pageshow re-arms exactly one timer on a bot bidding turn', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			expect(timers.pending()).toBe(1);

			fireLifecycle('pagehide');
			expect(timers.pending()).toBe(0);
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(1);
			// Repeated persisted pageshows must not stack timers.
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(1);
			// The re-armed timer really plays the bot's bid.
			timers.advance(450);
			expect(seatBubble(2).hidden).toBe(false);
			expect(sim.steps[0]!.seat).not.toBe(0);

			// On YOUR bidding turn a restore schedules nothing.
			expect(bidButton(3).disabled).toBe(false);
			expect(timers.pending()).toBe(0);
			fireLifecycle('pagehide');
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(0);
		} finally {
			root.remove();
		}
	});

	test('a persisted pageshow during the all-pass pause redeals', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const passSim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();
			replaySim(passSim, timers);
			expect(readoutEl().textContent).toContain('passed');
			expect(timers.pending()).toBe(1);
			fireLifecycle('pagehide');
			expect(timers.pending()).toBe(0);
			fireLifecycle('pageshow', true);
			expect(timers.pending()).toBe(1);
			timers.advance(1200);
			expect(readoutEl().textContent).not.toContain('passed');
		} finally {
			root.remove();
		}
	});

	test('a guest bankroll that no longer covers the stake drops a bidding hand back to selection', () => {
		localStorage.clear();
		localStorage.setItem('fight-the-landlord-bankroll:anonymous', '1000');
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});
			dealButton().click();
			expect(visibleCardIds()).toHaveLength(17);

			fireLifecycle('pagehide');
			localStorage.setItem('fight-the-landlord-bankroll:anonymous', '63');
			fireLifecycle('pageshow', true);
			// 63 chips cannot cover 64 × 1: the hand is dropped, not resumed.
			expect(boardEl().hidden).toBe(false);
			expect(visibleCardIds()).toEqual([]);
			expect(timers.pending()).toBe(0);
			expect(stakeButton(1).disabled).toBe(true);
			expect(outOfChipsEl().hidden).toBe(false);
			expect(balanceEl().textContent).toBe('63 chips');
		} finally {
			root.remove();
		}
	});

	test('a guest bankroll that no longer covers the stake drops an all-passed pause back to selection', () => {
		localStorage.clear();
		localStorage.setItem('fight-the-landlord-bankroll:anonymous', '1000');
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const passSim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();
			replaySim(passSim, timers);
			expect(readoutEl().textContent).toContain('passed');
			expect(timers.pending()).toBe(1);

			fireLifecycle('pagehide');
			localStorage.setItem('fight-the-landlord-bankroll:anonymous', '63');
			fireLifecycle('pageshow', true);
			// 63 chips cannot cover 64 × 1: the paused all-passed deal is dropped
			// to stake selection instead of resuming into a balance below zero.
			expect(boardEl().hidden).toBe(false);
			expect(visibleCardIds()).toEqual([]);
			expect(timers.pending()).toBe(0);
			// Advancing past the redeal delay fires nothing: no redeal ever
			// happens, the readout stays on the selection prompt.
			timers.advance(1200);
			expect(boardEl().hidden).toBe(false);
			expect(readoutEl().textContent).toBe('Choose a stake, then deal.');
			expect(balanceEl().textContent).toBe('63 chips');
		} finally {
			root.remove();
		}
	});

	test("a removed fixture client never hears the next window's lifecycle events", () => {
		localStorage.clear();
		// Spy deps for every observable reaction: schedule/cancel (timers),
		// completeRound (settlement), sound and celebrate. The scheduler RECORDS
		// every call (count + delay), so a stale re-arm can never hide behind
		// `pending()` alone.
		const timers = createTimers();
		const scheduleCalls: Array<{ fn: () => void; delay: number }> = [];
		const cancelCalls: unknown[] = [];
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const root = buildLandlordDOM(1000);
		createLandlordClient({
			root,
			createSettlement: spy.createSettlement,
			sound: sound.player,
			celebrate: celebrate.celebrate,
			schedule: (fn, delay) => {
				scheduleCalls.push({ fn, delay });
				return timers.schedule(fn, delay);
			},
			cancel: (handle) => {
				cancelCalls.push(handle);
				timers.cancel(handle);
			},
			random: makeRng(SEED_BOT_BID),
		});
		// Baseline: the selection phase armed no timer.
		expect(timers.pending()).toBe(0);
		// Drive into an ACTIVE hand sitting on a bot's turn: exactly one armed
		// 450 ms timer. This is the maximally reactive state — a reachable
		// stale pagehide must record a cancel (and drop `pending()` to 0), a
		// reachable stale persisted pageshow must re-arm exactly one 450 ms
		// timer (`scheduleNextStep`'s `botTimer === null` guard).
		dealButton().click();
		timers.advance(450); // seat 2 bids; your bidding turn arms nothing
		bidPassButton().click(); // you pass; seat 1's answer is armed
		expect(timers.pending()).toBe(1);
		expect(scheduleCalls).toHaveLength(2);
		expect(scheduleCalls.at(-1)!.delay).toBe(450);
		const scheduleCountBefore = scheduleCalls.length;
		const cancelCountBefore = cancelCalls.length;
		const soundCountBefore = sound.plays.length;

		// Remove the fixture root — and NOTHING else: no dispose, no listener
		// teardown. The client's lifecycle listeners would still fire on its
		// own window; the harness pairs the fixture's death with its window's.
		root.remove();
		const innerHTMLBefore = root.innerHTML;

		// Install the fresh CURRENT window (exactly the between-test harness
		// step), then fire BOTH lifecycle events there: the stale client's
		// listeners live on the closed window and must never hear them.
		happyWindow.close();
		happyWindow = new Window();
		installHappyWindow(happyWindow);
		fireLifecycle('pagehide');
		expect(cancelCalls).toHaveLength(cancelCountBefore);
		expect(scheduleCalls).toHaveLength(scheduleCountBefore);
		// The armed timer SURVIVES: the stale client never heard the pagehide.
		// (It is left pending on purpose — advancing it would let the orphaned
		// client play headlessly, because its hand-identity guard still passes.)
		expect(timers.pending()).toBe(1);
		expect(root.innerHTML).toBe(innerHTMLBefore);

		fireLifecycle('pageshow', true);
		// A live client restored onto this active bot turn would have re-armed
		// exactly one 450 ms timer; a stale one must not even record a call.
		expect(scheduleCalls).toHaveLength(scheduleCountBefore);
		expect(cancelCalls).toHaveLength(cancelCountBefore);
		expect(timers.pending()).toBe(1);
		expect(spy.refreshAccountBalanceCalls).toEqual([]);
		expect(settlementCalls).toEqual([]);
		expect(celebrate.calls).toEqual([]);
		expect(sound.plays).toHaveLength(soundCountBefore);
		// The removed root was never re-rendered.
		expect(root.innerHTML).toBe(innerHTMLBefore);
	});

	test("a removed signed-in fixture client never refreshes the account on the next window's pageshow", async () => {
		localStorage.clear();
		// Signed-in variant with real teeth: the stale client sits in stake
		// SELECTION — the phase where a persisted pageshow actually calls
		// `refreshAccountBalance` (`refreshRestoredSelectionBalance`). Mid-hand
		// that refresh is deferred, which made the spy assertion vacuous; the
		// live control client below proves the spy fires on this very window.
		const timers = createTimers();
		const scheduleCalls: Array<{ fn: () => void; delay: number }> = [];
		const cancelCalls: unknown[] = [];
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, { guestMode: false, userId: 'user-7' });
		const root = buildLandlordDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		createLandlordClient({
			root,
			createSettlement: spy.createSettlement,
			schedule: (fn, delay) => {
				scheduleCalls.push({ fn, delay });
				return timers.schedule(fn, delay);
			},
			cancel: (handle) => {
				cancelCalls.push(handle);
				timers.cancel(handle);
			},
			random: makeRng(SEED_BOT_BID),
		});
		// Baseline: selection phase (no Deal) — no timer armed and no refresh
		// call yet; from here a persisted pageshow WOULD reach the account.
		expect(timers.pending()).toBe(0);
		expect(spy.refreshAccountBalanceCalls).toEqual([]);
		const scheduleCountBefore = scheduleCalls.length;
		const cancelCountBefore = cancelCalls.length;

		// Remove the fixture root — and NOTHING else: no dispose, no listener
		// teardown. The client's lifecycle listeners would still fire on its
		// own window; the harness pairs the fixture's death with its window's.
		root.remove();
		const innerHTMLBefore = root.innerHTML;

		// Install the fresh CURRENT window (exactly the between-test harness
		// step), so the stale client can no longer hear any event.
		happyWindow.close();
		happyWindow = new Window();
		installHappyWindow(happyWindow);

		// Positive control on the SAME fresh window: a LIVE signed-in client
		// in selection records exactly one refresh call for a persisted
		// pageshow — so the stale-client assertion below can actually fail.
		const controlCalls: CompleteRoundCall[] = [];
		const controlSpy = installSettlementSpy(controlCalls, { guestMode: false, userId: 'user-8' });
		const controlRoot = buildLandlordDOM(1000);
		controlRoot.dataset.guestMode = 'false';
		controlRoot.setAttribute('data-user-id', 'user-8');
		createLandlordClient({
			root: controlRoot,
			createSettlement: controlSpy.createSettlement,
			schedule: timers.schedule,
			cancel: timers.cancel,
			random: makeRng(SEED_BOT_BID),
		});
		fireLifecycle('pageshow', true);
		expect(controlSpy.refreshAccountBalanceCalls).toEqual([1]);

		// The removed stale client never heard that event: no refresh call,
		// no timer churn, no re-render of the detached root.
		expect(spy.refreshAccountBalanceCalls).toEqual([]);
		expect(scheduleCalls).toHaveLength(scheduleCountBefore);
		expect(cancelCalls).toHaveLength(cancelCountBefore);
		expect(root.innerHTML).toBe(innerHTMLBefore);
		// Let the control client's refresh continuation finish while its
		// window is still open (the harness closes the window in afterEach).
		await Promise.resolve();
	});
});

describe('fight-the-landlord client — bomb and rocket', () => {
	test('a bomb plays its own cue and sets the burst once; re-renders never replay it', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOMB_LEAD),
			});
			dealButton().click();
			expect(sound.plays).toEqual(['deal']);
			bidButton(3).click();
			// The awarding positive bid plays the ordinary play cue.
			expect(sound.plays).toEqual(['deal', 'play']);
			for (const id of BOMB_IDS) pressCard(id);
			playButton().click();
			expect(sound.plays).toEqual(['deal', 'play', 'bomb']);
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(true);

			// The burst is one-shot: a client re-render and a card toggle cannot
			// re-set it (only a new bomb/rocket transition may).
			leadCardsEl().removeAttribute('data-burst');
			spy.render();
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(false);
			pressCard(visibleCardIds()[0]!);
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('hint answering a bomb with the rocket names the upset in the readout', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		try {
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOMB_VS_ROCKET_HINT),
			});
			dealButton().click();
			// Seed 572: the Maniac opens with the maximum bid 3, so one bot timer
			// ends the auction and you play as a Farmer.
			timers.advance(450);
			// Follow Hint until a rival bomb sits on the lead at your turn, then
			// Hint must select BOTH jokers and the readout must headline the
			// upset — 'Rocket beats Bomb.', not the generic hint-pick text.
			for (let turn = 0; turn < 40; turn += 1) {
				if (hintButton().disabled) {
					timers.advance(450);
					continue;
				}
				if (leadCombo() !== 'Bomb') {
					followHint();
					continue;
				}
				hintButton().click();
				expect(readoutEl().textContent).toBe('Rocket beats Bomb.');
				expect([...pressedCardIds()].sort()).toEqual(['joker:black', 'joker:red']);
				return;
			}
			throw new Error('seed 572 never faced a bomb lead');
		} finally {
			root.remove();
		}
	});

	test('consecutive bombs restart the burst before the previous animation ends', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const sim = simulateClientHand(dealRngFor(CAPPED_SPRING_DEAL.deck), springChooser)!;
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: dealRngFor(CAPPED_SPRING_DEAL.deck),
			});
			dealButton().click();
			bidButton(3).click();
			// Record every data-burst mutation on the lead band. The patch keeps
			// happy-dom's own method bodies — only data-burst ops are recorded.
			const leadEl = leadCardsEl();
			const burstTarget = leadEl as unknown as {
				setAttribute: (name: string, value: string) => void;
				removeAttribute: (name: string) => void;
			};
			const burstOps: Array<{ op: 'set' | 'remove'; changed: boolean }> = [];
			const realSet = burstTarget.setAttribute.bind(leadEl);
			const realRemove = burstTarget.removeAttribute.bind(leadEl);
			burstTarget.setAttribute = (name: string, value: string): void => {
				if (name === 'data-burst') {
					burstOps.push({ op: 'set', changed: leadEl.getAttribute(name) !== value });
				}
				realSet(name, value);
			};
			burstTarget.removeAttribute = (name: string): void => {
				if (name === 'data-burst') {
					burstOps.push({ op: 'remove', changed: leadEl.hasAttribute(name) });
				}
				realRemove(name);
			};
			// Replay up to the SECOND bomb lead. No animationend is dispatched in
			// between: bot actions land 450 ms apart while the burst animation
			// runs 550 ms, so the second transition hits a live burst.
			let bombs = 0;
			for (const step of sim.steps) {
				playSimStep(step, timers);
				if (step.seat === 0 && step.action.type === 'play' && step.action.cards.length === 4) {
					bombs += 1;
					if (bombs === 2) break;
				}
			}
			expect(bombs).toBe(2);
			expect(leadEl.hasAttribute('data-burst')).toBe(true);
			const sets = burstOps.filter((entry) => entry.op === 'set');
			const removes = burstOps.filter((entry) => entry.op === 'remove');
			// Both transitions STARTED a fresh burst — the second one restarted
			// the still-running first (a real removal preceded the final set).
			expect(sets.length).toBeGreaterThanOrEqual(2);
			expect(sets[sets.length - 1]!.changed).toBe(true);
			expect(removes.length).toBeGreaterThanOrEqual(1);
			expect(removes[removes.length - 1]!.changed).toBe(true);
			// A re-render and a card toggle still never set the burst.
			burstOps.length = 0;
			spy.render();
			pressCard(visibleCardIds()[0]!);
			expect(burstOps).toEqual([]);
			// The animation's own end event clears the one-shot attribute.
			leadEl.dispatchEvent(new happyWindow.Event('animationend') as unknown as Event);
			expect(leadEl.hasAttribute('data-burst')).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('the rocket transition plays one rocket cue, bursts and never replays', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const sim = simulateClientHand(dealRngFor(CAPPED_SPRING_DEAL.deck), rocketMidChooser)!;
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				sound: sound.player,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: dealRngFor(CAPPED_SPRING_DEAL.deck),
			});
			dealButton().click();
			bidButton(3).click();
			// Replay up to (not including) the rocket lead: both jokers together.
			// rocketMidChooser plays bombs, the pair-run, the rocket and only then
			// the pair of 2s, so the rocket is NOT the hand's final play and two
			// visible cards remain to toggle afterwards.
			const rocketIndex = sim.steps.findIndex(
				(step) =>
					step.seat === 0 &&
					step.action.type === 'play' &&
					step.action.cards.length === 2 &&
					step.action.cards.every((card) => 'joker' in card),
			);
			expect(rocketIndex).toBeGreaterThan(0);
			for (let index = 0; index < rocketIndex; index += 1) {
				playSimStep(sim.steps[index]!, timers);
			}
			// In a real browser the earlier bomb's 550 ms animation has ended by
			// the time the rocket lands; mirror it with the animationend event.
			leadCardsEl().dispatchEvent(new happyWindow.Event('animationend') as unknown as Event);
			const cuesBefore = sound.plays.length;
			playSimStep(sim.steps[rocketIndex]!, timers);
			// Exactly one cue for the transition, and it is rocket — never the
			// ordinary play cue.
			expect(sound.plays.slice(cuesBefore)).toEqual(['rocket']);
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(true);
			// animationend clears the one-shot burst; a re-render and a card
			// toggle never set it again.
			leadCardsEl().dispatchEvent(new happyWindow.Event('animationend') as unknown as Event);
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(false);
			spy.render();
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(false);
			// A card toggle on a REAL visible card (the pair of 2s still in hand)
			// leaves the burst unset — and the toggle itself must take effect.
			const toggleId = visibleCardIds()[0]!;
			pressCard(toggleId);
			expect(pressedCardIds()).toContain(toggleId);
			expect(leadCardsEl().hasAttribute('data-burst')).toBe(false);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — all-pass', () => {
	test('the notice shows, the stake stays locked and completeRound is never called', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const sim = simulateClientHand(SEED_ALL_PASS, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_ALL_PASS),
			});
			dealButton().click();
			replaySim(sim, timers);
			expect(readoutEl().textContent).toBe('All three seats passed — dealing a new hand.');
			expect(stakeMirrors()).toEqual(['1 chip / point', '1 chip / point']);
			// No settlement for a thrown-in deal — even after the redeal.
			timers.advance(1200);
			expect(settlementCalls).toEqual([]);
			expect(resultEl().hidden).toBe(true);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — single settlement per hand', () => {
	test('a human finish settles exactly once, after the finished session is committed', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_LANDLORD_WIN),
			});

			// Seed 8 at stake 5: hint-driven seat 0 (Landlord, bid 3) wins with
			// m = 3 → netDelta = deltas[0] × stake = 6 × 5 = 30.
			stakeButton(5).click();
			dealButton().click();
			driveHintToResult(timers);

			expect(settlementCalls).toEqual([
				{
					netDelta: 30,
					localBalance: 1030,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);
			expect(resultPart('delta').textContent).toBe('+30 chips');
			expect(resultPart('balance').textContent).toBe('1,030 chips');
			// The banner's final breakdown mirrors the multiplier box (bid 3,
			// no bombs, the Landlord double).
			expect(resultMultiplierText()).toBe('×6 · 🔔 3 · 👑 ×2');
			expect(balanceEl().textContent).toBe('1,030 chips'); // syncBalance ran
			expect(readoutEl().textContent).toBe('Hand complete.');
			expect(newHandButton().hidden).toBe(false);
			expect(calls).toEqual([]); // the injected controller made zero requests
		} finally {
			root.remove();
		}
	});

	test('a bot finish settles exactly once, after the finished session is committed', () => {
		localStorage.clear();
		const { calls } = installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const sim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});

			// Seed 1: the human always passes; a rival landlord wins at bid 2.
			dealButton().click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);

			const expectedDelta = sim.hand.phase === 'result' ? sim.hand.result.deltas[0]! * 1 : 0;
			expect(settlementCalls).toEqual([
				{
					netDelta: expectedDelta,
					localBalance: 1000 + expectedDelta,
					resultHiddenAtEntry: false,
					readoutAtEntry: 'Hand complete.',
				},
			]);
			expect(calls).toEqual([]);
		} finally {
			root.remove();
		}
	});

	test('re-renders, repeated clicks and obsolete timers never settle twice', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls);
		const recorded: Array<() => void> = [];
		const cursor = { index: 0 };
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: (fn) => {
					recorded.push(fn);
					return recorded.length;
				},
				cancel: () => {
					// Lost cancellations: every captured callback stays invokable.
				},
				random: makeRng(SEED_BOT_BID),
			});

			// Hand 1: the rival landlord goes out at stake 1 — one call.
			dealButton().click();
			driveRecorderToResult(recorded, cursor);
			expect(settlementCalls).toHaveLength(1);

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
			const snapshot = {
				ids: visibleCardIds(),
				counts: [seatCount(1), seatCount(2)],
				author: leadAuthor(),
				combo: leadCombo(),
				readout: readoutEl().textContent,
			};
			for (let index = 0; index < cursor.index; index += 1) recorded[index]?.();
			expect(visibleCardIds()).toEqual(snapshot.ids);
			expect([seatCount(1), seatCount(2)]).toEqual(snapshot.counts);
			expect(leadAuthor()).toBe(snapshot.author);
			expect(leadCombo()).toBe(snapshot.combo);
			expect(readoutEl().textContent).toBe(snapshot.readout);
			expect(settlementCalls).toHaveLength(1);

			// Hand 2 completes: exactly one NEW call — one per completed hand.
			driveRecorderToResult(recorded, cursor);
			expect(settlementCalls).toHaveLength(2);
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
		const rootA = buildLandlordDOM(1000);
		try {
			createLandlordClient({
				root: rootA,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});

			// Deal and play a few bot turns: an active hand with a live timer.
			dealButton().click();
			expect(timers.pending()).toBe(1);
			timers.advance(450); // seat 2 bids; your bidding turn arms nothing
			expect(resultEl().hidden).toBe(true);
			expect(timers.pending()).toBe(0);
			bidPassButton().click(); // you pass; seat 1's answer is armed
			expect(timers.pending()).toBe(1);
			expect(settlementCalls).toEqual([]);

			// Abandoning the page fires pagehide — the timer must be cancelled.
			fireLifecycle('pagehide');
			expect(timers.pending()).toBe(0);
			timers.advance(10 * 450);
			await flushMicrotasks();
			expect(settlementCalls).toEqual([]);

			// The page is gone; nothing left behind settles either.
			rootA.remove();
			timers.advance(10 * 450);
			await flushMicrotasks();
			expect(settlementCalls).toEqual([]);

			// Reload-equivalent re-init: a fresh client owes nothing for hand A.
			const rootB = buildLandlordDOM(1000);
			try {
				const timersB = createTimers();
				createLandlordClient({
					root: rootB,
					createSettlement: spy.createSettlement,
					schedule: timersB.schedule,
					cancel: timersB.cancel,
					random: makeRng(SEED_BOT_BID),
				});
				dealButton().click();
				timersB.advance(450);
				expect(resultEl().hidden).toBe(true);
				expect(settlementCalls).toEqual([]);
			} finally {
				rootB.remove();
			}
		} finally {
			rootA.remove();
		}
	});

	test('a blocked controller blocks Deal; adopted balances re-validate affordability', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, { guestMode: false, userId: 'user-7' });
		const passSim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});

			// Before any hand, while stake selection is live with the affordable
			// stake pre-selected, the BLOCKED GUARD — not the finished-session
			// phase guard — must refuse Deal and keep the stake selected.
			spy.setBlocked(true);
			spy.render();
			expect(boardEl().hidden).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(dealButton().disabled).toBe(true);
			forceClick(dealButton());
			expect(boardEl().hidden).toBe(false); // still selecting — no hand started
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(settlementCalls).toHaveLength(0);

			// Unblock: Deal re-enables with the same stake still selected.
			spy.setBlocked(false);
			spy.render();
			expect(dealButton().disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');

			// Finish hand 1 at stake 1 (a rival wins): one call.
			dealButton().click();
			replaySim(passSim, timers);
			expect(settlementCalls).toHaveLength(1);

			// While the controller is blocked, Deal stays disabled and its
			// handler refuses; New Hand cannot reopen selection either.
			spy.setBlocked(true);
			spy.render();
			expect(newHandButton().hidden).toBe(false);
			expect(newHandButton().disabled).toBe(true);
			forceClick(newHandButton());
			expect(resultEl().hidden).toBe(false);
			expect(boardEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(true);
			forceClick(dealButton());
			expect(boardEl().hidden).toBe(true);
			expect(settlementCalls).toHaveLength(1);

			// Unblock and adopt: the banner re-renders with the adopted balance
			// and New Hand re-validates affordability.
			spy.setBlocked(false);
			spy.adopt(100);
			spy.render();
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('balance').textContent).toBe('100 chips');
			expect(newHandButton().disabled).toBe(false);
			forceClick(newHandButton());
			expect(resultEl().hidden).toBe(true);
			expect(balanceEl().textContent).toBe('100 chips');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(stakeButton(5).disabled).toBe(true);
			expect(stakeButton(10).disabled).toBe(true);
			expect(stakeReason(5).textContent).toBe('Requires 320 chips');
			expect(stakeReason(10).textContent).toBe('Requires 640 chips');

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
});

describe('fight-the-landlord client — celebration', () => {
	test('an ordinary win calls celebrate once and plays the win cue itself', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		try {
			createLandlordClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_LANDLORD_WIN),
			});

			// Seed 8 at stake 1: +6 points — below the 30-point big tier, so the
			// classify call returns null and the cue is the ONLY win effect.
			dealButton().click();
			driveHintToResult(timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('delta').textContent).toBe('+6 chips');
			expect(celebrate.calls).toEqual([{ win: 6, stake: 1, multiples: WIN_TIER_MULTIPLES.points }]);
			expect(celebrate.tiers).toEqual([]);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(1);
			expect(sound.plays.filter((sfx) => sfx === 'lose')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});

	test('a loss plays exactly one lose cue and never a win effect', () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sound = soundSpy();
		const celebrate = celebrateSpy();
		const sim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			createLandlordClient({
				root,
				sound: sound.player,
				celebrate: celebrate.celebrate,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});

			dealButton().click();
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);
			expect(resultPart('delta').textContent).toBe('−2 chips');
			expect(celebrate.calls).toHaveLength(0);
			expect(sound.plays.filter((sfx) => sfx === 'lose')).toHaveLength(1);
			expect(sound.plays.filter((sfx) => sfx === 'win')).toHaveLength(0);
		} finally {
			root.remove();
		}
	});
});

describe('fight-the-landlord client — guest and wallet glue', () => {
	test('guest bankroll persists through the real controller; the reset only shows between hands', () => {
		localStorage.clear();
		localStorage.setItem('fight-the-landlord-bankroll:anonymous', '1000');
		const { calls } = installFetch();
		const root = buildLandlordDOM(1000);
		const timers = createTimers();
		const sim = simulateClientHand(SEED_BOT_BID, alwaysPass)!;
		try {
			// No injected controller: the real one persists the guest bankroll.
			createLandlordClient({
				root,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_BOT_BID),
			});

			// During play the reset stays hidden, even though the balance qualifies.
			dealButton().click();
			expect(guestResetButton().hidden).toBe(true);
			replaySim(sim, timers);
			expect(resultEl().hidden).toBe(false);

			// The guest round persisted locally with zero wallet traffic.
			expect(localStorage.getItem('fight-the-landlord-bankroll:anonymous')).toBe('998');
			expect(calls).toEqual([]);

			// Between hands the reset appears and restores the default bankroll.
			expect(guestResetButton().hidden).toBe(false);
			guestResetButton().click();
			expect(localStorage.getItem('fight-the-landlord-bankroll:anonymous')).toBe('1000');
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(guestResetButton().hidden).toBe(true);
			expect(dealButton().disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('a persisted signed-in pageshow refreshes affordability before Deal re-enables', async () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
		root.dataset.guestMode = 'false';
		root.setAttribute('data-user-id', 'user-7');
		const timers = createTimers();
		const settlementCalls: CompleteRoundCall[] = [];
		const spy = installSettlementSpy(settlementCalls, {
			guestMode: false,
			userId: 'user-7',
			refreshedBalance: 100,
		});
		try {
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_YOUR_TURN),
			});

			stakeButton(5).click();
			expect(dealButton().disabled).toBe(false);

			fireLifecycle('pageshow', true);
			// Deal locks until the account refresh resolves.
			expect(dealButton().disabled).toBe(true);
			await flushFetch();

			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(balanceEl().textContent).toBe('100 chips');
			expect(stakeButton(1).disabled).toBe(false);
			expect(stakeButton(1).getAttribute('aria-pressed')).toBe('true');
			expect(stakeButton(5).disabled).toBe(true);
			expect(outOfChipsEl().hidden).toBe(true);
			expect(dealButton().disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('a second restored pageshow queues a fresh balance refresh and ignores the older response', async () => {
		localStorage.clear();
		installFetch();
		const root = buildLandlordDOM(1000);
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
			createLandlordClient({
				root,
				createSettlement: spy.createSettlement,
				schedule: timers.schedule,
				cancel: timers.cancel,
				random: makeRng(SEED_YOUR_TURN),
			});

			fireLifecycle('pageshow', true);
			fireLifecycle('pageshow', true);
			expect(spy.refreshAccountBalanceCalls).toEqual([1]);
			expect(dealButton().disabled).toBe(true);

			refreshResolvers[0]!(900);
			await flushFetch();
			expect(spy.refreshAccountBalanceCalls).toEqual([1, 1]);
			expect(balanceEl().textContent).toBe('1,000 chips');
			expect(dealButton().disabled).toBe(true);

			refreshResolvers[1]!(100);
			await flushFetch();
			expect(balanceEl().textContent).toBe('100 chips');
			expect(dealButton().disabled).toBe(false);
		} finally {
			root.remove();
		}
	});

	test('the table sound button binds once and syncs both ways with the header toggle', () => {
		localStorage.clear();
		setSoundMuted(false);
		installFetch();
		const header = addHeaderToggle();
		const root = buildLandlordDOM(1000);
		try {
			// The header toggle binds first (the layout script binds it on load).
			bindSoundToggle(header.button);
			initLandlordClient();
			const tableButton = root.querySelector<HTMLButtonElement>('button[data-sound-toggle]')!;
			expect(tableButton.getAttribute('data-sound-bound')).toBe('true');
			// Table → header.
			tableButton.click();
			expect(isSoundMuted()).toBe(true);
			expect(header.button.getAttribute('aria-pressed')).toBe('false');
			// Header → table.
			header.button.click();
			expect(isSoundMuted()).toBe(false);
			expect(tableButton.getAttribute('aria-pressed')).toBe('true');
			expect(tableButton.getAttribute('aria-label')).toBe('Sound on');
		} finally {
			root.remove();
			header.el.remove();
			setSoundMuted(false);
		}
	});
});
