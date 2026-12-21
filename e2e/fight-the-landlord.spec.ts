import { expect, test, type Page } from '@playwright/test';
import { suggestAction } from '../src/lib/fight-the-landlord/bots';
import { applyAction, createLandlordHand, viewFor } from '../src/lib/fight-the-landlord/game';
import {
	getLandlordCardName,
	landlordTranslator,
} from '../src/lib/i18n/messages/fight-the-landlord';
import type {
	LandlordAction,
	LandlordCard,
	LandlordHandState,
	LandlordSeat,
} from '../src/lib/fight-the-landlord/types';

// A seeded hand takes up to ~10 hint-driven human turns (bots pace at
// 450 ms each) plus a real settlement round trip; generous but finite.
// Shared by the test timeout and the settlement-response wait (finding 8:
// a slow but valid hand must not time out the wait before settlement).
const JOURNEY_TIMEOUT_MS = 120_000;
test.setTimeout(JOURNEY_TIMEOUT_MS);

/** A rival turn can stack a few 450 ms timeouts before the human acts again. */
const HUMAN_TURN_TIMEOUT = 15_000;
/** Any live hand ends well within this many hint-driven human turns. */
const MAX_HUMAN_TURNS = 30;
/** A valid badge image can still be decoding when the award first renders;
    the bounded poll absorbs that, a genuinely broken badge fails inside it. */
const BADGE_LOAD_TIMEOUT = 10_000;
const SETTLE_ROUTE = '**/api/wallet/settle';

/**
 * Journey seeds from the HPA-1066 task 7 brief, committed verbatim. Each was
 * replayed offline through `createLandlordHand` + `applyAction` +
 * `suggestAction` (Shark 'tight-aggressive', Maniac 'loose-aggressive') with
 * the exact generator the Deal-click seeding installs below — 53 shuffle
 * draws plus 1 starting-seat draw, everything the deal consumes.
 */
const SEED_BID_STATE = 64; // Shark bids 1, Maniac passes; you hold both jokers
const SEED_LANDLORD_WIN = 5161; // your 3 beats the Shark's 2 (×6); the Maniac bombs at ×12; the rocket ends it at +24
const SEED_FARMER_WIN = 1; // you pass, Shark bids 1, Maniac wins at 2; the Shark goes out first; +2
const SEED_ALL_PASS = 2631; // Maniac, you and the Shark all pass
const BASE_STAKE = 5;
/** The routed settlement authority deliberately disagrees with the local
    +10 arithmetic (at stake 5) by this much, so balance ADOPTION is the
    only way the displayed figure can match. */
const SERVER_SETTLE_EXTRA = 137;

/** English accessible card names for a played set, in play order. */
function cardNames(cards: readonly LandlordCard[]): string[] {
	return cards.map((card) => getLandlordCardName('en', card));
}

/**
 * Offline replay of the seeded Landlord-win hand (seed 5161, bid 3) through
 * the SAME engine, bot profiles and deal LCG the page runs. It yields the
 * EXACT English names of the journey's three scripted leads — the opening
 * 8-card airplane, the Shark's 6-card straight and the Maniac's bomb — so
 * `assertLongLead` can demand those names verbatim instead of any nonempty
 * label. The straight and the bomb are each FACED on a human turn exactly
 * once (per the task-7 offline replay), so both checkpoints are mandatory.
 */
function replayLandlordWinLeads(): { airplane: string[]; straight: string[]; bomb: string[] } {
	let lcgState = SEED_LANDLORD_WIN >>> 0;
	const lcg = (): number => {
		lcgState = (Math.imul(lcgState, 1664525) + 1013904223) >>> 0;
		return lcgState / 4294967296;
	};
	const profiles: Record<1 | 2, 'tight-aggressive' | 'loose-aggressive'> = {
		1: 'tight-aggressive',
		2: 'loose-aggressive',
	};
	let hand: LandlordHandState = createLandlordHand(lcg);
	while (hand.phase === 'bidding') {
		const seat = hand.turn;
		const action: LandlordAction | null =
			seat === 0
				? { type: 'bid', value: 3 }
				: suggestAction(viewFor(hand, seat), profiles[seat as 1 | 2]);
		if (!action) throw new Error(`seed ${SEED_LANDLORD_WIN}: the replayed bid stalled`);
		const result = applyAction(hand, seat, action);
		if (!result.ok) throw new Error(`seed ${SEED_LANDLORD_WIN}: the replayed bid was rejected`);
		hand = result.state;
	}
	const leads = { airplane: [] as string[], straight: [] as string[], bomb: [] as string[] };
	let facedStraights = 0;
	let facedBombs = 0;
	while (hand.phase === 'playing') {
		const seat = hand.trick.turn as LandlordSeat;
		const lead = hand.trick.lead;
		const action = suggestAction(
			viewFor(hand, seat),
			seat === 0 ? 'hint' : profiles[seat as 1 | 2],
		);
		if (!action) throw new Error(`seed ${SEED_LANDLORD_WIN}: the replayed trick stalled`);
		if (seat === 0) {
			if (lead === null) {
				// The human leads three times in this hand; only the first
				// lead is the scripted 8-card airplane.
				if (leads.airplane.length === 0 && action.type === 'play') {
					leads.airplane = cardNames(action.cards);
				}
			} else if (lead.play.combo.category === 'straight') {
				facedStraights += 1;
				leads.straight = cardNames(lead.play.cards);
			} else if (lead.play.combo.category === 'bomb') {
				facedBombs += 1;
				leads.bomb = cardNames(lead.play.cards);
			}
		}
		const result = applyAction(hand, seat, action);
		if (!result.ok) throw new Error(`seed ${SEED_LANDLORD_WIN}: the replayed trick was rejected`);
		hand = result.state;
	}
	if (facedStraights !== 1 || facedBombs !== 1 || leads.airplane.length !== 8) {
		throw new Error(
			`seed ${SEED_LANDLORD_WIN} no longer replays the scripted leads ` +
				`(airplane ${leads.airplane.length}, straight ×${facedStraights}, bomb ×${facedBombs})`,
		);
	}
	return leads;
}

const SEED_L_LEADS = replayLandlordWinLeads();

/** `'1,145 chips'` → 1145; throws on anything without digits. */
function parseChips(text: string | null): number {
	const digits = (text ?? '').replace(/[^0-9]/g, '');
	if (!digits) throw new Error(`no chip amount in ${text ?? 'empty'}`);
	return Number(digits);
}

/**
 * Seeds exactly the deal. The client resolves `Math.random` at call time
 * inside its own Deal click listener, so a ONE-SHOT capture-phase listener
 * (capture always precedes target-phase listeners) replaces `Math.random` on
 * the first Deal click with the verified LCG — advance THEN return per draw,
 * 54 draws for the Fisher–Yates pass over 54 cards (53) plus the starting
 * seat (1) — and restores the original `Math.random` immediately after the
 * 54th draw, so a later all-pass redeal uses normal randomness.
 */
async function installSeededDeal(page: Page, seed: number): Promise<void> {
	await page.addInitScript((seed) => {
		document.addEventListener(
			'click',
			function handler(event) {
				const target = event.target;
				if (!(target instanceof HTMLElement) || target.id !== 'fight-the-landlord-deal') return;
				document.removeEventListener('click', handler, true);
				const original = Math.random;
				let state = seed;
				let draws = 0;
				Math.random = () => {
					state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
					draws += 1;
					if (draws === 54) Math.random = original;
					return state / 4294967296;
				};
			},
			true,
		);
	}, seed);
}

/** Attach a PNG screenshot of the page for the parity/locale pass. */
async function screenshot(
	page: Page,
	name: string,
	options: { fullPage?: boolean } = {},
): Promise<void> {
	await test
		.info()
		.attach(name, { body: await page.screenshot(options), contentType: 'image/png' });
}

