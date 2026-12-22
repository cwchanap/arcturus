/**
 * Browser composition for the Big Two table: drives the pure table
 * transitions, renders the human `viewFor(hand, 0)` and public state, and
 * owns selection, sort, bot pacing and settlement wiring. Rendering is a
 * pure projection of (session, selection, sort, settlement status) — it
 * never schedules a turn, submits a settlement or plays a sound.
 */

import { celebrateWin, WIN_TIER_MULTIPLES } from '../celebration/index';
import type { Card } from '../cards';
import { setSlotState } from '../card-slot-utils';
import {
	BIG_TWO_CATEGORY_KEYS,
	BIG_TWO_REJECTION_KEYS,
	bigTwoTranslator,
	formatBigTwoNet,
	getBigTwoCardName,
	getBigTwoRivalName,
	type BigTwoRivalKey,
} from '../i18n/messages/big-two';
import { formatChips } from '../i18n/messages/common';
import { getDocumentLocale } from '../i18n/locale';
import { canOfferGuestReset, loadGuestBankroll } from '../public-game-session';
import { bindSoundToggle } from '../sound-preference';
import { createHandPicker } from '../shedding/hand-picker';
import {
	createPublicGameSettlementController,
	type PublicGameSettlementController,
} from '../wallet';
import { decompose, suggestAction, type BigTwoProfileId } from './bots';
import { analyzeTurn, checkAction, viewFor } from './game';
import { listCombos } from './rules';
import {
	STAKES,
	act,
	adoptBalance,
	createTable,
	deal,
	newHand,
	selectStake,
	stakeError,
	type TableSession,
} from './table';
import type {
	BigTwoAction,
	BigTwoCombo,
	BigTwoComboEntry,
	BigTwoRejection,
	BigTwoTurnView,
	SeatIndex,
} from './types';
import { bigTwoSound, type BigTwoSound } from './sound';

/** One rival action per timeout; the human never gets a timer. */
const BOT_DELAY_MS = 450;

/** Frozen rival personalities per seat; the human Hint uses the 'hint' profile. */
const BOT_PROFILES: Readonly<Record<Exclude<SeatIndex, 0>, BigTwoProfileId>> = {
	1: 'tight-aggressive',
	2: 'loose-aggressive',
	3: 'tight-passive',
};

const RIVAL_KEYS: Readonly<Record<Exclude<SeatIndex, 0>, BigTwoRivalKey>> = {
	1: 'rivalShark',
	2: 'rivalManiac',
	3: 'rivalRock',
};

/** Display corner glyph: engine ranks 11–14 become court letters here. */
function rankLabel(rank: Card['rank']): string {
	if (rank === 11) return 'J';
	if (rank === 12) return 'Q';
	if (rank === 13) return 'K';
	if (rank === 14) return 'A';
	return String(rank);
}

export interface BigTwoClientDependencies {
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
	sound?: BigTwoSound;
	/**
	 * Defaults to the real {@link celebrateWin}; injectable so tests can count
	 * win-effect invocations instead of overlay nodes (the real overlay is
	 * reused per celebration, so node counts cannot detect duplicates).
	 */
	celebrate?: typeof celebrateWin;
}

/**
 * Build the Big Two client for one page. Guests stay local; authenticated
 * rounds settle through {@link createPublicGameSettlementController}. The
 * settlement controller is injectable so tests can spy on `completeRound`.
 */
