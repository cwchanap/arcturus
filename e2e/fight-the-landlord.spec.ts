import { expect, test, type Page } from '@playwright/test';

// A seeded hand takes up to ~10 hint-driven human turns (bots pace at
// 450 ms each) plus a real settlement round trip; generous but finite.
test.setTimeout(120_000);

/** A rival turn can stack a few 450 ms timeouts before the human acts again. */
const HUMAN_TURN_TIMEOUT = 15_000;
/** Any live hand ends well within this many hint-driven human turns. */
const MAX_HUMAN_TURNS = 30;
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

/** Pick a stake through the real board, then deal with whatever RNG is installed. */
async function chooseStakeAndDeal(page: Page, stake: number): Promise<void> {
	const stakeButton = page.locator(`button[data-stake="${stake}"]`);
	await stakeButton.click();
	await expect(stakeButton).toHaveAttribute('aria-pressed', 'true');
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

/**
 * Every shown lead card is visible, carries a localized name, and the lead
 * band never scrolls: `scrollWidth <= clientWidth` on the band and its card
 * strip, however long the combination.
 */
async function assertLongLead(page: Page, cardCount: number): Promise<void> {
	const leadCards = page.locator(
		'#fight-the-landlord-lead-cards .card-slot[data-slot-state="card"]',
	);
	await expect(leadCards).toHaveCount(cardCount);
	const state = await page.evaluate(() => {
		const band = document.getElementById('fight-the-landlord-lead');
		const cards = document.getElementById('fight-the-landlord-lead-cards');
		const shown = cards
			? [...cards.querySelectorAll<HTMLElement>('.card-slot[data-slot-state="card"]')]
			: [];
		return {
			bandOverflow: band ? band.scrollWidth - band.clientWidth : Number.POSITIVE_INFINITY,
			cardsOverflow: cards ? cards.scrollWidth - cards.clientWidth : Number.POSITIVE_INFINITY,
			labels: shown.map((slot) => slot.getAttribute('aria-label') ?? ''),
		};
	});
	expect(state.bandOverflow).toBeLessThanOrEqual(0);
	expect(state.cardsOverflow).toBeLessThanOrEqual(0);
	for (const label of state.labels) expect(label).not.toBe('');
}

/**
 * Drive every human trick turn through the real UI until the result appears:
 * Hint either selects a playable combo (then Play) or recommends passing
 * (then Pass). Bounded so a broken table can never hang the run. Optional
 * hooks fire at the brief's scripted moments BEFORE the generic hint step;
 * a hook may return 'played'/'passed' when it committed the turn itself.
 */
async function driveLandlordTricks(
	page: Page,
	checkpoints: {
		onFaceStraight?: () => Promise<void>;
		onFaceBomb?: () => Promise<'played' | 'passed' | void>;
	} = {},
): Promise<void> {
	const hint = page.locator('#fight-the-landlord-hint');
	const picked = page.locator('#fight-the-landlord-hand button.landlord-card[aria-pressed="true"]');
	const result = page.locator('#fight-the-landlord-result');
	for (let turn = 0; turn < MAX_HUMAN_TURNS; turn += 1) {
		if (await result.isVisible()) return;
		// A hand can finish on a BOT's play 450 ms after the human's last
		// action (seed F ends with the Shark going out), so the result may
		// land while the hint is still disabled — poll both states instead of
		// waiting on the hint alone.
		const deadline = Date.now() + HUMAN_TURN_TIMEOUT;
		for (;;) {
			if (await result.isVisible()) return;
			if (await hint.isEnabled()) break;
			if (Date.now() > deadline) throw new Error('your trick turn never came');
			await page.waitForTimeout(100);
		}
		const combo = (
			(await page.locator('#fight-the-landlord-lead-combo').textContent()) ?? ''
		).trim();
		if (combo === 'Straight' && checkpoints.onFaceStraight) {
			await checkpoints.onFaceStraight();
		} else if (combo === 'Bomb' && checkpoints.onFaceBomb) {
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

/** A rect is fully on screen; the dev-only Astro toolbar is removed first.
    The dock lives below the phone fold, so bring it into view first — the
    assertion itself stays `getBoundingClientRect` within the viewport. */
async function visibilityOffender(page: Page, elementId: string): Promise<string | null> {
	return page.evaluate((elementId) => {
		document.querySelector('astro-dev-toolbar')?.remove();
		const el = document.getElementById(elementId);
		if (!el) return `#${elementId} is missing`;
		el.scrollIntoView({ block: 'nearest' });
		// Fractional layout coords can leave the aligned bottom a sub-pixel
		// past the integer fold (844.27 vs innerHeight 844) — nudge one px.
		window.scrollBy(0, 1);
		const rect = el.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return `#${elementId} has zero size`;
		if (
			rect.top < 0 ||
			rect.left < 0 ||
			rect.right > window.innerWidth ||
			rect.bottom > window.innerHeight
		) {
			return `#${elementId} outside viewport: ${JSON.stringify(rect.toJSON())}`;
		}
		return null;
	}, elementId);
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
		await expect(page.locator('[data-seat="0"] [data-seat-badge]')).toHaveAttribute(
			'data-role',
			'landlord',
		);
		await expect(page.locator('[data-seat="0"] [data-badge-label]')).toHaveText('Landlord');
		for (const seat of ['1', '2']) {
			await expect(page.locator(`[data-seat="${seat}"] [data-seat-badge]`)).toHaveAttribute(
				'data-role',
				'farmer',
			);
			await expect(page.locator(`[data-seat="${seat}"] [data-badge-label]`)).toHaveText('Farmer');
		}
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
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			20,
		);
		await expect(page.locator('#fight-the-landlord-hand-bottom')).toBeVisible();
		const jokerButton = (id: string) =>
			page.locator(`#fight-the-landlord-hand button.landlord-card[data-card-id="${id}"]`);
		await expect(jokerButton('joker:red')).toBeVisible();
		await expect(jokerButton('joker:black')).toBeVisible();
		const jokerArt = await page.evaluate(() => {
			const art = (id: string) => {
				const slot = document.querySelector(
					`#fight-the-landlord-hand button.landlord-card[data-card-id="${id}"] .card-slot`,
				);
				return slot ? getComputedStyle(slot).getPropertyValue('--court-art') : '';
			};
			return { red: art('joker:red'), black: art('joker:black') };
		});
		expect(jokerArt.red).toContain('joker-red.webp');
		expect(jokerArt.black).toContain('joker-black.webp');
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
		await assertLongLead(page, 8);
		await screenshot(page, 'landlord-lead-airplane');

		// -- The rest of the hand: the Shark's 6-card straight at action 13 and
		//    the Maniac's bomb at action 24 (×12), answered by the rocket. --
		await driveLandlordTricks(page, {
			onFaceStraight: async () => {
				await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('Shark');
				await assertLongLead(page, 6);
				await screenshot(page, 'landlord-lead-straight');
			},
			onFaceBomb: async () => {
				await expect(page.locator('#fight-the-landlord-lead-author')).toHaveText('Maniac');
				await expect(page.locator('#fight-the-landlord-lead-combo')).toHaveText('Bomb');
				await assertLongLead(page, 4);
				await expect(page.locator('#fight-the-landlord-multiplier-total')).toHaveText('×12');
				const bombChips = await page
					.locator('#fight-the-landlord-multiplier-chips')
					.evaluate((el) => el.textContent ?? '');
				expect(bombChips).toContain('💣 ×2');
				await screenshot(page, 'landlord-bomb-response');
				// Hint selects the rocket and headlines the upset BEFORE Play.
				await expectRocketAnswer(page);
				await page.locator('#fight-the-landlord-play').click();
				return 'played';
			},
		});

		// -- Result: the Landlord win banner, breakdown and +120 chips. --
		await expect(page.locator('#fight-the-landlord-result-winner')).toHaveText(
			'The Landlord wins the hand! You win!',
		);
		await expect(page.locator('#fight-the-landlord-result-counts')).toHaveText(
			'You: 0 · Shark: 6 · Maniac: 13',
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
});

test.describe('Fight the Landlord signed in', () => {
	test('seed 1 settles exactly one farmer win of +10 chips and adopts the server balance', async ({
		page,
	}) => {
		const commands: Array<Record<string, unknown>> = [];
		// The page's view of the settlement response, used for the 2xx and
		// balance-adoption checks below.
		const settleResponsePromise = page.waitForResponse((response) =>
			response.url().includes('/api/wallet/settle'),
		);
		// Let the settlement reach the local wallet, then verify what it did.
		await page.route(SETTLE_ROUTE, async (route) => {
			commands.push(route.request().postDataJSON() as Record<string, unknown>);
			const response = await route.fetch();
			await route.fulfill({ response });
		});
		await installSeededDeal(page, SEED_FARMER_WIN);
		const startingBalance = await gotoSignedInTable(page);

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

		// The Shark bids 1 and the Maniac 2: the Maniac takes the 👑 at ×2 and
		// you farm beside the Shark.
		await expect(page.locator('[data-seat="2"] [data-seat-badge]')).toHaveAttribute(
			'data-role',
			'landlord',
		);
		await expect(page.locator('[data-seat="0"] [data-seat-badge]')).toHaveAttribute(
			'data-role',
			'farmer',
		);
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

		// The wallet answered 2xx with an authoritative numeric balance.
		const settleResponse = await settleResponsePromise;
		expect(settleResponse.status()).toBeGreaterThanOrEqual(200);
		expect(settleResponse.status()).toBeLessThan(300);
		const serverBalance = ((await settleResponse.json()) as { balance: unknown }).balance;
		expect(typeof serverBalance).toBe('number');
		expect(Number.isFinite(serverBalance as number)).toBe(true);
		expect(serverBalance as number).toBe(startingBalance + 10);

		// The table adopted the SERVER number in the header and the banner.
		const serverText = `${(serverBalance as number).toLocaleString('en-US')} chips`;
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
		await page.locator('#fight-the-landlord-bid-pass').click();
		// The Shark folds too: all three seats passed.
		await expect(page.locator('#fight-the-landlord-readout')).toHaveText(
			'All three seats passed — dealing a new hand.',
			{ timeout: HUMAN_TURN_TIMEOUT },
		);
		await screenshot(page, 'landlord-all-passed');

		// 1.2 s later the client redeals (normal randomness — the seeded draws
		// ended with the first deal) back into bidding at the same stake.
		await expect(page.locator('#fight-the-landlord-bidding-bar')).toBeVisible({
			timeout: 5_000,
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

	test('seed 5161 fits 390×844 with tappable strips, safe lifts and visible bars', async ({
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
		expect(await visibilityOffender(page, 'fight-the-landlord-bidding-bar')).toBeNull();
		await screenshot(page, 'phone-bidding', { fullPage: true });

		// The award deals 20 cards in two visible rows with no page overflow.
		await page.locator('#fight-the-landlord-bid-3').click();
		await expect(page.locator('#fight-the-landlord-hand button.landlord-card:visible')).toHaveCount(
			20,
		);
		await expect(page.locator('#fight-the-landlord-hand-top')).toBeVisible();
		await expect(page.locator('#fight-the-landlord-hand-bottom')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390,
		);
		expect(await exposedStripOffenders(page)).toEqual([]);
		expect(await visibilityOffender(page, 'fight-the-landlord-play-bar')).toBeNull();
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
		await assertLongLead(page, 8);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390,
		);
		expect(await visibilityOffender(page, 'fight-the-landlord-play-bar')).toBeNull();
		await screenshot(page, 'phone-lead', { fullPage: true });
	});
});