/** Pick a stake through the real board, then deal with whatever RNG is
 * installed. Readiness is the client's own hydration marker: the init render
 * deliberately paints the same states SSR painted (a fresh selection even
 * pre-selects the default stake), so no DOM state alone proves the table is
 * interactive — the client stamps `data-landlord-client="ready"` after its
 * first render. Once it has landed exactly ONE click reaches the hydrated
 * listener — no retry, so a hydration regression fails loudly. */
async function chooseStakeAndDeal(page: Page, stake: number): Promise<void> {
	const stakeButton = page.locator(`button[data-stake="${stake}"]`);
	await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
		'data-landlord-client',
		'ready',
	);
	await stakeButton.click();
	await expect(stakeButton).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('#fight-the-landlord-deal')).toBeEnabled();
	await page.locator('#fight-the-landlord-deal').click();
}

/** Guests start from the lobby (per the brief) with an empty storage state. */
async function enterFromLobby(page: Page): Promise<number> {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await page.locator('a[href="/games/fight-the-landlord"]').click();
	await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute('data-guest-mode', 'true');
	await expect(page.getByTestId('chip-balance')).toContainText('chips');
	return parseChips(await page.getByTestId('chip-balance').textContent());
}

/** Signed-in journeys navigate straight to the table (global-setup session). */
async function gotoSignedInTable(page: Page): Promise<number> {
	await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
		'data-guest-mode',
		'false',
	);
	await expect(page.getByTestId('chip-balance')).toContainText('chips');
	return parseChips(await page.getByTestId('chip-balance').textContent());
}

/** Signed-in FARMER journeys start at the lobby like the guests (spec
    acceptance: both hands "from the lobby"): the Fight the Landlord lobby
    card link must exist, be visible, and point at the table route. */
async function enterSignedInFromLobby(page: Page): Promise<number> {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	const lobbyCard = page.locator('a[href="/games/fight-the-landlord"]');
	await expect(lobbyCard).toHaveAttribute('href', '/games/fight-the-landlord');
	await expect(lobbyCard).toBeVisible();
	await lobbyCard.click();
	await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
		'data-guest-mode',
		'false',
	);
	await expect(page.getByTestId('chip-balance')).toContainText('chips');
	return parseChips(await page.getByTestId('chip-balance').textContent());
}

/**
 * Every shown lead card is REALLY painted and named: its box is non-zero,
 * nothing between the slot and the lead band hides it (opacity > 0,
 * visibility, display — `elementFromPoint` alone can hit `opacity: 0`),
 * it lies inside the lead band, the centre of its exposed strip (the part
 * the DOM-later neighbour does not paint over) hit-tests back to the slot,
 * and the accessible name is the EXACT card name from the offline replay
 * of the same seed — plus the band never scrolls: `scrollWidth <=
 * clientWidth`, however long the combination.
 */
async function assertLongLead(page: Page, expectedNames: string[]): Promise<void> {
	const leadCards = page.locator(
		'#fight-the-landlord-lead-cards .card-slot[data-slot-state="card"]',
	);
	await expect(leadCards).toHaveCount(expectedNames.length);
	const state = await page.evaluate(() => {
		document.querySelector('astro-dev-toolbar')?.remove();
		const band = document.getElementById('fight-the-landlord-lead');
		const cards = document.getElementById('fight-the-landlord-lead-cards');
		const shown = cards
			? [...cards.querySelectorAll<HTMLElement>('.card-slot[data-slot-state="card"]')]
			: [];
		// elementFromPoint needs on-screen points: bring the band into view
		// (vertical scrolling is acceptable; the paint checks are horizontal).
		band?.scrollIntoView({ block: 'nearest' });
		const bandRect = band?.getBoundingClientRect();
		return {
			bandOverflow: band ? band.scrollWidth - band.clientWidth : Number.POSITIVE_INFINITY,
			cardsOverflow: cards ? cards.scrollWidth - cards.clientWidth : Number.POSITIVE_INFINITY,
			slots: shown.map((slot, index) => {
				const rect = slot.getBoundingClientRect();
				const next = shown[index + 1]?.getBoundingClientRect();
				const strip = next ? next.left - rect.left : rect.width;
				const hit = document.elementFromPoint(
					rect.left + Math.min(strip / 2, rect.width / 2),
					rect.top + rect.height / 2,
				);
				// `elementFromPoint` can still hit an `opacity: 0` element:
				// demand every layer from the slot up to (and including) the
				// lead band is actually visible.
				const hiddenLayer = (() => {
					let node: Element | null = slot;
					while (node) {
						const style = getComputedStyle(node);
						if (
							style.display === 'none' ||
							style.visibility === 'hidden' ||
							!(Number.parseFloat(style.opacity) > 0)
						) {
							return `${node.tagName.toLowerCase()}${
								node.className.toString() ? `.${node.className.toString()}` : ''
							} (${style.display} / ${style.visibility} / opacity ${style.opacity})`;
						}
						if (node === band) return null;
						node = node.parentElement;
					}
					return 'the lead band is not among the slot ancestors';
				})();
				return {
					label: slot.getAttribute('aria-label') ?? '',
					role: slot.getAttribute('role') ?? '',
					hiddenLayer,
					zeroBox: rect.width === 0 || rect.height === 0,
					outsideBand:
						bandRect === undefined ||
						rect.left < bandRect.left ||
						rect.right > bandRect.right ||
						rect.top < bandRect.top ||
						rect.bottom > bandRect.bottom,
					exposedStripPx: strip,
					hit:
						hit === null
							? 'nothing'
							: slot === hit || slot.contains(hit)
								? 'self'
								: hit.className.toString() || hit.tagName,
				};
			}),
		};
	});
	expect(state.bandOverflow).toBeLessThanOrEqual(0);
	expect(state.cardsOverflow).toBeLessThanOrEqual(0);
	expect(state.slots.map((slot) => slot.label)).toEqual(expectedNames);
	// The named lead slots are generic divs: each presents as an image so
	// assistive tech actually announces the card name.
	for (const [index, slot] of state.slots.entries()) {
		expect(slot.role, `lead slot ${index} (${slot.label}) has no role="img"`).toBe('img');
	}
	for (const [index, slot] of state.slots.entries()) {
		expect(slot.zeroBox, `lead slot ${index} (${slot.label}) has a zero box`).toBe(false);
		expect(slot.outsideBand, `lead slot ${index} (${slot.label}) sits outside the lead band`).toBe(
			false,
		);
		expect(
			slot.exposedStripPx,
			`lead slot ${index} (${slot.label}) has no exposed strip`,
		).toBeGreaterThan(0);
		expect(
			slot.hit,
			`lead slot ${index} (${slot.label}) is not painted (elementFromPoint hit ${slot.hit})`,
		).toBe('self');
		expect(
			slot.hiddenLayer,
			`lead slot ${index} (${slot.label}) is not painted: ${slot.hiddenLayer}`,
		).toBeNull();
	}
}

/**
 * Drive every human trick turn through the real UI until the result appears:
 * Hint either selects a playable combo (then Play) or recommends passing
 * (then Pass). Bounded so a broken table can never hang the run. Optional
 * hooks fire at the brief's scripted moments BEFORE the generic hint step;
 * a hook may return 'played'/'passed' when it committed the turn itself.
 * Returns how many times each scripted hook fired so the caller can make
 * the checkpoints mandatory instead of optional.
 */