export function createBigTwoClient(deps: BigTwoClientDependencies): void {
	const root = deps.root;
	const locale = getDocumentLocale(root.ownerDocument);
	const t = bigTwoTranslator(locale);

	const dealBtn = document.getElementById('big-two-deal') as HTMLButtonElement | null;
	const passBtn = document.getElementById('big-two-pass') as HTMLButtonElement | null;
	const hintBtn = document.getElementById('big-two-hint') as HTMLButtonElement | null;
	const sortBtn = document.getElementById('big-two-sort') as HTMLButtonElement | null;
	const playBtn = document.getElementById('big-two-play') as HTMLButtonElement | null;
	const newHandBtn = document.getElementById('big-two-new-hand') as HTMLButtonElement | null;
	const readoutEl = document.getElementById('big-two-readout');
	const leadAuthorEl = document.getElementById('big-two-lead-author');
	const leadComboEl = document.getElementById('big-two-lead-combo');
	const leadPromptEl = document.getElementById('big-two-lead-prompt');
	const outOfChipsEl = document.getElementById('big-two-out-of-chips');
	const resultEl = document.getElementById('big-two-result');
	const resultWinnerEl = document.getElementById('big-two-result-winner');
	const resultCountsEl = document.getElementById('big-two-result-counts');
	const resultDeltaEl = document.getElementById('big-two-result-delta');
	const resultBalanceEl = document.getElementById('big-two-result-balance');
	const recoveryHost = document.getElementById('big-two-recovery-host');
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
	const leadSlots = [...root.querySelectorAll<Element>('#big-two-lead .card-slot')];
	const seatSections = new Map<number, HTMLElement>();
	for (const section of root.querySelectorAll<HTMLElement>('[data-seat]')) {
		const seat = Number(section.dataset.seat);
		if (Number.isFinite(seat)) seatSections.set(seat, section);
	}
	const cardButtons = [...root.querySelectorAll<HTMLButtonElement>('#big-two-hand .big-two-card')];

	const picker = createHandPicker<Card>((card) => `${card.rank}:${card.suit}`);

	let session: TableSession = createTable(0);
	let sortCombo = false;
	/** Transient readout text (hint advice, a rejected play); null = live feedback. */
	let message: string | null = null;
	let botTimer: unknown = null;
	/** A bfcache-restored selection cannot deal until the account balance refresh resolves. */
	let restoredBalanceStale = false;
	let balanceRefreshInFlight = false;
	let balanceRefreshQueued = false;
	/** Seats that passed and have not acted since; cleared when the trick resets. */
	const passBubbles = new Set<SeatIndex>();

	const schedule: (callback: () => void, delay: number) => unknown =
		deps.schedule ?? ((callback: () => void, delay: number) => setTimeout(callback, delay));
	const cancel: (handle: unknown) => void =
		deps.cancel ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
	const random = deps.random ?? (() => Math.random());
	const sound = deps.sound ?? bigTwoSound;
	const celebrate = deps.celebrate ?? celebrateWin;

	/**
	 * Guest rounds persist locally; authenticated rounds settle through the
	 * shared wallet controller. Its callbacks reference the hoisted helpers
	 * below, which only run once initialization has finished.
	 */
	const settlement = (deps.createSettlement ?? createPublicGameSettlementController)({
		gameKey: 'big-two',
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

	function seatName(seat: SeatIndex): string {
		return seat === 0 ? t('you') : getBigTwoRivalName(locale, RIVAL_KEYS[seat]);
	}

	function comboLabel(combo: BigTwoCombo): string {
		return t(BIG_TWO_CATEGORY_KEYS[combo.category]);
	}

	function clearBotTimer(): void {
		if (botTimer === null) return;
		cancel(botTimer);
		botTimer = null;
	}

	/**
	 * One timeout for the pending bot turn, capturing that immutable hand
	 * object. The callback returns immediately when the phase is no longer
	 * active or the hand reference has changed (new deal, adoption, finish).
	 */
	function scheduleBotTurn(): void {
		if (session.phase !== 'playing') return;
		const seat = session.hand.trick.turn as SeatIndex;
		if (seat === 0) return;
		const hand = session.hand;
		clearBotTimer();
		botTimer = schedule(() => {
			if (session.phase !== 'playing' || session.hand !== hand) return;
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
	function applyAction(seat: SeatIndex, action: BigTwoAction): void {
		if (session.phase !== 'playing') return;
		const leadBefore = session.hand.trick.lead;
		const result = act(session, seat, action);
		if (!result.ok) {
			// An active hand can only reject with the engine's reasons; the table
			// level 'no-active-hand' is already excluded by the phase guard above.
			if (seat === 0) {
				message = t(BIG_TWO_REJECTION_KEYS[result.reason as BigTwoRejection]);
			}
			render();
			return;
		}
		const finished = result.settlement;
		session = result.session;
		if (seat === 0 || finished !== null) picker.clear();
		// Bubble lifecycle (spec: a Pass bubble lasts until that seat next acts
		// or the trick resets) is updated only here; render reads the set.
		if (action.type === 'pass') passBubbles.add(seat);
		else passBubbles.delete(seat);
		if (
			leadBefore !== null &&
			result.session.phase === 'playing' &&
			result.session.hand.trick.lead === null
		) {
			passBubbles.clear();
		}
		message = null;
		// The transition succeeded; the table hears the pass or the play.
		sound.play(action.type === 'pass' ? 'pass' : 'play');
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
		scheduleBotTurn();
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
		// Back in stake selection: the combo sort must not leak into the next
		// hand's fan (same rule as the Deal boundary and New Hand).
		sortCombo = false;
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

	/** Cards for display: rank order is the engine order; combo order flattens decompose. */
	function displayOrder(
		view: BigTwoTurnView,
		combos?: readonly BigTwoComboEntry[],
	): readonly Card[] {
		if (!sortCombo) return view.hand;
		return decompose(combos ?? listCombos(view.hand), view.hand.length).flatMap((entry) => [
			...entry.cards,
		]);
	}

	function render(): void {
		const view = session.phase === 'selecting' ? null : viewFor(session.hand, 0);
		const analysis = view !== null && session.phase === 'playing' ? analyzeTurn(view) : null;
		const humanTurn = analysis !== null && view!.trick.turn === 0;
		const display = view !== null ? displayOrder(view, analysis?.combos) : [];
		const picked = view !== null ? picker.selected(display) : [];
		const check =
			humanTurn && picked.length > 0 ? checkAction(view!, { type: 'play', cards: picked }) : null;

		settlement.syncBalance(session.balance);
		renderStakes();
		renderHand(display, picked);
		renderLead(view);
		renderRivals(view);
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
			button.setAttribute('aria-pressed', String(stake === session.stake));
			const reason = stakeReasons.get(stake);
			if (reason) {
				if (error === 'insufficient-balance') {
					reason.textContent = t('stakeNeedsChips', {
						amount: formatChips(39 * stake, locale),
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
			dealBtn.disabled = !selecting || session.stake === null || restoredBalanceStale;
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
			maxLossEl.textContent = t('maxLoss', { amount: formatChips(39 * maxLossStake, locale) });
		}
	}

	/** Reveal a card button only after its identity and accessible name exist. */
	function renderHand(display: readonly Card[], picked: readonly Card[]): void {
		for (let index = 0; index < cardButtons.length; index += 1) {
			const button = cardButtons[index]!;
			const card = display[index];
			const slot = button.querySelector('.card-slot');
			button.disabled = !card || session.phase !== 'playing';
			if (!card) {
				button.hidden = true;
				button.dataset.cardId = '';
				button.removeAttribute('aria-label');
				button.setAttribute('aria-pressed', 'false');
				if (slot) setSlotState(slot, 'placeholder');
				continue;
			}
			const id = `${card.rank}:${card.suit}`;
			if (button.dataset.cardId !== id) {
				button.dataset.cardId = id;
				button.setAttribute('aria-label', getBigTwoCardName(locale, card));
			}
			button.hidden = false;
			button.setAttribute('aria-pressed', String(picked.includes(card)));
			if (slot) {
				setSlotState(slot, 'card', { rank: rankLabel(card.rank), suit: card.suit });
			}
		}
	}

	function renderLead(view: BigTwoTurnView | null): void {
		const lead = view?.trick.lead ?? null;
		if (leadAuthorEl) leadAuthorEl.textContent = lead ? seatName(lead.seat as SeatIndex) : '—';
		if (leadComboEl) leadComboEl.textContent = lead ? comboLabel(lead.play.combo) : '—';
		for (let index = 0; index < leadSlots.length; index += 1) {
			const slot = leadSlots[index]!;
			const card = lead?.play.cards[index];
			if (lead && card) {
				setSlotState(slot, 'card', { rank: rankLabel(card.rank), suit: card.suit });
			} else {
				// Unused lead slots disappear entirely (never dashed "?"
				// placeholders); the fixed-height lead band keeps its shape and
				// the played combination stays centred.
				setSlotState(slot, 'hidden');
			}
		}
		if (leadPromptEl) {
			const waiting = view !== null && session.phase === 'playing' && view.trick.lead === null;
			leadPromptEl.hidden = !waiting;
			leadPromptEl.textContent = waiting
				? view!.trick.turn === 0
					? t('leadPromptYou')
					: t('leadPromptRival', { name: seatName(view!.trick.turn as SeatIndex) })
				: '';
		}
	}

	function renderRivals(view: BigTwoTurnView | null): void {
		for (const seat of [1, 2, 3] as const) {
			const section = seatSections.get(seat);
			if (!section) continue;
			section.setAttribute(
				'data-active',
				String(view !== null && session.phase === 'playing' && view.trick.turn === seat),
			);
			const count = view !== null ? view.remaining[seat] : 13;
			const countEl = section.querySelector<HTMLElement>('[data-seat-count]');
			if (countEl) {
				countEl.textContent = String(count);
				if (count <= 3) countEl.setAttribute('data-low', 'true');
				else countEl.removeAttribute('data-low');
			}
			const bubble = section.querySelector<HTMLElement>('[data-seat-pass]');
			if (bubble) bubble.hidden = !(session.phase === 'playing' && passBubbles.has(seat));
		}
	}

	/** The human seat near the hand: count plus the turn ring text. Human
	    time is unlimited — the seat only marks whose turn it is. */
	function renderYou(view: BigTwoTurnView | null, humanTurn: boolean): void {
		const section = seatSections.get(0);
		if (!section) return;
		section.setAttribute('data-active', String(humanTurn));
		const count = view !== null ? view.remaining[0] : 13;
		const countEl = section.querySelector<HTMLElement>('[data-seat-count]');
		if (countEl) countEl.textContent = String(count);
	}

	function renderActions(
		view: BigTwoTurnView | null,
		humanTurn: boolean,
		analysis: ReturnType<typeof analyzeTurn> | null,
		check: ReturnType<typeof checkAction> | null,
	): void {
		if (playBtn) playBtn.disabled = !(humanTurn && check !== null && check.ok);
		if (passBtn) passBtn.disabled = !(humanTurn && analysis !== null && analysis.canPass);
		if (hintBtn) hintBtn.disabled = !humanTurn;
		if (sortBtn) {
			sortBtn.disabled = view === null;
			sortBtn.setAttribute('aria-pressed', String(sortCombo));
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
		const result = finished.hand.result;
		if (!result) return;
		if (resultWinnerEl) {
			resultWinnerEl.textContent =
				result.winner === 0
					? t('resultYouWin')
					: t('resultRivalWin', { name: seatName(result.winner) });
		}
		if (resultCountsEl) {
			resultCountsEl.textContent = result.remaining
				.map((count, seat) => t('resultCountEntry', { name: seatName(seat as SeatIndex), count }))
				.join(' · ');
		}
		if (resultDeltaEl) resultDeltaEl.textContent = formatBigTwoNet(locale, finished.netDelta);
		if (resultBalanceEl) resultBalanceEl.textContent = formatChips(finished.balance, locale);
	}

	function renderReadout(
		view: BigTwoTurnView | null,
		humanTurn: boolean,
		analysis: ReturnType<typeof analyzeTurn> | null,
		picked: readonly Card[],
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
		} else if (humanTurn && view !== null) {
			if (picked.length === 0) {
				// Leading cannot pass: lead-specific copy instead of "or pass".
				text =
					analysis !== null && !analysis.canPass ? t('readoutYourTurnLead') : t('readoutYourTurn');
			} else if (check !== null && check.ok && check.combo !== null) {
				const leadCombo = view.trick.lead?.play.combo;
				text = leadCombo
					? t('readoutBeats', { pick: comboLabel(check.combo), lead: comboLabel(leadCombo) })
					: comboLabel(check.combo);
			} else if (check !== null && !check.ok) {
				text = t(BIG_TWO_REJECTION_KEYS[check.reason]);
			} else {
				text = t('readoutYourTurn');
			}
		} else if (view !== null) {
			text = t('readoutRivalTurn', { name: seatName(view.trick.turn as SeatIndex) });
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
		if (stakeError(session.stake, session.balance) !== null) return;
		// `random` resolves Math.random at call time so a seeded capture-phase
		// listener on this click controls the shuffle.
		const result = deal(session, random);
		if (!result.ok) return;
		session = result.session;
		// EVERY successful deal opens in rank order — the ordinary New Hand
		// path, a guest reset and a settlement-recovery reset all pass here.
		sortCombo = false;
		passBubbles.clear();
		picker.clear();
		message = null;
		// After the shuffle has consumed the seeded randomness (the Playwright
		// journey installs it on this very click): one cue for the dealt fan.
		sound.play('deal');
		render();
		scheduleBotTurn();
	});

	for (const [index, button] of cardButtons.entries()) {
		button.addEventListener('click', () => {
			if (session.phase !== 'playing') return;
			const card = displayOrder(viewFor(session.hand, 0))[index];
			if (!card) return;
			picker.toggle(card);
			message = null;
			render();
		});
	}

	passBtn?.addEventListener('click', () => {
		if (session.phase !== 'playing' || session.hand.trick.turn !== 0) return;
		applyAction(0, { type: 'pass' });
	});

	hintBtn?.addEventListener('click', () => {
		if (session.phase !== 'playing' || session.hand.trick.turn !== 0) return;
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
		picker.replaceFromHint(action.cards);
		message =
			check.ok && check.combo !== null
				? t('readoutHintPick', { combo: comboLabel(check.combo) })
				: null;
		render();
	});

	sortBtn?.addEventListener('click', () => {
		if (session.phase === 'selecting') return;
		sortCombo = !sortCombo;
		render();
	});

	playBtn?.addEventListener('click', () => {
		if (session.phase !== 'playing' || session.hand.trick.turn !== 0) return;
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
		sortCombo = false;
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
			// Selection again: clear the sort state here too, so the (disabled)
			// Sort button stops announcing pressed before the next deal.
			sortCombo = false;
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
		root.querySelector<HTMLButtonElement>('button[data-sound-toggle="big-two"]'),
		(muted) => {
			if (!muted) sound.unlock();
		},
	);
	// Browsers only start audio from a user gesture. The listeners persist:
	// `unlock()` is cheap while muted or already running, and a player who
	// starts muted must keep an unlock path for after they unmute.
	const unlockAudio = () => sound.unlock();
	const view = root.ownerDocument.defaultView;
	view?.addEventListener('pointerdown', unlockAudio, { passive: true });
	view?.addEventListener('keydown', unlockAudio, { passive: true });
	// Abandoning the page must not leave a bot timer or a gesture listener alive.
	view?.addEventListener('pagehide', () => {
		clearBotTimer();
		view.removeEventListener('pointerdown', unlockAudio);
		view.removeEventListener('keydown', unlockAudio);
	});
	// A back/forward-cache restore resurrects the playing session: re-arm the
	// gesture listeners the pagehide teardown removed, and if the restored
	// session sits on a bot's turn with no timer, schedule exactly ONE bot
	// turn (a human turn never needs one — human time is unlimited).
	view?.addEventListener('pageshow', (event) => {
		if (!(event as PageTransitionEvent).persisted) return;
		view.addEventListener('pointerdown', unlockAudio, { passive: true });
		view.addEventListener('keydown', unlockAudio, { passive: true });
		if (settlement.isGuestMode) {
			const bankroll = loadGuestBankroll('big-two', settlement.clientUserId, session.balance);
			if (session.phase === 'playing' && stakeError(session.stake, bankroll) !== null) {
				// The refreshed bankroll no longer covers the locked stake: drop
				// the hand instead of resuming into a balance below zero.
				clearBotTimer();
				session = createTable(bankroll);
				picker.clear();
				passBubbles.clear();
				message = null;
				sortCombo = false;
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
		if (session.phase === 'playing' && botTimer === null) scheduleBotTurn();
		render();
	});

	// Initialize from the controller's authoritative starting balance.
	session = createTable(settlement.startingBalance);
	reenterSelection(null);
	render();
}

/**
 * Page entrypoint: locate the Big Two root and build the client with the
 * real settlement controller, timers and randomness.
 */
export function initBigTwoClient(): void {
	if (typeof window === 'undefined') return;
	const root = document.getElementById('big-two-root');
	if (!root) return;
	createBigTwoClient({ root });
}
