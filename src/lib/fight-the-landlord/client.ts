/**
 * Browser composition for the Fight the Landlord table (HPA-1066): drives the
 * pure table transitions, renders the human `viewFor(hand, 0)` and public
 * state, and owns bidding, selection, bot pacing, the all-pass redeal and
 * settlement wiring. Rendering is a pure projection of (session, selection,
 * settlement status) — it never schedules a turn, submits a settlement or
 * plays a sound.
 */

import { celebrateWin, WIN_TIER_MULTIPLES } from '../celebration/index';
import { setSlotState, type CardData } from '../card-slot-utils';
import { formatChips } from '../i18n/messages/common';
import {
	formatLandlordNet,
	getLandlordCardName,
	getLandlordRivalName,
	LANDLORD_CATEGORY_KEYS,
	LANDLORD_REJECTION_KEYS,
	landlordTranslator,
	type LandlordRivalKey,
} from '../i18n/messages/fight-the-landlord';
import { getDocumentLocale } from '../i18n/locale';
import { canOfferGuestReset, loadGuestBankroll } from '../public-game-session';
import { bindSoundToggle } from '../sound-preference';
import { createHandPicker } from '../shedding/hand-picker';
import {
	createPublicGameSettlementController,
	type PublicGameSettlementController,
} from '../wallet';
import { suggestAction, type LandlordProfileId } from './bots';
import { analyzeTurn, checkAction, viewFor } from './game';
import { cardId, evaluateCombo } from './rules';
import {
	STAKES,
	act,
	adoptBalance,
	createTable,
	deal,
	multiplierBreakdown,
	newHand,
	redeal,
	selectStake,
	stakeError,
	type MultiplierBreakdown,
	type TableSession,
} from './table';
import type {
	LandlordAction,
	LandlordCard,
	LandlordComboCategory,
	LandlordRejection,
	LandlordSeat,
	LandlordTurnView,
} from './types';
import { landlordSound, type LandlordSound } from './sound';

/** One rival action per timeout; the human never gets a timer. */
const BOT_DELAY_MS = 450;

/** An all-passed deal sits on screen briefly, then redeals at the same stake. */
const REDEAL_DELAY_MS = 1200;

/** Frozen rival personalities per seat; the human Hint uses the 'hint' profile. */
const BOT_PROFILES: Readonly<Record<Exclude<LandlordSeat, 0>, LandlordProfileId>> = {
	1: 'tight-aggressive',
	2: 'loose-aggressive',
};

const RIVAL_KEYS: Readonly<Record<Exclude<LandlordSeat, 0>, LandlordRivalKey>> = {
	1: 'rivalShark',
	2: 'rivalManiac',
};

/** Display corner glyph: engine ranks 11–14 become court letters here. */
function rankLabel(rank: number): string {
	if (rank === 11) return 'J';
	if (rank === 12) return 'Q';
	if (rank === 13) return 'K';
	if (rank === 14) return 'A';
	return String(rank);
}

/**
 * The engine's `cardId` validator returns `string | null`, but the shared
 * picker's `CardId<Card>` needs a plain string — an impossible identity is a
 * client bug, so it throws instead of leaking a null id into the DOM.
 */
export function landlordCardId(card: LandlordCard): string {
	const id = cardId(card);
	if (id === null) throw new Error('impossible landlord card identity');
	return id;
}

/**
 * Slot face payload: ordinary cards keep their rank/suit (courts become
 * letters), a joker renders as `JOKER` over its red/black suit so the
 * painted-cards sheet picks the matching court art.
 */
export function toSlotCard(card: LandlordCard): CardData {
	if ('joker' in card) {
		return { rank: 'JOKER', suit: card.joker === 'red' ? 'joker-red' : 'joker-black' };
	}
	return { rank: rankLabel(card.rank), suit: card.suit };
}

export interface LandlordClientDependencies {
	root: HTMLElement;
	/**
	 * Builds the settlement controller; defaults to the real
	 * {@link createPublicGameSettlementController}. Injectable so tests can
	 * capture the `onAdoptBalance`/`onResetRound` callbacks and spy on
	 * `completeRound`.
	 */
	createSettlement?: (
		options: Parameters<typeof createPublicGameSettlementController>[0],
	) => PublicGameSettlementController;
	/** Defaults to window setTimeout; injectable for tests. */
	schedule?: (callback: () => void, delay: number) => unknown;
	/** Defaults to window clearTimeout; injectable for tests. */
	cancel?: (handle: unknown) => void;
	/** Defaults to resolving Math.random at call time; injectable for tests. */
	random?: () => number;
	/** Defaults to the real table synth; injectable so tests can record cues. */
	sound?: LandlordSound;
	/**
	 * Defaults to the real {@link celebrateWin}; injectable so tests can count
	 * win-effect invocations instead of overlay nodes (the real overlay is
	 * reused per celebration, so node counts cannot detect duplicates).
	 */
	celebrate?: typeof celebrateWin;
}

/**
 * Build the Fight the Landlord client for one page. Guests stay local;
 * authenticated rounds settle through
 * {@link createPublicGameSettlementController}. The settlement controller is
 * injectable so tests can spy on `completeRound`.
 */