async function driveLandlordTricks(
	page: Page,
	checkpoints: {
		onFaceStraight?: () => Promise<void>;
		onFaceBomb?: () => Promise<'played' | 'passed' | void>;
	} = {},
): Promise<{ straight: number; bomb: number }> {
	const hint = page.locator('#fight-the-landlord-hint');
	const picked = page.locator('#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]');
	const result = page.locator('#fight-the-landlord-result');
	const fired = { straight: 0, bomb: 0 };
	for (let turn = 0; turn < MAX_HUMAN_TURNS; turn += 1) {
		if (await result.isVisible()) return fired;
		// A hand can finish on a BOT's play 450 ms after the human's last
		// action (seed F ends with the Shark going out), so the result may
		// land while the hint is still disabled — poll both states instead of
		// waiting on the hint alone.
		const deadline = Date.now() + HUMAN_TURN_TIMEOUT;
		for (;;) {
			if (await result.isVisible()) return fired;
			if (await hint.isEnabled()) break;
			if (Date.now() > deadline) throw new Error('your trick turn never came');
			await page.waitForTimeout(100);
		}
		const combo = (
			(await page.locator('#fight-the-landlord-lead-combo').textContent()) ?? ''
		).trim();
		if (combo === 'Straight' && checkpoints.onFaceStraight) {
			fired.straight += 1;
			await checkpoints.onFaceStraight();
		} else if (combo === 'Bomb' && checkpoints.onFaceBomb) {
			fired.bomb += 1;
			const handled = await checkpoints.onFaceBomb();
			if (handled) continue;
		}
		await hint.click();
		if ((await picked.count()) > 0) {
			await page.locator('#fight-the-landlord-play').click();
		} else {
			await page.locator('#fight-the-landlord-pass').click();
		}
	}
	throw new Error(`the hand did not finish within ${MAX_HUMAN_TURNS} human turns`);
}

/** Generic hint-driven run to the result (no scripted checkpoints). */
async function followHintToResult(page: Page): Promise<void> {
	await driveLandlordTricks(page);
}

/**
 * The selected card's readout headline: only a rocket answering a bomb may
 * replace the generic combo label — the mockup's own upset moment.
 */
async function expectRocketAnswer(page: Page): Promise<void> {
	await page.locator('#fight-the-landlord-hint').click();
	const picked = page.locator('#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]');
	await expect(picked).toHaveCount(2);
	const ids = await picked.evaluateAll((buttons) =>
		buttons.map((button) => (button as HTMLElement).dataset.cardId ?? '').sort(),
	);
	expect(ids).toEqual(['joker:black', 'joker:red']);
	await expect(page.locator('#fight-the-landlord-readout')).toHaveText('Rocket beats Bomb.');
}

/**
 * A dock is measured WHERE THE PHONE LAYOUT PUTS IT after it is scrolled
 * into view (R16: the table is taller than the 390×844 viewport by design,
 * so vertical scrolling is acceptable and the fold may hide the dock).
 * "Visible" claims exactly: no horizontal clipping, the full root content
 * width, and every tappable point really hit-testing to the dock — the
 * centre, the centre of every visible button inside it, and the four
 * corners inset by 2 px — never obscured by a sticky header, footer or
 * overlay. The dev-only Astro toolbar is removed first.
 */
async function dockInViewOffender(page: Page, elementId: string): Promise<string | null> {
	return page.evaluate((elementId) => {
		document.querySelector('astro-dev-toolbar')?.remove();
		const el = document.getElementById(elementId);
		if (!el) return `#${elementId} is missing`;
		el.scrollIntoView({ block: 'nearest' });
		const rect = el.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return `#${elementId} has zero size`;
		if (rect.left < 0 || rect.right > window.innerWidth) {
			return `#${elementId} clips horizontally: ${JSON.stringify(rect.toJSON())}`;
		}
		// Full width means its own dock row: the cabinet insets the stage by
		// 24px per side, so the root content width (390) minus that frame is
		// the width available to the bar. A shrink-to-fit bar (the pre-R16
		// defect) measures far below it.
		const fullWidth = el.parentElement?.clientWidth ?? document.documentElement.clientWidth;
		if (rect.width < fullWidth - 4) {
			return `#${elementId} is ${Math.round(rect.width)}px wide, expected its dock row's full ${fullWidth}px width`;
		}
		// The centre alone can stay clear while an overlay covers a button or
		// an edge: probe the centre, every visible button's centre and the
		// four corners inset by 2 px.
		const points: Array<[number, number, string]> = [
			[rect.left + rect.width / 2, rect.top + rect.height / 2, 'centre'],
			[rect.left + 2, rect.top + 2, 'top-left corner'],
			[rect.right - 2, rect.top + 2, 'top-right corner'],
			[rect.left + 2, rect.bottom - 2, 'bottom-left corner'],
			[rect.right - 2, rect.bottom - 2, 'bottom-right corner'],
		];
		for (const button of el.querySelectorAll('button')) {
			if (button.hidden) continue;
			const box = button.getBoundingClientRect();
			if (box.width === 0 || box.height === 0) continue;
			points.push([
				box.left + box.width / 2,
				box.top + box.height / 2,
				`button "${button.textContent?.trim() ?? ''}" centre`,
			]);
		}
		for (const [x, y, what] of points) {
			const hit = document.elementFromPoint(x, y);
			if (!hit || !(hit === el || el.contains(hit))) {
				return `#${elementId} ${what} obscured by ${
					hit ? hit.className.toString() || hit.tagName : 'nothing'
				}`;
			}
		}
		return null;
	}, elementId);
}

type LandlordRole = 'landlord' | 'farmer';

/**
 * The award's role presentation on every seat: role attribute, localized
 * label AND the actual badge artwork — the crown webp for the Landlord,
 * the farmer webp for each Farmer — with a non-zero painted box and a fully
 * decoded load (`complete` + `naturalWidth`), so a hidden box or broken
 * image fails. The load/paint predicate is POLLED (a valid image can still
 * be decoding at the instant the award renders) and walks every layer from
 * the image up to and including the seat root, because `opacity` is not
 * inherited: an `opacity: 0` badge container hides the badge while the
 * image's own computed opacity stays positive.
 */
async function assertRoleBadges(
	page: Page,
	roles: Record<0 | 1 | 2, LandlordRole>,
	labels?: Record<LandlordRole, string>,
): Promise<void> {
	const labelText = labels ?? { landlord: 'Landlord', farmer: 'Farmer' };
	for (const seat of [0, 1, 2] as const) {
		const role = roles[seat];
		const badge = page.locator(`[data-seat="${seat}"] [data-seat-badge]`);
		await expect(badge).toBeVisible();
		await expect(badge).toHaveAttribute('data-role', role);
		await expect(badge.locator('[data-badge-label]')).toHaveText(labelText[role]);
		await expect(badge.locator('[data-badge-art]')).toHaveAttribute(
			'src',
			new RegExp(`/images/fight-the-landlord/badge-${role}\\.webp$`),
		);
	}
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					([0, 1, 2] as const).map((seat) => {
						const art = document.querySelector(`[data-seat="${seat}"] [data-badge-art]`);
						if (!(art instanceof HTMLImageElement)) {
							return `seat ${seat} badge art is not an <img>`;
						}
						const rect = art.getBoundingClientRect();
						if (rect.width === 0 || rect.height === 0) {
							return `seat ${seat} badge art has no painted box`;
						}
						if (!art.complete || art.naturalWidth === 0) {
							return `seat ${seat} badge art has not loaded (complete=${art.complete}, naturalWidth=${art.naturalWidth})`;
						}
						// Fix wave 3: walk ALL the way up to the table root, not the
						// seat root — an opacity:0 ancestor above the seat can still
						// hide every badge while a seat-root-bounded walk passes.
						const tableRoot = document.getElementById('fight-the-landlord-root');
						if (!tableRoot) {
							return 'the table root #fight-the-landlord-root is missing';
						}
						const badgeBox = art.closest('[data-seat-badge]');
						let insideBadge = false;
						let node: Element | null = art;
						while (node) {
							const style = getComputedStyle(node);
							const layer = `${node.tagName.toLowerCase()}${
								node.className.toString() ? `.${node.className.toString()}` : ''
							}`;
							if (
								style.display === 'none' ||
								style.visibility === 'hidden' ||
								!(Number.parseFloat(style.opacity) > 0)
							) {
								return `seat ${seat} badge layer ${layer} is not painted (${style.display} / ${style.visibility} / opacity ${style.opacity})`;
							}
							if (node === badgeBox) insideBadge = true;
							if (node === tableRoot) {
								return insideBadge
									? null
									: `seat ${seat} badge container is not among the art's ancestors`;
							}
							node = node.parentElement;
						}
						return `seat ${seat} badge art is not inside #fight-the-landlord-root`;
					}),
				),
			{ timeout: BADGE_LOAD_TIMEOUT },
		)
		.toEqual([null, null, null]);
	// Fix wave 3: the badge LABEL's own computed paint state — a non-zero
	// box says nothing about its own opacity/visibility/display.
	const labelPaint = await page.evaluate(() =>
		([0, 1, 2] as const).map((seat) => {
			const label = document.querySelector(`[data-seat="${seat}"] [data-badge-label]`);
			if (!label) {
				return `seat ${seat} badge label is missing`;
			}
			const style = getComputedStyle(label);
			return style.display === 'none' ||
				style.visibility === 'hidden' ||
				!(Number.parseFloat(style.opacity) > 0)
				? `seat ${seat} badge label is not painted (${style.display} / ${style.visibility} / opacity ${style.opacity})`
				: null;
		}),
	);
	expect(labelPaint).toEqual([null, null, null]);
}

/**
 * M3/F3: on EVERY badged seat — a missing or [hidden] badge is an offender,
 * never a vacuous skip — the badge art box and the badge label box must be
 * really painted (non-zero box, so display:none / collapsed boxes fail) and
 * must not intersect the seat's own name/status text boxes (the YOU plate,
 * the rival name, the turn text, the bid/pass bubble) — intersection area 0
 * per pair. Paired with assertRoleBadges (which polls load + the ancestor
 * opacity/visibility chain), this is the full F3 award requirement.
 */
async function expectBadgesClearOfSeatText(page: Page): Promise<void> {
	const offenders = await page.evaluate(() => {
		const overlapArea = (a: DOMRect, b: DOMRect) =>
			Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
			Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
		const offenders: string[] = [];
		for (const seat of [0, 1, 2] as const) {
			const seatEl = document.querySelector(`[data-seat="${seat}"]`);
			if (!seatEl) {
				offenders.push(`seat ${seat} is missing`);
				continue;
			}
			const badge = seatEl.querySelector('[data-seat-badge]');
			if (!badge) {
				offenders.push(`seat ${seat} has no badge`);
				continue;
			}
			// Fix wave 3: runtime narrowing, not a cast.
			if (!(badge instanceof HTMLElement)) {
				throw new Error(`seat ${seat} badge is not an HTMLElement`);
			}
			if (badge.hidden) {
				offenders.push(`seat ${seat} badge is hidden`);
				continue;
			}
			const label = seatEl.querySelector('[data-badge-label]');
			const labelBox = label?.getBoundingClientRect();
			if (!labelBox || labelBox.width === 0 || labelBox.height === 0) {
				offenders.push(`seat ${seat} badge label has no painted box`);
			}
			// Fix wave 3: the label's own computed paint state, not just its box.
			const labelStyle = label ? getComputedStyle(label) : null;
			if (
				!labelStyle ||
				labelStyle.display === 'none' ||
				labelStyle.visibility === 'hidden' ||
				!(Number.parseFloat(labelStyle.opacity) > 0)
			) {
				offenders.push(`seat ${seat} badge label is not painted`);
			}
			const art = seatEl.querySelector('[data-badge-art]');
			const artBox = art?.getBoundingClientRect();
			if (!artBox || artBox.width === 0 || artBox.height === 0) {
				offenders.push(`seat ${seat} badge art has no painted box`);
			}
			const parts = [
				['art', art],
				['label', label],
			] as const;
			const texts = [
				...seatEl.querySelectorAll(
					'.shed-you-badge, .ll-seat-name, [data-seat-turn], [data-seat-bubble]',
				),
			].filter((el) => {
				const box = el.getBoundingClientRect();
				return box.width > 0 && box.height > 0;
			});
			for (const [partName, part] of parts) {
				if (!part) continue;
				const partBox = part.getBoundingClientRect();
				for (const text of texts) {
					const overlap = overlapArea(partBox, text.getBoundingClientRect());
					if (overlap > 0) {
						offenders.push(
							`seat ${seat} badge ${partName} covers seat text "${(
								text.textContent ?? ''
							).trim()}" by ${overlap.toFixed(1)}px²`,
						);
					}
				}
			}
		}
		return offenders;
	});
	expect(offenders).toEqual([]);
}

/**
 * Document-coordinate layout snapshot: the page height plus where each
 * dock STARTS relative to the viewport top while the page sits at its own
 * top — the fold evidence R16 asks the report to carry.
 */
async function attachFoldLayout(page: Page, name: string): Promise<void> {
	const layout = await page.evaluate(() => {
		const docTop = (id: string) => {
			const el = document.getElementById(id);
			return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
		};
		return {
			viewportHeight: window.innerHeight,
			pageHeight: document.documentElement.scrollHeight,
			biddingBarTop: docTop('fight-the-landlord-bidding-bar'),
			playBarTop: docTop('fight-the-landlord-play-bar'),
		};
	});
	await test
		.info()
		.attach(name, { body: JSON.stringify(layout, null, '\t'), contentType: 'application/json' });
}

/**
 * Phone fan sweep: for every dealt card, the centre of its EXPOSED strip
 * (the part the DOM-later neighbour does not paint over) hit-tests to that
 * card's own button, and the strip is at least 24 px wide.
 */
async function exposedStripOffenders(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		document.querySelector('astro-dev-toolbar')?.remove();
		const offenders: string[] = [];
		for (const rowId of ['fight-the-landlord-hand-top', 'fight-the-landlord-hand-bottom']) {
			const row = document.getElementById(rowId);
			if (!row || row.hidden) continue;
			const cards = [...row.querySelectorAll<HTMLButtonElement>('button.landlord-card')].filter(
				(el) => !el.hidden,
			);
			cards.forEach((el, index) => {
				// elementFromPoint needs the point on screen, and rects are
				// viewport-relative: bring the card into view before measuring.
				el.scrollIntoView({ block: 'nearest' });
				const rect = el.getBoundingClientRect();
				const next = cards[index + 1]?.getBoundingClientRect();
				const strip = next ? next.left - rect.left : rect.width;
				if (strip < 24) {
					offenders.push(`${rowId} card ${index}: exposed strip ${strip}px`);
					return;
				}
				const x = rect.left + Math.min(strip / 2, rect.width / 2);
				const y = rect.top + rect.height / 2;
				const hit = document.elementFromPoint(x, y);
				if (!hit || !(el === hit || el.contains(hit))) {
					offenders.push(`${rowId} card ${index}: covered by ${hit?.className ?? 'nothing'}`);
				}
			});
		}
		return offenders;
	});
}

/**
 * With a bottom-row card lifted 22 px, every top-row card's corner index
 * must still hit-test to its own card (the lift rides the 24 px row gap and
 * slides BENEATH the DOM-later neighbour, so nothing is covered).
 */
async function topRowCornerOffender(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const lifted = document.querySelector(
			'#fight-the-landlord-hand-bottom button.landlord-card[aria-pressed="true"]',
		);
		if (!lifted) return 'no lifted bottom-row card';
		for (const el of document.querySelectorAll<HTMLButtonElement>(
			'#fight-the-landlord-hand-top button.landlord-card',
		)) {
			if (el.hidden) continue;
			const corner = el.querySelector('.card-corner-top');
			if (!corner) return `card ${el.dataset.cardId} has no corner index`;
			el.scrollIntoView({ block: 'nearest' });
			const rect = corner.getBoundingClientRect();
			const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			if (!hit || !el.contains(hit)) {
				return `card ${el.dataset.cardId} corner covered by ${hit?.className ?? 'nothing'}`;
			}
		}
		return null;
	});
}