export function createLandlordClient(deps: LandlordClientDependencies): void {
	const root = deps.root;
	const locale = getDocumentLocale(root.ownerDocument);
	const t = landlordTranslator(locale);

	const dealBtn = document.getElementById('fight-the-landlord-deal') as HTMLButtonElement | null;
	const passBtn = document.getElementById('fight-the-landlord-pass') as HTMLButtonElement | null;
	const hintBtn = document.getElementById('fight-the-landlord-hint') as HTMLButtonElement | null;
	const playBtn = document.getElementById('fight-the-landlord-play') as HTMLButtonElement | null;
	const newHandBtn = document.getElementById(
		'fight-the-landlord-new-hand',
	) as HTMLButtonElement | null;
	const bidPassBtn = document.getElementById(
		'fight-the-landlord-bid-pass',
	) as HTMLButtonElement | null;
	const bidButtons = new Map<number, HTMLButtonElement>();
	for (const value of [1, 2, 3]) {
		const button = document.getElementById(
			`fight-the-landlord-bid-${value}`,
		) as HTMLButtonElement | null;
		if (button) bidButtons.set(value, button);
	}
	const biddingBar = document.getElementById('fight-the-landlord-bidding-bar');
	const biddingCaption = document.getElementById('fight-the-landlord-bidding-caption');
	const playBar = document.getElementById('fight-the-landlord-play-bar');
	const readoutEl = document.getElementById('fight-the-landlord-readout');
	const leadAuthorEl = document.getElementById('fight-the-landlord-lead-author');
	const leadComboEl = document.getElementById('fight-the-landlord-lead-combo');
	const leadPromptEl = document.getElementById('fight-the-landlord-lead-prompt');
	const leadCardsEl = document.getElementById('fight-the-landlord-lead-cards');
	const multiplierEl = document.getElementById('fight-the-landlord-multiplier');
	const multiplierTotalEl = document.getElementById('fight-the-landlord-multiplier-total');
	const multiplierChipsEl = document.getElementById('fight-the-landlord-multiplier-chips');
	const multiplierCaptionEl = document.getElementById('fight-the-landlord-multiplier-caption');
	const outOfChipsEl = document.getElementById('fight-the-landlord-out-of-chips');
	const resultEl = document.getElementById('fight-the-landlord-result');
	const resultWinnerEl = document.getElementById('fight-the-landlord-result-winner');
	const resultCountsEl = document.getElementById('fight-the-landlord-result-counts');
	const resultMultiplierEl = document.getElementById('fight-the-landlord-result-multiplier');
	const resultDeltaEl = document.getElementById('fight-the-landlord-result-delta');
	const resultBalanceEl = document.getElementById('fight-the-landlord-result-balance');
	const handBottomEl = document.getElementById('fight-the-landlord-hand-bottom');
	const recoveryHost = document.getElementById('fight-the-landlord-recovery-host');
	const guestResetBtn = document.getElementById('btn-guest-reset') as HTMLButtonElement | null;
	const guestResetCaption = document.getElementById('btn-guest-reset-caption');

	const stakeButtons = new Map<number, HTMLButtonElement>();
	const stakeReasons = new Map<number, HTMLElement>();
	/** Whole stake board (options, Deal, max-loss): hidden outside `selecting`. */
	const stakesBoard = root.querySelector<HTMLElement>('[data-stakes-board]');
	for (const button of root.querySelectorAll<HTMLButtonElement>('[data-stake]')) {
		const stake = Number(button.dataset.stake);
		if (Number.isFinite(stake)) stakeButtons.set(stake, button);
	}
	for (const reason of root.querySelectorAll<HTMLElement>('[data-stake-reason]')) {
		const stake = Number(reason.dataset.stakeReason);
		if (Number.isFinite(stake)) stakeReasons.set(stake, reason);
	}
	const stakeMirrors = [...root.querySelectorAll<HTMLElement>('[data-stake-mirror]')];
	const maxLossEl = root.querySelector<HTMLElement>('[data-max-loss]');
	const leadSlots = [
		...root.querySelectorAll<Element>('#fight-the-landlord-lead-cards .card-slot'),
	];
	const kittySlots = [
		...root.querySelectorAll<Element>('#fight-the-landlord-kitty-cards .card-slot'),
	];
	const seatSections = new Map<number, HTMLElement>();
	for (const section of root.querySelectorAll<HTMLElement>('[data-seat]')) {
		const seat = Number(section.dataset.seat);
		if (Number.isFinite(seat)) seatSections.set(seat, section);
	}
	const cardButtons = [
		...root.querySelectorAll<HTMLButtonElement>('#fight-the-landlord-hand .landlord-card'),
	];

	const picker = createHandPicker<LandlordCard>(landlordCardId);

	let session: TableSession = createTable(0);
	/** Transient readout text (hint advice, a rejected play); null = live feedback. */
	let message: string | null = null;
	let botTimer: unknown = null;
	/** A bfcache-restored selection cannot deal until the account balance refresh resolves. */
	let restoredBalanceStale = false;
	let balanceRefreshInFlight = false;
	let balanceRefreshQueued = false;
	/** Seats that passed and have not acted since; cleared when the trick resets. */
	const passBubbles = new Set<LandlordSeat>();

	const schedule: (callback: () => void, delay: number) => unknown =
		deps.schedule ?? ((callback: () => void, delay: number) => setTimeout(callback, delay));
	const cancel: (handle: unknown) => void =
		deps.cancel ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
	const random = deps.random ?? (() => Math.random());
	const sound = deps.sound ?? landlordSound;
	const celebrate = deps.celebrate ?? celebrateWin;

	/**
	 * Guest rounds persist locally; authenticated rounds settle through the
	 * shared wallet controller. Its callbacks reference the hoisted helpers
	 * below, which only run once initialization has finished.
	 */
	const settlement = (deps.createSettlement ?? createPublicGameSettlementController)({
		gameKey: 'fight-the-landlord',
		root,
		recoveryHost,
		resetLabel: t('resetRound'),
		messages: {
			failed: t('settlementFailed'),
			retrying: t('retryingSettlement'),
			retryFailed: t('settlementRetryFailed'),
			retryLabel: t('retrySettlement'),
		},
		render,
		onAdoptBalance: adopt,
		onResetRound: resetRound,
	});

	// ponytail: the settlement commit, bfcache and guest-reset glue below is
	// copied from big-two/client.ts (the spec keeps two clients by design);
	// extract a shared controller only when a third shedding table needs it.

	function seatName(seat: LandlordSeat): string {
		return seat === 0 ? t('you') : getLandlordRivalName(locale, RIVAL_KEYS[seat]);
	}

	function comboLabel(category: LandlordComboCategory): string {
		return t(LANDLORD_CATEGORY_KEYS[category]);
	}

	/** The multiplier chips: bid, then every non-1 factor in play order. */
	function multiplierChipTexts(breakdown: MultiplierBreakdown): string[] {
		const chips: string[] = [t('bubbleBid', { bid: breakdown.bid })];
		if (breakdown.bombFactor > 1) chips.push(`💣 ×${breakdown.bombFactor}`);
		if (breakdown.landlordFactor > 1) chips.push(`👑 ×${breakdown.landlordFactor}`);
		if (breakdown.springFactor > 1) chips.push(`🌸 ×${breakdown.springFactor}`);
		return chips;
	}

	function clearBotTimer(): void {
		if (botTimer === null) return;
		cancel(botTimer);
		botTimer = null;
	}

	/**
	 * The one scheduler. Inside an active hand it arms at most one timeout: a
	 * bot's action after 450 ms on the bot's turn (bidding or trick play), or
	 * the 1.2 s redeal after an all-pass; on your turn it arms nothing. Each
	 * callback first checks that the hand object is still the one it captured
	 * and that the session is still playing — a stale callback after a
	 * redeal, a New Hand or a finish does nothing.
	 */
	function scheduleNextStep(): void {
		if (session.phase !== 'playing') return;
		const hand = session.hand;
		if (hand.phase === 'all-passed') {
			clearBotTimer();
			botTimer = schedule(() => {
				if (session.phase !== 'playing' || session.hand !== hand) return;
				botTimer = null;
				const result = redeal(session, random);
				if (!result.ok) return;
				session = result.session;
				picker.clear();
				message = null;
				render();
				scheduleNextStep();
			}, REDEAL_DELAY_MS);
			return;
		}
		const seat: LandlordSeat | null =
			hand.phase === 'bidding'
				? hand.turn
				: hand.phase === 'playing'
					? (hand.trick.turn as LandlordSeat)
					: null;
		if (seat === null || seat === 0) return;
		clearBotTimer();
		botTimer = schedule(() => {
			if (session.phase !== 'playing' || session.hand !== hand) return;
			botTimer = null;
			const action = suggestAction(viewFor(session.hand, seat), BOT_PROFILES[seat]);
			if (action === null) return;
			applyAction(seat, action);
		}, BOT_DELAY_MS);
	}

	/**
	 * Apply one seat's action against the CURRENT session — never a control's
	 * earlier enabled state. The single finished transition settles once:
	 * finished state first, then celebration and `completeRound`.
	 */
	function applyAction(seat: LandlordSeat, action: LandlordAction): void {
		if (session.phase !== 'playing') return;
		const leadBefore = session.hand.phase === 'playing' ? session.hand.trick.lead : null;
		const result = act(session, seat, action);
		if (!result.ok) {
			// An active hand can only reject with the engine's reasons; the table
			// level 'no-active-hand' is already excluded by the phase guard above.
			if (seat === 0) {
				message = t(LANDLORD_REJECTION_KEYS[result.reason as LandlordRejection]);
			}
			render();
			return;
		}
		const finished = result.settlement;
		const wasBidding = session.hand.phase === 'bidding';
		session = result.session;
		if (seat === 0 || finished !== null) picker.clear();
		// Bubble lifecycle (spec: a Pass bubble lasts until that seat next acts
		// or the trick resets) is updated only here; render reads the set.
		if (!wasBidding) {
			if (action.type === 'pass') passBubbles.add(seat);
			else passBubbles.delete(seat);
			if (
				leadBefore !== null &&
				session.phase === 'playing' &&
				session.hand.phase === 'playing' &&
				session.hand.trick.lead === null
			) {
				passBubbles.clear();
			}
		}
		message = null;
		// The transition succeeded: the table hears the bid, pass or play, with
		// a bomb or rocket getting its own burst cue.
		if (action.type === 'play') {
			const combo = evaluateCombo(action.cards)?.combo ?? null;
			if (combo?.category === 'bomb') {
				sound.play('bomb');
				setLeadBurst();
			} else if (combo?.category === 'rocket') {
				sound.play('rocket');
				setLeadBurst();
			} else {
				sound.play('play');
			}
		} else if (action.type === 'bid') {
			sound.play(action.value > 0 ? 'play' : 'pass');
		} else {
			sound.play('pass');
		}
		if (finished !== null) {
			clearBotTimer();
			render();
			if (finished.netDelta > 0) {
				const tier = celebrate({
					win: finished.netDelta,
					// A settlement implies the finished session, whose stake is always set.
					stake: session.stake as number,
					multiples: WIN_TIER_MULTIPLES.points,
				});
				// A qualifying win's celebration ships its own clips; exactly one
				// win effect per result means the cue only fires without a tier.
				if (tier === null) sound.play('win');
			} else if (finished.netDelta < 0) {
				sound.play('lose');
			}
			void settlement.completeRound(finished.netDelta, session.balance);
			return;
		}
		render();
		scheduleNextStep();
	}

	/** One-shot bomb/rocket burst on the lead band; render() never touches it.
	    A second burst inside a still-running animation must restart, not no-op:
	    drop the attribute, force a reflow, then set it fresh. */
	function setLeadBurst(): void {
		if (!leadCardsEl) return;
		leadCardsEl.removeAttribute('data-burst');
		void leadCardsEl.offsetWidth;
		leadCardsEl.setAttribute('data-burst', '');
	}

	/**
	 * Re-entering stake selection pre-selects the finished hand's stake while
	 * it is still affordable (adoption falls back to the cheapest board stake).
	 */
	function reenterSelection(previousStake: number | null): void {
		if (session.phase !== 'selecting' || session.stake !== null) return;
		const candidate = previousStake ?? STAKES[0];
		if (stakeError(candidate, session.balance) === null) {
			session = selectStake(session, candidate);
		}
	}

	/** Authoritative balance adoption (wallet settlement or guest reset). */
	function adopt(balance: number): void {
		session = adoptBalance(session, balance);
		picker.clear();
		message = null;
		reenterSelection(null);
	}

	/** Recovery-reset round path: a finished hand goes back to stake selection. */
	function resetRound(): void {
		if (session.phase !== 'finished') return;
		const stake = session.stake;
		session = newHand(session);
		clearBotTimer();
		passBubbles.clear();
		picker.clear();
		message = null;
		reenterSelection(stake);
		refreshRestoredSelectionBalance();
	}

	/** Start the deferred account refresh once a stale restore reaches stake selection. */
	function refreshRestoredSelectionBalance(): void {
		if (!restoredBalanceStale || settlement.isGuestMode || session.phase !== 'selecting') return;
		void refreshRestoredBalance();
	}

	/** Refresh a bfcache-restored selection before its Deal control can be used. */
	async function refreshRestoredBalance(): Promise<void> {
		if (balanceRefreshInFlight) {
			balanceRefreshQueued = true;
			return;
		}
		balanceRefreshInFlight = true;
		restoredBalanceStale = true;
		render();
		try {
			for (;;) {
				balanceRefreshQueued = false;
				const balance = await settlement.refreshAccountBalance();
				if (balanceRefreshQueued) continue;
				if (session.phase !== 'selecting') {
					restoredBalanceStale = false;
					render();
					return;
				}
				restoredBalanceStale = balance === null;
				if (balance === null) {
					message = t('balanceRefreshFailed');
				} else {
					adopt(balance);
				}
				render();
				return;
			}
		} finally {
			balanceRefreshInFlight = false;
		}
	}

	/** Hand display order: strongest first (jokers left) — the reverse of the
	    engine's canonical order. */
	function displayOrder(view: LandlordTurnView): readonly LandlordCard[] {
		return [...view.hand].reverse();
	}

	function render(): void {
		const view = session.phase === 'selecting' ? null : viewFor(session.hand, 0);
		const analysis = view !== null && session.phase === 'playing' ? analyzeTurn(view) : null;
		const trickTurn =
			view !== null && session.phase === 'playing' && session.hand.phase === 'playing'
				? (session.hand.trick.turn as LandlordSeat)
				: null;
		const humanTurn =
			view !== null &&
			session.phase === 'playing' &&
			((session.hand.phase === 'bidding' && session.hand.turn === 0) ||
				(session.hand.phase === 'playing' && trickTurn === 0));
		const display = view !== null ? displayOrder(view) : [];
		const picked = view !== null ? picker.selected(display) : [];
		const check =
			humanTurn &&
			session.phase === 'playing' &&
			session.hand.phase === 'playing' &&
			picked.length > 0
				? checkAction(view!, { type: 'play', cards: picked })
				: null;

		settlement.syncBalance(session.balance);
		renderStakes();
		renderHand(display, picked);
		renderLead(view);
		renderKitty(view);
		renderMultiplier(view);
		renderRivals(view);
		renderBadges();
		renderYou(view, humanTurn);
		renderActions(view, humanTurn, analysis, check);
		renderResult();
		renderReadout(view, humanTurn, analysis, picked, check);
		renderGuestReset();
	}

	function renderStakes(): void {
		const selecting = session.phase === 'selecting';
		// Render-time phase toggle (W3): during a hand only the live state
		// (top-bar stake mirror, dock, lead) stays on screen; the board, Deal
		// and max-loss line belong to stake selection alone.
		if (stakesBoard) stakesBoard.hidden = !selecting;
		let anyAffordable = false;
		for (const [stake, button] of stakeButtons) {
			const error = stakeError(stake, session.balance);
			if (error === null) anyAffordable = true;
			button.disabled = !selecting || error !== null;
			button.setAttribute('aria-pressed', String(selecting && stake === session.stake));
			const reason = stakeReasons.get(stake);
			if (reason) {
				if (error === 'insufficient-balance') {
					reason.textContent = t('stakeNeedsChips', {
						amount: formatChips(64 * stake, locale),
					});
					reason.hidden = false;
					button.setAttribute('aria-describedby', reason.id);
				} else {
					reason.textContent = '';
					reason.hidden = true;
					button.removeAttribute('aria-describedby');
				}
			}
		}
		if (outOfChipsEl) outOfChipsEl.hidden = anyAffordable;
		if (dealBtn) {
			dealBtn.disabled =
				!selecting || session.stake === null || restoredBalanceStale || settlement.isBlocked;
		}
		const stakeText =
			session.stake === null
				? '—'
				: t('stakeReadout', { stake: formatChips(session.stake, locale) });
		for (const mirror of stakeMirrors) mirror.textContent = stakeText;
		// Effective stake for the max-loss explainer: the chosen or locked
		// stake, or the page's default while nothing is chosen.
		const maxLossStake = session.stake ?? STAKES[0];
		if (maxLossEl) {
			maxLossEl.textContent = t('maxLoss', { amount: formatChips(64 * maxLossStake, locale) });
		}
	}

	/** Reveal a card button only after its identity and accessible name exist. */
	function renderHand(display: readonly LandlordCard[], picked: readonly LandlordCard[]): void {
		const playable = session.phase === 'playing' && session.hand.phase === 'playing';
		for (let index = 0; index < cardButtons.length; index += 1) {
			const button = cardButtons[index]!;
			const card = display[index];
			const slot = button.querySelector('.card-slot');
			button.disabled = !card || !playable;
			if (!card) {
				button.hidden = true;
				button.dataset.cardId = '';
				button.removeAttribute('aria-label');
				button.setAttribute('aria-pressed', 'false');
				if (slot) setSlotState(slot, 'hidden');
				continue;
			}
			const id = landlordCardId(card);
			if (button.dataset.cardId !== id) {
				button.dataset.cardId = id;
				button.setAttribute('aria-label', getLandlordCardName(locale, card));
			}
			button.hidden = false;
			button.setAttribute('aria-pressed', String(picked.includes(card)));
			if (slot) setSlotState(slot, 'card', toSlotCard(card));
		}
		// Two explicit rows (cards 1–10 top, 11–20 bottom): the bottom row is
		// hidden at 10 cards or fewer, so no empty row or row gap remains.
		if (handBottomEl) handBottomEl.hidden = display.length <= 10;
	}

	function renderLead(view: LandlordTurnView | null): void {
		const lead =
			view !== null && (view.phase === 'playing' || view.phase === 'result')
				? view.trick.lead
				: null;
		if (leadAuthorEl) leadAuthorEl.textContent = lead ? seatName(lead.seat as LandlordSeat) : '—';
		if (leadComboEl) leadComboEl.textContent = lead ? comboLabel(lead.play.combo.category) : '—';
		// The visible lead count feeds the CSS overlap step: with it the band
		// computes `cardWidth + (count - 1) × step == band content width`, so
		// any legal play fits with no horizontal overflow at 1280 px or 390 px.
		// data-lead-overlap switches the band to the overlap regime (every gap
		// uses the formula); at five cards or fewer all gaps stay at 8 px.
		const leadCount = lead ? lead.play.cards.length : 0;
		if (leadCardsEl) {
			leadCardsEl.setAttribute('data-lead-count', String(leadCount));
			leadCardsEl.style.setProperty('--ll-lead-count', String(leadCount));
			if (leadCount > 5) leadCardsEl.setAttribute('data-lead-overlap', '');
			else leadCardsEl.removeAttribute('data-lead-overlap');
		}
		for (let index = 0; index < leadSlots.length; index += 1) {
			const slot = leadSlots[index]!;
			const card = lead?.play.cards[index];
			if (lead && card) {
				setSlotState(slot, 'card', toSlotCard(card));
				// The slots are generic <div>s: ARIA ignores an aria-label on
				// them, so each named slot also presents as an image.
				slot.setAttribute('role', 'img');
				slot.setAttribute('aria-label', getLandlordCardName(locale, card));
			} else {
				// Unused lead slots disappear entirely (never dashed "?"
				// placeholders); the fixed-height lead band keeps its shape and
				// the played combination stays centred.
				setSlotState(slot, 'hidden');
				slot.removeAttribute('role');
				slot.removeAttribute('aria-label');
			}
		}
		if (leadPromptEl) {
			const hand = session.phase === 'playing' ? session.hand : null;
			const waiting = hand !== null && hand.phase === 'playing' && hand.trick.lead === null;
			leadPromptEl.hidden = !waiting;
			leadPromptEl.textContent = waiting
				? (hand.trick.turn as LandlordSeat) === 0
					? t('leadPromptYou')
					: t('leadPromptRival', {
							name: seatName(hand.trick.turn as LandlordSeat),
						})
				: '';
		}
	}

	/** Kitty: face down while bidding and after an all-pass, face up from the
	    award until the result; hidden slots and backs carry no card name. */
	function renderKitty(view: LandlordTurnView | null): void {
		const revealed =
			view !== null && (view.phase === 'playing' || view.phase === 'result')
				? view.revealedKitty
				: null;
		for (let index = 0; index < kittySlots.length; index += 1) {
			const slot = kittySlots[index]!;
			const card = revealed?.[index];
			if (card) {
				setSlotState(slot, 'card', toSlotCard(card));
				// Generic div: the name needs role="img" to be announced.
				slot.setAttribute('role', 'img');
				slot.setAttribute('aria-label', getLandlordCardName(locale, card));
			} else {
				setSlotState(slot, 'facedown');
				slot.removeAttribute('role');
				slot.removeAttribute('aria-label');
			}
		}
	}

	/** Your multiplier: total from the engine fields, chip factors, and the
	    phase/role caption (leading with the cap notice whenever the chips
	    multiply out past the engine's capped hand multiplier). */
	function renderMultiplier(view: LandlordTurnView | null): void {
		const breakdown = view !== null ? multiplierBreakdown(view) : null;
		if (multiplierEl) multiplierEl.hidden = breakdown === null;
		if (breakdown === null) {
			if (multiplierTotalEl) multiplierTotalEl.textContent = '';
			if (multiplierChipsEl) multiplierChipsEl.replaceChildren();
			if (multiplierCaptionEl) multiplierCaptionEl.textContent = '';
			return;
		}
		if (multiplierTotalEl) multiplierTotalEl.textContent = `×${breakdown.total}`;
		if (multiplierChipsEl) {
			multiplierChipsEl.replaceChildren(
				...multiplierChipTexts(breakdown).map((chip) => {
					const span = root.ownerDocument.createElement('span');
					span.className = 'll-multiplier-chip';
					span.textContent = chip;
					return span;
				}),
			);
		}
		if (multiplierCaptionEl) {
			if (breakdown.capped) {
				// The Landlord's ×2 stays compact; a Farmer's ×1 adds nothing, so
				// the normal Farmer caption follows the cap notice instead.
				multiplierCaptionEl.textContent =
					breakdown.landlordFactor > 1
						? `${t('multiplierCappedPrefix')} · ${t('badgeLandlord')} ×${breakdown.landlordFactor}`
						: `${t('multiplierCappedPrefix')} · ${t('multiplierFarmer')}`;
			} else if (view!.phase === 'bidding') {
				multiplierCaptionEl.textContent = t('multiplierBidding');
			} else {
				multiplierCaptionEl.textContent =
					breakdown.landlordFactor > 1 ? t('multiplierLandlord') : t('multiplierFarmer');
			}
		}
	}

	function renderRivals(view: LandlordTurnView | null): void {
		for (const seat of [1, 2] as const) {
			const section = seatSections.get(seat);
			if (!section) continue;
			section.setAttribute(
				'data-active',
				String(
					view !== null &&
						session.phase === 'playing' &&
						((session.hand.phase === 'bidding' && session.hand.turn === seat) ||
							(session.hand.phase === 'playing' &&
								(session.hand.trick.turn as LandlordSeat) === seat)),
				),
			);
			const count = view !== null ? view.remaining[seat] : 17;
			const countEl = section.querySelector<HTMLElement>('[data-seat-count]');
			if (countEl) {
				countEl.textContent = String(count);
				if (count <= 2) countEl.setAttribute('data-low', 'true');
				else countEl.removeAttribute('data-low');
			}
			renderSeatBubble(section, seat, view);
		}
	}

	/** Bidding bubbles read the seat's latest bid record; trick bubbles use the
	    pass set; everywhere else (all-passed, result, selection) none show. */
	function renderSeatBubble(
		section: HTMLElement,
		seat: LandlordSeat,
		view: LandlordTurnView | null,
	): void {
		const bubble = section.querySelector<HTMLElement>('[data-seat-bubble]');
		if (!bubble) return;
		let text: string | null = null;
		if (view !== null && session.phase === 'playing' && view.phase === 'bidding') {
			const record = [...view.bidHistory].reverse().find((entry) => entry.seat === seat);
			if (record) text = record.value === 0 ? t('pass') : t('bubbleBid', { bid: record.value });
		} else if (
			view !== null &&
			session.phase === 'playing' &&
			view.phase === 'playing' &&
			passBubbles.has(seat)
		) {
			text = t('pass');
		}
		bubble.hidden = text === null;
		bubble.textContent = text ?? '';
	}

	/** Role badges on all three seats once the Landlord is chosen (result
	    included); none while bidding or after an all-pass. */
	function renderBadges(): void {
		let landlordSeat: LandlordSeat | null = null;
		if (session.phase === 'playing') {
			const hand = session.hand;
			if (hand.phase === 'playing' || hand.phase === 'result') landlordSeat = hand.landlordSeat;
		} else if (session.phase === 'finished' && session.hand.phase === 'result') {
			landlordSeat = session.hand.landlordSeat;
		}
		for (const seat of [0, 1, 2] as const) {
			const section = seatSections.get(seat);
			if (!section) continue;
			const badge = section.querySelector<HTMLElement>('[data-seat-badge]');
			if (!badge) continue;
			if (landlordSeat === null) {
				badge.hidden = true;
				badge.removeAttribute('data-role');
				continue;
			}
			const isLandlord = landlordSeat === seat;
			badge.hidden = false;
			badge.setAttribute('data-role', isLandlord ? 'landlord' : 'farmer');
			const art = badge.querySelector<HTMLImageElement>('[data-badge-art]');
			if (art) {
				art.src = isLandlord
					? '/images/fight-the-landlord/badge-landlord.webp'
					: '/images/fight-the-landlord/badge-farmer.webp';
			}
			const label = badge.querySelector<HTMLElement>('[data-badge-label]');
			if (label) label.textContent = isLandlord ? t('badgeLandlord') : t('badgeFarmer');
		}
	}

	/** The human seat near the hand: count plus the turn ring text. Human
	    time is unlimited — the seat only marks whose turn it is. */
	function renderYou(view: LandlordTurnView | null, humanTurn: boolean): void {
		const section = seatSections.get(0);
		if (!section) return;
		section.setAttribute('data-active', String(humanTurn));
		const count = view !== null ? view.remaining[0] : 17;
		const countEl = section.querySelector<HTMLElement>('[data-seat-count]');
		if (countEl) countEl.textContent = String(count);
	}

	function renderActions(
		view: LandlordTurnView | null,
		humanTurn: boolean,
		analysis: ReturnType<typeof analyzeTurn> | null,
		check: ReturnType<typeof checkAction> | null,
	): void {
		const bidding = session.phase === 'playing' && session.hand.phase === 'bidding';
		if (biddingBar) biddingBar.hidden = !bidding;
		if (biddingCaption) biddingCaption.hidden = !bidding;
		if (playBar) playBar.hidden = bidding;
		if (bidding) {
			const bids = analysis !== null && analysis.phase === 'bidding' ? analysis.bids : [];
			if (bidPassBtn) bidPassBtn.disabled = !bids.includes(0);
			for (const [value, button] of bidButtons) {
				button.disabled = !bids.includes(value as 0 | 1 | 2 | 3);
			}
		}
		if (playBtn) playBtn.disabled = !(humanTurn && check !== null && check.ok);
		if (passBtn)
			passBtn.disabled = !(
				humanTurn &&
				analysis !== null &&
				analysis.phase === 'playing' &&
				analysis.canPass
			);
		if (hintBtn) {
			hintBtn.disabled = !(
				humanTurn &&
				session.phase === 'playing' &&
				session.hand.phase === 'playing'
			);
		}
		if (newHandBtn) {
			newHandBtn.hidden = session.phase !== 'finished';
			newHandBtn.disabled = settlement.isBlocked;
		}
	}

	function renderResult(): void {
		const finished = session.phase === 'finished' ? session : null;
		if (resultEl) resultEl.hidden = finished === null;
		if (finished === null) return;
		const result = finished.hand.phase === 'result' ? finished.hand.result : null;
		if (result === null) return;
		if (resultWinnerEl) {
			resultWinnerEl.textContent = `${t(
				result.winningSide === 'landlord' ? 'resultLandlordWin' : 'resultFarmersWin',
			)} ${t(result.deltas[0]! > 0 ? 'resultYouWin' : 'resultYouLose')}`;
		}
		if (resultCountsEl) {
			resultCountsEl.textContent = result.remaining
				.map((count, seat) =>
					t('resultCountEntry', { name: seatName(seat as LandlordSeat), count }),
				)
				.join(' · ');
		}
		if (resultDeltaEl) resultDeltaEl.textContent = formatLandlordNet(locale, finished.netDelta);
		if (resultBalanceEl) resultBalanceEl.textContent = formatChips(finished.balance, locale);
		// The banner announces the final breakdown together with the outcome
		// (it lives inside the role="status" result region).
		if (resultMultiplierEl) {
			const breakdown = multiplierBreakdown(viewFor(finished.hand, 0));
			resultMultiplierEl.textContent =
				breakdown === null
					? ''
					: [
							`×${breakdown.total}`,
							...multiplierChipTexts(breakdown),
							...(breakdown.capped ? [t('multiplierCappedPrefix')] : []),
						].join(' · ');
		}
	}

	function renderReadout(
		view: LandlordTurnView | null,
		humanTurn: boolean,
		analysis: ReturnType<typeof analyzeTurn> | null,
		picked: readonly LandlordCard[],
		check: ReturnType<typeof checkAction> | null,
	): void {
		let text: string;
		if (settlement.statusMessage) {
			text = settlement.statusMessage;
		} else if (message) {
			text = message;
		} else if (session.phase === 'selecting') {
			text = t('readoutIdle');
		} else if (session.phase === 'finished') {
			text = t('readoutHandOver');
		} else if (session.hand.phase === 'all-passed') {
			text = t('readoutAllPassed');
		} else if (humanTurn && view !== null) {
			if (session.hand.phase === 'bidding') {
				text = t('readoutYourTurnBid');
			} else if (picked.length === 0) {
				// Leading cannot pass: lead-specific copy instead of "or pass".
				text =
					analysis !== null && analysis.phase === 'playing' && !analysis.canPass
						? t('readoutYourTurnLead')
						: t('readoutYourTurn');
			} else if (check !== null && check.ok && check.combo !== null) {
				const leadCombo = session.hand.trick.lead?.play.combo;
				// The readout's headline upset: only a rocket answers a bomb.
				text =
					leadCombo?.category === 'bomb' && check.combo.category === 'rocket'
						? t('readoutRocketBeatsBomb')
						: comboLabel(check.combo.category);
			} else if (check !== null && !check.ok) {
				text = t(LANDLORD_REJECTION_KEYS[check.reason]);
			} else {
				text = t('readoutYourTurn');
			}
		} else if (view !== null) {
			text = t('readoutRivalTurn', {
				name: seatName(
					view.phase === 'playing'
						? (view.trick.turn as LandlordSeat)
						: view.phase === 'bidding'
							? view.turn
							: 0,
				),
			});
		} else {
			text = t('readoutIdle');
		}
		if (readoutEl) readoutEl.textContent = text;
	}

	function renderGuestReset(): void {
		if (!guestResetBtn) return;
		const betweenHands = session.phase !== 'playing';
		guestResetBtn.hidden =
			!settlement.isGuestMode || !betweenHands || !canOfferGuestReset(true, session.balance);
		if (guestResetCaption) guestResetCaption.hidden = guestResetBtn.hidden;
	}

	// -- Interactions ---------------------------------------------------------

	for (const [stake, button] of stakeButtons) {
		button.addEventListener('click', () => {
			if (session.phase !== 'selecting' || stakeError(stake, session.balance) !== null) return;
			session = selectStake(session, stake);
			render();
		});
	}

	dealBtn?.addEventListener('click', () => {
		if (session.phase !== 'selecting' || session.stake === null || restoredBalanceStale) return;
		if (settlement.isBlocked) return;
		if (stakeError(session.stake, session.balance) !== null) return;
		// `random` resolves Math.random at call time so a seeded capture-phase
		// listener on this click controls the shuffle.
		const result = deal(session, random);
		if (!result.ok) return;
		session = result.session;
		passBubbles.clear();
		picker.clear();
		message = null;
		// After the shuffle has consumed the seeded randomness (the Playwright
		// journey installs it on this very click): one cue for the dealt fan.
		sound.play('deal');
		render();
		scheduleNextStep();
	});

	for (const [value, button] of bidButtons) {
		button.addEventListener('click', () => {
			if (
				session.phase !== 'playing' ||
				session.hand.phase !== 'bidding' ||
				session.hand.turn !== 0
			) {
				return;
			}
			applyAction(0, { type: 'bid', value: value as 1 | 2 | 3 });
		});
	}
	bidPassBtn?.addEventListener('click', () => {
		if (
			session.phase !== 'playing' ||
			session.hand.phase !== 'bidding' ||
			session.hand.turn !== 0
		) {
			return;
		}
		applyAction(0, { type: 'bid', value: 0 });
	});

	for (const [index, button] of cardButtons.entries()) {
		button.addEventListener('click', () => {
			if (session.phase !== 'playing' || session.hand.phase !== 'playing') return;
			const card = displayOrder(viewFor(session.hand, 0))[index];
			if (!card) return;
			picker.toggle(card);
			message = null;
			render();
		});
	}

	passBtn?.addEventListener('click', () => {
		if (
			session.phase !== 'playing' ||
			session.hand.phase !== 'playing' ||
			session.hand.trick.turn !== 0
		) {
			return;
		}
		applyAction(0, { type: 'pass' });
	});

	hintBtn?.addEventListener('click', () => {
		if (
			session.phase !== 'playing' ||
			session.hand.phase !== 'playing' ||
			session.hand.trick.turn !== 0
		) {
			return;
		}
		const action = suggestAction(viewFor(session.hand, 0), 'hint');
		if (action === null) return;
		if (action.type === 'pass') {
			// A pass recommendation leaves no stale picks behind: Play drops
			// back to disabled and the selection starts clean.
			picker.clear();
			message = t('readoutHintPass');
			render();
			return;
		}
		const check = checkAction(viewFor(session.hand, 0), action);
		picker.replaceFromHint(action.type === 'play' ? action.cards : []);
		const leadCombo = session.hand.trick.lead?.play.combo;
		// A rocket answering a bomb is the readout's headline upset — it outranks
		// the generic hint-pick text at the mockup's own moment.
		message =
			check.ok && check.combo !== null
				? leadCombo?.category === 'bomb' && check.combo.category === 'rocket'
					? t('readoutRocketBeatsBomb')
					: t('readoutHintPick', { combo: comboLabel(check.combo.category) })
				: null;
		render();
	});

	playBtn?.addEventListener('click', () => {
		if (
			session.phase !== 'playing' ||
			session.hand.phase !== 'playing' ||
			session.hand.trick.turn !== 0
		) {
			return;
		}
		const cards = picker.selected(displayOrder(viewFor(session.hand, 0)));
		if (cards.length === 0) return;
		applyAction(0, { type: 'play', cards });
	});

	newHandBtn?.addEventListener('click', () => {
		if (session.phase !== 'finished' || settlement.isBlocked) return;
		const stake = session.stake;
		session = newHand(session);
		clearBotTimer();
		passBubbles.clear();
		picker.clear();
		message = null;
		reenterSelection(stake);
		refreshRestoredSelectionBalance();
		render();
	});

	guestResetBtn?.addEventListener('click', () => {
		// Between hands only, re-checked at click time.
		if (!settlement.isGuestMode || session.phase === 'playing') return;
		if (!canOfferGuestReset(true, session.balance)) return;
		const stake = session.phase === 'finished' ? session.stake : null;
		if (session.phase === 'finished') {
			session = newHand(session);
		}
		clearBotTimer();
		passBubbles.clear();
		picker.clear();
		message = null;
		if (settlement.resetGuestBalance(session.balance)) {
			// Adoption pre-selects the default before this handler resumes;
			// restore the finished hand's stake when the reset makes it affordable.
			if (stake !== null && stakeError(stake, session.balance) === null) {
				session = selectStake(session, stake);
			}
			render();
		}
	});

	// The in-table mute control binds once through the shared preference, so
	// it stays in sync with the header toggle; its labels ship localized.
	// Unmuting runs inside the click gesture — the one chance to open the
	// audio context that gestures made while muted could not.
	bindSoundToggle(
		root.querySelector<HTMLButtonElement>('button[data-sound-toggle="fight-the-landlord"]'),
		(muted) => {
			if (!muted) sound.unlock();
		},
	);
	// The burst attribute is cleared by the CSS animation's own end event, so
	// re-renders and card toggles can never replay it.
	leadCardsEl?.addEventListener('animationend', () => leadCardsEl.removeAttribute('data-burst'));
	// Browsers only start audio from a user gesture; unlock() is cheap while
	// muted or already running, so the gesture listeners stay (re-)armed.
	const unlockAudio = () => sound.unlock();
	const view = root.ownerDocument.defaultView;
	view?.addEventListener('pointerdown', unlockAudio, { passive: true });
	view?.addEventListener('keydown', unlockAudio, { passive: true });
	// Abandoning the page must not leave a bot timer or a gesture listener alive.
	const onPageHide = (): void => {
		clearBotTimer();
		view?.removeEventListener('pointerdown', unlockAudio);
		view?.removeEventListener('keydown', unlockAudio);
	};
	// A back/forward-cache restore resurrects the playing session: re-arm the
	// gesture listeners the pagehide teardown removed, and if the restored
	// session sits on a bot's turn or the all-pass pause with no timer,
	// schedule exactly ONE next step (a human turn never needs one — human
	// time is unlimited).
	const onPageShow = (event: Event): void => {
		if (!(event as PageTransitionEvent).persisted) return;
		view?.addEventListener('pointerdown', unlockAudio, { passive: true });
		view?.addEventListener('keydown', unlockAudio, { passive: true });
		if (settlement.isGuestMode) {
			const bankroll = loadGuestBankroll(
				'fight-the-landlord',
				settlement.clientUserId,
				session.balance,
			);
			if (session.phase === 'playing' && stakeError(session.stake, bankroll) !== null) {
				// The refreshed bankroll no longer covers the locked stake: drop
				// the hand instead of resuming into a balance below zero.
				clearBotTimer();
				session = createTable(bankroll);
				picker.clear();
				passBubbles.clear();
				message = null;
				reenterSelection(null);
			} else if (session.phase === 'playing') {
				session = adoptBalance(session, bankroll);
			} else {
				adopt(bankroll);
			}
		} else {
			restoredBalanceStale = true;
			refreshRestoredSelectionBalance();
		}
		if (session.phase === 'playing' && botTimer === null) scheduleNextStep();
		render();
	};
	view?.addEventListener('pagehide', onPageHide);
	view?.addEventListener('pageshow', onPageShow);

	// Initialize from the controller's authoritative starting balance.
	session = createTable(settlement.startingBalance);
	reenterSelection(null);
	render();
	// Hydration marker for entry helpers: the init render deliberately paints
	// the very states SSR painted, so no DOM state alone distinguishes a
	// hydrated table from static markup.
	root.setAttribute('data-landlord-client', 'ready');
}

/**
 * Page entrypoint: locate the Fight the Landlord root and build the client
 * with the real settlement controller, timers and randomness.
 */
export function initLandlordClient(): void {
	if (typeof window === 'undefined') return;
	const root = document.getElementById('fight-the-landlord-root');
	if (!root) return;
	createLandlordClient({ root });
}