test.describe('Fight the Landlord guest', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('seed 5161 plays the guest Landlord: rules drawer, award, long leads, bomb response, result, persistence', async ({
		page,
	}) => {
		const walletRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) walletRequests.push(request.url());
		});
		await installSeededDeal(page, SEED_LANDLORD_WIN);
		const startingBalance = await enterFromLobby(page);

		// -- Rules drawer, before Deal: 14 combos plus the scoring text. --
		const rulesButton = page.locator('[data-cabinet-panel="fight-the-landlord-rules"]');
		await rulesButton.click();
		const rulesDialog = page.locator('#fight-the-landlord-rules');
		await expect(rulesDialog).toBeVisible();
		await expect(rulesDialog.locator('.ll-rules-combos .ll-rules-row')).toHaveCount(14);
		await expect(rulesDialog).toContainText('The multiplier m starts at the winning bid');
		await rulesDialog.locator('form button').click();
		// The drawer's aria-expanded flips on the dialog's ASYNC close event —
		// always wait for the attribute, never read it instantly.
		await expect(rulesButton).toHaveAttribute('aria-expanded', 'false');

		// -- Bidding: the Shark's 2 leaves only Pass and 3 live. --
		await chooseStakeAndDeal(page, BASE_STAKE);
		await expect(page.locator('#fight-the-landlord-bid-3')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		await expect(page.locator('#fight-the-landlord-bid-pass')).toBeEnabled();
		await expect(page.locator('#fight-the-landlord-bid-1')).toBeDisabled();
		await expect(page.locator('#fight-the-landlord-bid-2')).toBeDisabled();
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			17,
		);
		await expect(
			page.locator('#fight-the-landlord-hand button.landlord-card:visible[disabled]'),
		).toHaveCount(17);
		await screenshot(page, 'landlord-bidding');

		// -- Award checkpoint: 👑 on your seat, farmers on both rivals, the
		//    kitty face up, 20 cards with both jokers, ×6 with the Landlord
		//    caption, and the lead still empty on your turn. --
		await page.locator('#fight-the-landlord-bid-3').click();
		// Role presentation end to end: attributes, labels and the ACTUAL
		// crown/farmer artwork images, each with a painted box — and none of
		// the three badges covering its seat's own name/status text (M3).
		await assertRoleBadges(page, { 0: 'landlord', 1: 'farmer', 2: 'farmer' });
		await expectBadgesClearOfSeatText(page);
		// M1: the 20-card single-row fan starts right of the your-seat plate —
		// the overlap step is computed over the hand's real width, so no card
		// ever paints over the seat frame (badge, count or turn text).
		const fanClearsSeat = await page.evaluate(() => {
			const seat = document.querySelector('[data-seat="0"]')?.getBoundingClientRect();
			const first = document
				.querySelector('#fight-the-landlord-hand-top button.landlord-card:not([hidden])')
				?.getBoundingClientRect();
			if (!seat || !first) return null;
			return { clears: first.left >= seat.right - 0.5, gap: first.left - seat.right };
		});
		expect(fanClearsSeat?.clears ?? false).toBe(true);
		await expect(
			page.locator('#fight-the-landlord-kitty-cards .card-slot[data-slot-state="card"]'),
		).toHaveCount(3);
		const kittyLabels = await page.evaluate(() =>
			[
				...document.querySelectorAll<HTMLElement>(
					'#fight-the-landlord-kitty-cards .card-slot[data-slot-state="card"]',
				),
			].map((slot) => slot.getAttribute('aria-label') ?? ''),
		);
		for (const label of kittyLabels) expect(label).not.toBe('');
		// A named kitty slot is a generic div: it must also carry role="img"
		// or assistive tech ignores the label (both jokers would read alike).
		const kittyRoles = await page.evaluate(() =>
			[
				...document.querySelectorAll<HTMLElement>(
					'#fight-the-landlord-kitty-cards .card-slot[data-slot-state="card"]',
				),
			].map((slot) => slot.getAttribute('role') ?? ''),
		);
		for (const role of kittyRoles) expect(role).toBe('img');
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			20,
		);
		await expect(page.locator('#fight-the-landlord-hand-bottom')).toBeVisible();
		const jokerButton = (id: string) =>
			page.locator(`#fight-the-landlord-hand button.landlord-card[data-card-id="${id}"]`);
		await expect(jokerButton('joker:red')).toBeVisible();
		await expect(jokerButton('joker:black')).toBeVisible();
		const jokerArt = await page.evaluate(() => {
			const read = (id: string) => {
				const slot = document.querySelector(
					`#fight-the-landlord-hand button.landlord-card[data-card-id="${id}"] .card-slot`,
				);
				const face = slot?.querySelector('[data-card-face]');
				const court = slot ? getComputedStyle(slot).getPropertyValue('--court-art') : '';
				// Chromium computes the custom property as `url("…")`.
				const art = court.trim().replace(/^url\((['"]?)(.*)\1\)$/, '$2');
				return {
					art,
					redSuitClass: face?.classList.contains('card-red') ?? false,
					blackSuitClass: face?.classList.contains('card-black') ?? false,
				};
			};
			return { red: read('joker:red'), black: read('joker:black') };
		});
		// The painted joker corners: distinct court art per colour, and ONLY
		// the red joker wears the red-suit colour class.
		expect(jokerArt.red.art.endsWith('/images/poker/cards/joker-red.webp')).toBe(true);
		expect(jokerArt.black.art.endsWith('/images/poker/cards/joker-black.webp')).toBe(true);
		expect(jokerArt.red.redSuitClass).toBe(true);
		expect(jokerArt.red.blackSuitClass).toBe(false);
		expect(jokerArt.black.blackSuitClass).toBe(true);
		expect(jokerArt.black.redSuitClass).toBe(false);
		await expect(page.locator('#fight-the-landlord-multiplier-total')).toHaveText('×6');
		const chips = await page
			.locator('#fight-the-landlord-multiplier-chips')
			.evaluate((el) => el.textContent ?? '');
		expect(chips).toContain('🔔 3');
		expect(chips).toContain('👑 ×2');
		await expect(page.locator('#fight-the-landlord-multiplier-caption')).toHaveText(
			'bid × bombs × Landlord (pays or collects from both Farmers)',
		);
		await expect(
			page.locator('#fight-the-landlord-lead-cards .card-slot[data-slot-state="card"]'),
		).toHaveCount(0);
		await expect(page.locator('#fight-the-landlord-lead-prompt')).toHaveText('You lead next.');
		await screenshot(page, 'landlord-award');

		// -- Long lead 1: trick action 1 is your 8-card airplane. --
		const hint = page.locator('#fight-the-landlord-hint');
		await expect(hint).toBeEnabled({ timeout: HUMAN_TURN_TIMEOUT });
		await hint.click();
		const picked = page.locator(
			'#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]',
		);
		await expect(picked).toHaveCount(8);
		await page.locator('#fight-the-landlord-play').click();
		await expect(page.locator('#fight-the-landlord-lead-combo')).toHaveText('Airplane + Singles');
		await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('You');
		await assertLongLead(page, SEED_L_LEADS.airplane);
		await screenshot(page, 'landlord-lead-airplane');

		// -- The rest of the hand: the Shark's 6-card straight and the
		//    Maniac's bomb at ×12, answered by the rocket. --
		const fired = await driveLandlordTricks(page, {
			onFaceStraight: async () => {
				await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('Shark');
				await assertLongLead(page, SEED_L_LEADS.straight);
				await screenshot(page, 'landlord-lead-straight');
			},
			onFaceBomb: async () => {
				await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('Maniac');
				await expect(page.locator('#fight-the-landlord-lead-combo')).toHaveText('Bomb');
				await assertLongLead(page, SEED_L_LEADS.bomb);
				await expect(page.locator('#fight-the-landlord-multiplier-total')).toHaveText('×12');
				const bombChips = await page
					.locator('#fight-the-landlord-multiplier-chips')
					.evaluate((el) => el.textContent ?? '');
				expect(bombChips).toContain('💣 ×2');
				await screenshot(page, 'landlord-bomb-response');
				// Hint selects the rocket and headlines the upset BEFORE Play.
				await expectRocketAnswer(page);
				// F1: the populated 4-card lead keeps the 1280×800 fold — measured
				// at the page top at the exact checkpoint the plan names: AFTER
				// Hint has selected the rocket (both jokers pressed, readout
				// "Rocket beats Bomb.") and BEFORE Play. Raw rect values, no
				// rounding — a fractional overhang must fail.
				await page.setViewportSize({ width: 1280, height: 800 });
				await page.evaluate(() => window.scrollTo(0, 0));
				const rocketFold = await page.evaluate(() => {
					const bar = document
						.getElementById('fight-the-landlord-play-bar')
						?.getBoundingClientRect();
					const header = document.querySelector('.deco-header')?.getBoundingClientRect();
					return {
						scrollY: window.scrollY,
						vh: window.innerHeight,
						barBottom: bar ? bar.bottom : null,
						headerTop: header ? header.top : null,
						headerBottom: header ? header.bottom : null,
					};
				});
				expect(rocketFold.scrollY).toBe(0);
				expect(rocketFold.barBottom).not.toBeNull();
				expect(rocketFold.barBottom ?? Infinity).toBeLessThanOrEqual(rocketFold.vh);
				expect(rocketFold.headerTop).not.toBeNull();
				expect(rocketFold.headerTop ?? -1).toBeGreaterThanOrEqual(0);
				expect(rocketFold.headerBottom).not.toBeNull();
				expect(rocketFold.headerBottom ?? -1).toBeGreaterThan(0);
				expect(rocketFold.headerBottom ?? Infinity).toBeLessThanOrEqual(rocketFold.vh);
				await page.locator('#fight-the-landlord-play').click();
				return 'played';
			},
		});
		// Both scripted moments are MANDATORY and each fired exactly once —
		// a changed hand can no longer reach the result without facing the
		// six-card straight lead and the pre-Play rocket response.
		expect(fired.straight).toBe(1);
		expect(fired.bomb).toBe(1);

		// -- Result: the Landlord win banner, breakdown and +120 chips. --
		await expect(page.locator('#fight-the-landlord-result-winner')).toHaveText(
			'The Landlord wins the hand! You win!',
		);
		await expect(page.locator('#fight-the-landlord-result-counts')).toHaveText(
			'You: 0 · Shark: 6 · Maniac: 13',
		);
		// The banner itself carries the final breakdown (spec Result): bid 3,
		// two bombs (Maniac's bomb + your rocket), the Landlord double → ×24.
		await expect(page.locator('#fight-the-landlord-result-multiplier')).toHaveText(
			'×24 · 🔔 3 · 💣 ×4 · 👑 ×2',
		);
		await expect(page.locator('#fight-the-landlord-result-delta')).toHaveText('+120 chips');
		await screenshot(page, 'landlord-result');

		// -- Persistence: the guest bankroll survives a reload with ZERO
		//    settlement traffic. --
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
			'data-guest-mode',
			'true',
		);
		await expect(page.getByTestId('chip-balance')).toHaveText(
			`${(startingBalance + 120).toLocaleString('en-US')} chips`,
		);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('seed 64: reloading mid-hand leaves the guest balance untouched', async ({ page }) => {
		const walletRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) walletRequests.push(request.url());
		});
		await installSeededDeal(page, SEED_BID_STATE);
		await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
			'data-guest-mode',
			'true',
		);
		await expect(page.getByTestId('chip-balance')).toContainText('chips');
		const startingBalance = parseChips(await page.getByTestId('chip-balance').textContent());

		await chooseStakeAndDeal(page, BASE_STAKE);
		// Seed 64: the Shark opens at 1 and the Maniac passes — a live hand
		// already sits on the table when the journey abandons it.
		await expect(page.locator('#fight-the-landlord-bid-pass')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
			'data-guest-mode',
			'true',
		);
		await expect(page.getByTestId('chip-balance')).toHaveText(
			`${startingBalance.toLocaleString('en-US')} chips`,
		);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	// F3: the award's full badge requirement — present, loaded (complete +
	// naturalWidth), painted through the ancestor chain AND non-intersecting
	// with the seat's own name/status text — for ALL THREE seats, in every
	// supported locale, so a localized label or seat can never silently
	// break the contract the English journey proves.
	test('award badges are painted, loaded and clear of seat text in all four locales', async ({
		page,
	}) => {
		const roles: Record<0 | 1 | 2, LandlordRole> = {
			0: 'landlord',
			1: 'farmer',
			2: 'farmer',
		};
		// One seed install: addInitScript re-arms on every navigation, so each
		// locale's fresh load seeds its own identical deal.
		await installSeededDeal(page, SEED_LANDLORD_WIN);
		await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
		const origin = new URL(page.url()).origin;
		for (const locale of ['en', 'zh-Hant', 'zh-Hans', 'ja'] as const) {
			await page
				.context()
				.addCookies([{ name: 'arcturus_locale', value: locale, url: `${origin}/` }]);
			await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
			await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
				'data-guest-mode',
				'true',
			);
			await chooseStakeAndDeal(page, BASE_STAKE);
			await expect(page.locator('#fight-the-landlord-bid-3')).toBeEnabled({
				timeout: HUMAN_TURN_TIMEOUT,
			});
			await page.locator('#fight-the-landlord-bid-3').click();
			await expect(
				page.locator('#fight-the-landlord-hand button.landlord-card:visible'),
			).toHaveCount(20);
			const t = landlordTranslator(locale);
			await assertRoleBadges(page, roles, {
				landlord: t('badgeLandlord'),
				farmer: t('badgeFarmer'),
			});
			await expectBadgesClearOfSeatText(page);
		}
	});

	// F2: 1024px sits inside the span where the old 100vw-derived fan step
	// overflowed its row. At the 20-card award the fan must exactly fill the
	// hand row derived from its own width: last card at the content edge,
	// first card clear of the seat plate, no horizontal overflow — and the
	// desktop fold holds at 1024×800 (play bar above the fold, header whole).
	test('seed 5161 at 1024×800: the 20-card award fan fits its row and the fold', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1024, height: 800 });
		await installSeededDeal(page, SEED_LANDLORD_WIN);
		await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
			'data-guest-mode',
			'true',
		);
		await chooseStakeAndDeal(page, BASE_STAKE);
		await expect(page.locator('#fight-the-landlord-bid-3')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		await page.locator('#fight-the-landlord-bid-3').click();
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			20,
		);
		await page.evaluate(() => window.scrollTo(0, 0));
		const fanFit = await page.evaluate(() => {
			const content = document.querySelector('.tc-content')?.getBoundingClientRect();
			const seat = document.querySelector('[data-seat="0"]')?.getBoundingClientRect();
			const cards = [
				...document.querySelectorAll('#fight-the-landlord-hand button.landlord-card:not([hidden])'),
			].map((el) => el.getBoundingClientRect());
			const bar = document.getElementById('fight-the-landlord-play-bar')?.getBoundingClientRect();
			const header = document.querySelector('.deco-header')?.getBoundingClientRect();
			return {
				scrollY: window.scrollY,
				vw: window.innerWidth,
				vh: window.innerHeight,
				scrollW: document.documentElement.scrollWidth,
				contentRight: content ? content.right : null,
				firstLeft: cards.length ? Math.min(...cards.map((r) => r.left)) : null,
				lastRight: cards.length ? Math.max(...cards.map((r) => r.right)) : null,
				seatRight: seat ? seat.right : null,
				barBottom: bar ? Math.round(bar.bottom) : null,
				headerTop: header ? Math.round(header.top) : null,
				headerBottom: header ? Math.round(header.bottom) : null,
			};
		});
		expect(fanFit.scrollY).toBe(0);
		expect(fanFit.scrollW).toBeLessThanOrEqual(fanFit.vw);
		expect(fanFit.lastRight).not.toBeNull();
		expect(fanFit.lastRight ?? Infinity).toBeLessThanOrEqual((fanFit.contentRight ?? 0) + 0.5);
		expect(fanFit.firstLeft).not.toBeNull();
		expect(fanFit.firstLeft ?? -1).toBeGreaterThanOrEqual((fanFit.seatRight ?? 1e9) - 0.5);
		expect(fanFit.barBottom ?? Infinity).toBeLessThanOrEqual(fanFit.vh);
		expect(fanFit.headerTop ?? -1).toBeGreaterThanOrEqual(0);
		expect(fanFit.headerBottom ?? Infinity).toBeLessThanOrEqual(fanFit.vh);
	});

	// Fix wave 3 (re-review finding 1): the desktop lead author/combo line
	// used to be an out-of-flow overlay with NO reserved horizontal space,
	// so a long localized combo label could overlap the centred cards at
	// narrower desktop widths. At 768 and 900 (both desktop layout, the
	// ≥701px query) a real 5-card triple+pair lead — played by hand from
	// seed 5161's dealt 20-card landlord hand — with the longest combo
	// locale (ja: スリーカード＋ペア) must keep the label line's box and
	// every visible lead card's box from intersecting.
	test('seed 5161 at 768 and 900: the ja lead label never intersects the lead cards', async ({
		page,
	}) => {
		await installSeededDeal(page, SEED_LANDLORD_WIN);
		await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
		const origin = new URL(page.url()).origin;
		await page.context().addCookies([{ name: 'arcturus_locale', value: 'ja', url: `${origin}/` }]);
		// Seed 5161's dealt hand holds triple 10s and pair 6s: exactly the
		// 5-card full house the label-length proof needs, at both widths.
		const fullHouse = ['10:diamonds', '10:clubs', '10:spades', '6:hearts', '6:clubs'];
		for (const width of [768, 900] as const) {
			await page.setViewportSize({ width, height: 800 });
			// Each navigation re-arms the one-shot Deal seeding: a fresh deal
			// of the same hand per width.
			await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
			await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
				'data-guest-mode',
				'true',
			);
			await chooseStakeAndDeal(page, BASE_STAKE);
			await expect(page.locator('#fight-the-landlord-bid-3')).toBeEnabled({
				timeout: HUMAN_TURN_TIMEOUT,
			});
			await page.locator('#fight-the-landlord-bid-3').click();
			await expect(
				page.locator('#fight-the-landlord-hand button.landlord-card:visible'),
			).toHaveCount(20);
			for (const id of fullHouse) {
				// The 20-card fan overlaps: every card after the first covers the
				// previous one's right side, so a centre click hits the NEIGHBOUR.
				// Click the exposed left strip instead (step ≥ 22px, so x=8 is
				// always this card's own surface).
				await page
					.locator(`#fight-the-landlord-hand button.landlord-card[data-card-id="${id}"]`)
					.click({ position: { x: 8, y: 58 } });
			}
			await expect(
				page.locator('#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]'),
			).toHaveCount(5);
			await page.locator('#fight-the-landlord-play').click();
			await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('あなた');
			await expect(page.locator('#fight-the-landlord-lead-combo')).toHaveText('スリーカード＋ペア');
			const offenders = await page.evaluate(() => {
				const area = (a: DOMRect, b: DOMRect) =>
					Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
					Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
				const label = document.querySelector('#fight-the-landlord-lead .ll-lead-line');
				if (!label) {
					return ['the lead label line .ll-lead-line is missing'];
				}
				const labelBox = label.getBoundingClientRect();
				if (labelBox.width === 0 || labelBox.height === 0) {
					return ['the lead label line has no painted box'];
				}
				const cards = [
					...document.querySelectorAll('#fight-the-landlord-lead-cards .card-slot'),
				].filter((el) => {
					const box = el.getBoundingClientRect();
					return box.width > 0 && box.height > 0;
				});
				if (cards.length !== 5) {
					return [`expected 5 visible lead cards, saw ${cards.length}`];
				}
				return cards
					.map((el, i) => ({ i, box: el.getBoundingClientRect() }))
					.filter(({ box }) => area(labelBox, box) > 0)
					.map(
						({ i, box }) =>
							`lead card ${i} (left ${box.left.toFixed(1)}) intersects the label line (right ${labelBox.right.toFixed(1)})`,
					);
			});
			expect(offenders).toEqual([]);
			if (width === 900) {
				await screenshot(page, 'lead-900-ja');
			}
		}
	});
});

test.describe('Fight the Landlord signed in', () => {
	test('seed 1 settles exactly one farmer win of +10 chips and adopts the server balance', async ({
		page,
	}) => {
		const commands: Array<Record<string, unknown>> = [];
		await installSeededDeal(page, SEED_FARMER_WIN);
		const startingBalance = await enterSignedInFromLobby(page);
		// The routed authority answers with a balance NO local arithmetic can
		// predict (+10 at stake 5, plus a constant), so the journey fails
		// unless the table adopts the SERVER number. The wait shares the
		// journey bound (finding 8): a slow but valid hand must not time the
		// wait out before settlement.
		const settleResponsePromise = page.waitForResponse(
			(response) => response.url().includes('/api/wallet/settle'),
			{ timeout: JOURNEY_TIMEOUT_MS },
		);
		await page.route(SETTLE_ROUTE, async (route) => {
			commands.push(route.request().postDataJSON() as Record<string, unknown>);
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					balance: startingBalance + 10 + SERVER_SETTLE_EXTRA,
					duplicate: false,
				}),
			});
		});

		await chooseStakeAndDeal(page, BASE_STAKE);
		// Seed 1 deals you the OPENING bid: the auction is empty, so every call
		// is live.
		await expect(page.locator('#fight-the-landlord-bid-pass')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		for (const value of [1, 2, 3]) {
			await expect(page.locator(`#fight-the-landlord-bid-${value}`)).toBeEnabled();
		}
		await page.locator('#fight-the-landlord-bid-pass').click();

		// The Maniac takes the 👑 at ×2 and you farm beside the Shark —
		// attributes, labels and the ACTUAL badge artwork images.
		await assertRoleBadges(page, { 0: 'farmer', 1: 'farmer', 2: 'landlord' });
		await expect(
			page.locator('#fight-the-landlord-kitty-cards .card-slot[data-slot-state="card"]'),
		).toHaveCount(3);
		await expect(page.locator('#fight-the-landlord-multiplier-total')).toHaveText('×2');
		const farmerChips = await page
			.locator('#fight-the-landlord-multiplier-chips')
			.evaluate((el) => el.textContent ?? '');
		expect(farmerChips).toContain('🔔 2');
		expect(farmerChips).not.toContain('👑');
		await expect(page.locator('#fight-the-landlord-multiplier-caption')).toHaveText(
			'bid × bombs (you pay or collect from the Landlord)',
		);
		await screenshot(page, 'farmer-award');

		// The Shark goes out first, so the Farmers win: +10 chips at base 5.
		await followHintToResult(page);
		await expect(page.locator('#fight-the-landlord-result-winner')).toHaveText(
			'The Farmers win the hand! You win!',
		);
		await expect(page.locator('#fight-the-landlord-result-counts')).toHaveText(
			'You: 7 · Shark: 0 · Maniac: 2',
		);
		await expect(page.locator('#fight-the-landlord-result-delta')).toHaveText('+10 chips');

		// The single finished hand sends exactly one command: one round, one
		// win, +10 chips at stake 5.
		await expect.poll(() => commands.length).toBe(1);
		expect(commands[0]).toMatchObject({
			game: 'fight-the-landlord',
			delta: 10,
			stats: { rounds: 1, wins: 1, losses: 0, biggestWin: 10 },
		});

		// The routed authority answered 200 with the DISTINCT balance.
		const settleResponse = await settleResponsePromise;
		expect(settleResponse.status()).toBe(200);
		const serverBalance = ((await settleResponse.json()) as { balance: number }).balance;
		expect(serverBalance).toBe(startingBalance + 10 + SERVER_SETTLE_EXTRA);

		// The table adopted the SERVER number in the header and the banner —
		// the locally computable +10 figure is nowhere on screen.
		const localArithmetic = `${(startingBalance + 10).toLocaleString('en-US')} chips`;
		const serverText = `${serverBalance.toLocaleString('en-US')} chips`;
		expect(serverText).not.toBe(localArithmetic);
		await expect(page.getByTestId('chip-balance')).toHaveText(serverText);
		await expect(page.locator('#fight-the-landlord-result-balance')).toHaveText(serverText);

		// No late duplicate: still exactly one command after an extra settle
		// window.
		expect(commands).toHaveLength(1);
		await page.waitForTimeout(1_000);
		expect(commands).toHaveLength(1);
	});

	test('seed 2631: an all-passed deal redeals at the same stake and never settles', async ({
		page,
	}) => {
		const walletRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) walletRequests.push(request.url());
		});
		await installSeededDeal(page, SEED_ALL_PASS);
		const startingBalance = await gotoSignedInTable(page);

		await chooseStakeAndDeal(page, BASE_STAKE);
		// The Maniac passes on the first bot timer; then the auction is yours.
		await expect(page.locator('#fight-the-landlord-bid-pass')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			17,
		);
		// Deal identity BEFORE the all-pass: the sorted names of the 17 dealt
		// cards, so the redeal below must provably produce a NEW deal.
		const dealtNames = await page.evaluate(() =>
			[...document.querySelectorAll('#fight-the-landlord-hand button.landlord-card:not([hidden])')]
				.map((button) => button.getAttribute('aria-label') ?? '')
				.sort(),
		);
		expect(dealtNames).toHaveLength(17);
		const dealtKey = dealtNames.join('|');
		// The redeal can start the moment our Pass resolves and its bidding
		// phase can be over within one 50 ms probe tick, so install the
		// page-side bidding-bar latch BEFORE finishing our Pass — a slow
		// screenshot must not be able to miss the short bidding phase.
		await page.evaluate(
			({ dealt }) => {
				const w = window as typeof window & {
					__llRedealProbe?: { sawBiddingBar: boolean; stop?: () => void };
				};
				const probe: { sawBiddingBar: boolean; stop?: () => void } = { sawBiddingBar: false };
				const timer = setInterval(() => {
					const bar = document.getElementById('fight-the-landlord-bidding-bar');
					const names = [
						...document.querySelectorAll(
							'#fight-the-landlord-hand button.landlord-card:not([hidden])',
						),
					]
						.map((button) => button.getAttribute('aria-label') ?? '')
						.sort();
					if (bar && !bar.hidden && names.length === 17 && names.join('|') !== dealt) {
						probe.sawBiddingBar = true;
					}
				}, 50);
				probe.stop = () => clearInterval(timer);
				w.__llRedealProbe = probe;
			},
			{ dealt: dealtKey },
		);
		await page.locator('#fight-the-landlord-bid-pass').click();
		// The Shark folds too: all three seats passed.
		await expect(page.locator('#fight-the-landlord-readout')).toHaveText(
			'All three seats passed — dealing a new hand.',
			{ timeout: HUMAN_TURN_TIMEOUT },
		);
		await screenshot(page, 'landlord-all-passed');

		// 1.2 s later the client redeals (normal randomness — the seeded draws
		// ended with the first deal) back into bidding at the same stake. ONE
		// bounded poll waits for ALL THREE facts TOGETHER, so none can race
		// ahead of another:
		// 1. the fresh deal really replaced the old 17 card names;
		// 2. the fresh deal reached YOUR first turn (bid buttons, or the Hint
		//    button when a bot's max bid already won the auction);
		// 3. the probe LATCHED the bidding bar over the NEW card names — a bot
		//    can bid 3 and resolve the whole new auction within ~450 ms,
		//    hiding the bar again before any host-side sample could see it,
		//    and this poll can only pass AFTER the probe's next 50 ms tick.
		await expect
			.poll(
				async () => {
					const state = await page.evaluate(() => {
						const w = window as typeof window & {
							__llRedealProbe?: { sawBiddingBar: boolean };
						};
						const names = [
							...document.querySelectorAll(
								'#fight-the-landlord-hand button.landlord-card:not([hidden])',
							),
						]
							.map((button) => button.getAttribute('aria-label') ?? '')
							.sort();
						return {
							cardCount: names.length,
							names: names.join('|'),
							yourBidTurn: !(
								document.getElementById('fight-the-landlord-bid-pass') as HTMLButtonElement | null
							)?.disabled,
							yourTrickTurn:
								(document.getElementById('fight-the-landlord-hint') as HTMLButtonElement | null)
									?.disabled === false,
							sawBiddingBar: w.__llRedealProbe?.sawBiddingBar ?? false,
						};
					});
					if (state.cardCount !== 17) {
						return `fresh deal not on the table yet (${state.cardCount} visible cards)`;
					}
					if (state.names === dealtKey) {
						return 'still the original deal';
					}
					if (!state.yourBidTurn && !state.yourTrickTurn) {
						return 'fresh deal has not reached your first turn yet';
					}
					if (!state.sawBiddingBar) {
						return 'bidding bar not yet observed for the fresh deal';
					}
					return 'ok';
				},
				{ timeout: HUMAN_TURN_TIMEOUT },
			)
			.toBe('ok');
		await page.evaluate(() => {
			(
				window as typeof window & { __llRedealProbe?: { stop?: () => void } }
			).__llRedealProbe?.stop?.();
		});
		await expect(page.locator('#fight-the-landlord-stake-readout')).toContainText(
			'5 chips / point',
		);
		await expect(page.getByTestId('chip-balance')).toHaveText(
			`${startingBalance.toLocaleString('en-US')} chips`,
		);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});
});

test.describe('Fight the Landlord phone portrait (390×844)', () => {
	test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

	test('seed 5161 fits 390×844: tappable strips, safe lifts, bars full-width and unobscured when in view', async ({
		page,
	}) => {
		const hint = page.locator('#fight-the-landlord-hint');
		const picked = page.locator(
			'#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]',
		);
		await installSeededDeal(page, SEED_LANDLORD_WIN);
		await page.goto('/games/fight-the-landlord', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#fight-the-landlord-root')).toHaveAttribute(
			'data-guest-mode',
			'true',
		);

		await chooseStakeAndDeal(page, BASE_STAKE);
		await expect(page.locator('#fight-the-landlord-bid-3')).toBeEnabled({
			timeout: HUMAN_TURN_TIMEOUT,
		});
		expect(await dockInViewOffender(page, 'fight-the-landlord-bidding-bar')).toBeNull();
		await attachFoldLayout(page, 'phone-fold-bidding');
		await screenshot(page, 'phone-bidding', { fullPage: true });

		// The award deals 20 cards in two visible rows with no page overflow.
		await page.locator('#fight-the-landlord-bid-3').click();
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			20,
		);
		await expect(page.locator('#fight-the-landlord-hand-top')).toBeVisible();
		await expect(page.locator('#fight-the-landlord-hand-bottom')).toBeVisible();
		// F3: ALL THREE badges must be visible and non-intersecting on the
		// phone too (the rival badges live in their reserved slots beside the
		// portraits there), not just your own.
		await assertRoleBadges(page, { 0: 'landlord', 1: 'farmer', 2: 'farmer' });
		await expect(page.locator('[data-seat="0"] [data-seat-badge]')).toBeVisible();
		await expectBadgesClearOfSeatText(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390,
		);
		expect(await exposedStripOffenders(page)).toEqual([]);
		expect(await dockInViewOffender(page, 'fight-the-landlord-play-bar')).toBeNull();
		await attachFoldLayout(page, 'phone-fold-award');
		await screenshot(page, 'phone-award', { fullPage: true });

		// Lifting a bottom-row card must not cover any top-row corner index.
		await page
			.locator('#fight-the-landlord-hand-bottom button.landlord-card:visible')
			.first()
			.click();
		expect(await topRowCornerOffender(page)).toBeNull();

		// The widest early lead (the 8-card airplane) still fits the phone.
		await expect(hint).toBeEnabled({ timeout: HUMAN_TURN_TIMEOUT });
		await hint.click();
		await expect(picked).toHaveCount(8);
		await page.locator('#fight-the-landlord-play').click();
		await expect(page.locator('#fight-the-landlord-lead-combo')).toHaveText('Airplane + Singles');
		await assertLongLead(page, SEED_L_LEADS.airplane);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390,
		);
		expect(await dockInViewOffender(page, 'fight-the-landlord-play-bar')).toBeNull();
		await screenshot(page, 'phone-lead', { fullPage: true });
	});
});
