import { expect, test, type Page } from '@playwright/test';
import { createIsolatedPage } from './isolated-page';

// A seeded hand takes up to ~30 bot-paced moves (one ~450 ms timeout each)
// plus a real settlement round trip; generous but finite.
test.setTimeout(120_000);

/** A rival turn can stack a few 450 ms timeouts before the human acts again. */
const HUMAN_TURN_TIMEOUT = 15_000;
/** Any live hand ends well within this many hint-driven human turns. */
const MAX_HUMAN_TURNS = 30;
const SETTLE_ROUTE = '**/api/wallet/settle';

/** `'1,145 chips'` → 1145; throws on anything without digits. */
function parseChips(text: string | null): number {
	const digits = (text ?? '').replace(/[^0-9]/g, '');
	if (!digits) throw new Error(`no chip amount in ${text ?? 'empty'}`);
	return Number(digits);
}

/**
 * Seeds exactly the shuffle. The client resolves `Math.random` at call time
 * inside its own Deal click listener, so a ONE-SHOT capture-phase listener
 * (capture always precedes target-phase listeners) replaces `Math.random` on
 * the first Deal click with the verified LCG — advance THEN return per draw,
 * 51 draws for the Fisher–Yates pass over 52 cards — and restores the
 * original `Math.random` immediately after the 51st draw.
 */
async function installSeededDeal(page: Page, seed: number): Promise<void> {
	await page.addInitScript((seed) => {
		document.addEventListener(
			'click',
			function handler(event) {
				const target = event.target;
				if (!(target instanceof HTMLElement) || target.id !== 'big-two-deal') return;
				document.removeEventListener('click', handler, true);
				const original = Math.random;
				let state = seed;
				let draws = 0;
				Math.random = () => {
					state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
					draws += 1;
					if (draws === 51) Math.random = original;
					return state / 4294967296;
				};
			},
			true,
		);
	}, seed);
}

/** Pick a stake through the real board, then deal with whatever RNG is installed. */
async function chooseStakeAndDeal(page: Page, stake: number): Promise<void> {
	const stakeButton = page.locator(`button[data-stake="${stake}"]`);
	await stakeButton.click();
	await expect(stakeButton).toHaveAttribute('aria-pressed', 'true');
	await page.locator('#big-two-deal').click();
}

/**
 * One shared journey: play seed 219 at stake 5 to seat 0's 29-point win by
 * driving every human turn through Hint (then Play, or Pass when the hint
 * recommends passing) while the rivals keep their normal pacing. Returns the
 * balance read before the hand for the +145 adoption checks.
 */
async function playSeededWinningHand(
	page: Page,
	options: { enterFromLobby?: boolean } = {},
): Promise<number> {
	if (options.enterFromLobby) {
		await page.goto('/', { waitUntil: 'domcontentloaded' });
		await page.locator('a.deco-card[href="/games/big-two"]').click();
	} else {
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
	}
	const root = page.locator('#big-two-root');
	await expect(root).toHaveAttribute('data-guest-mode', options.enterFromLobby ? 'true' : 'false');
	await expect(page.getByTestId('chip-balance')).toContainText('chips');
	const startingBalance = parseChips(await page.getByTestId('chip-balance').textContent());

	await chooseStakeAndDeal(page, 5);

	// Seed 219 deals seat 0 the 3♦: the human opens with a full hand, so
	// leading Pass and an invalid (empty) Play are both disabled.
	await expect(
		page.locator('#big-two-hand button.big-two-card[data-card-id="3:diamonds"]'),
	).toBeVisible();
	await expect(page.locator('#big-two-hand button.big-two-card:visible')).toHaveCount(13);
	await expect(page.locator('#big-two-pass')).toBeDisabled();
	await expect(page.locator('#big-two-play')).toBeDisabled();

	// Sorting is a display projection: the same cards stay selected.
	const selected = page.locator('#big-two-hand button.big-two-card[aria-pressed="true"]');
	await page.locator('#big-two-hand button.big-two-card[data-card-id="2:diamonds"]').click();
	await page.locator('#big-two-hand button.big-two-card[data-card-id="13:hearts"]').click();
	await expect(selected).toHaveCount(2);
	await page.locator('#big-two-sort').click();
	const sortedIds = await selected.evaluateAll((buttons) =>
		buttons.map((button) => (button as HTMLElement).dataset.cardId ?? '').sort(),
	);
	expect(sortedIds).toEqual(['13:hearts', '2:diamonds']);
	await page.locator('#big-two-sort').click();
	await expect(selected).toHaveCount(2);

	await followHintToResult(page);

	// Seed 219 finishes with a 29-point seat-0 win: [0, 5, 2, 11] remaining —
	// every rival count below 13 proves each rival acted — worth +145 at
	// stake 5.
	await expect(page.locator('#big-two-result-winner')).toHaveText('You win the hand!');
	await expect(page.locator('#big-two-result-counts')).toHaveText(
		'You: 0 · Shark: 5 · Maniac: 2 · Rock: 11',
	);
	await expect(page.locator('#big-two-result-delta')).toHaveText('+145 chips');
	return startingBalance;
}

/**
 * Drive every human turn through the real UI until the result appears: Hint
 * either selects a playable combo (then Play) or recommends passing (then
 * Pass). Bounded so a broken table can never hang the run.
 */
async function followHintToResult(page: Page): Promise<void> {
	const hint = page.locator('#big-two-hint');
	const picked = page.locator('#big-two-hand button.big-two-card[aria-pressed="true"]');
	for (let turn = 0; turn < MAX_HUMAN_TURNS; turn += 1) {
		if (await page.locator('#big-two-result').isVisible()) return;
		await expect(hint).toBeEnabled({ timeout: HUMAN_TURN_TIMEOUT });
		await hint.click();
		if ((await picked.count()) > 0) {
			await page.locator('#big-two-play').click();
		} else {
			await page.locator('#big-two-pass').click();
		}
	}
	throw new Error(`the hand did not finish within ${MAX_HUMAN_TURNS} human turns`);
}

test.describe('Big Two guest', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('plays seed 219 to a 29-point win locally without wallet settlement', async ({ page }) => {
		const walletRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) walletRequests.push(request.url());
		});
		await installSeededDeal(page, 219);
		const startingBalance = await playSeededWinningHand(page, { enterFromLobby: true });

		// The win is shown and persisted in the guest bankroll only.
		await expect(page.getByTestId('chip-balance')).toHaveText(
			`${(startingBalance + 145).toLocaleString('en-US')} chips`,
		);
		expect(await page.evaluate(() => localStorage.getItem('big-two-bankroll:anonymous'))).toBe(
			String(startingBalance + 145),
		);

		// The persisted bankroll survives a reload.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(page.getByTestId('chip-balance')).toHaveText(
			`${(startingBalance + 145).toLocaleString('en-US')} chips`,
		);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('seed 717 lets the Shark open a straight while the human holds jacks full', async ({
		page,
	}) => {
		await installSeededDeal(page, 717);
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'true');
		await chooseStakeAndDeal(page, 1);

		// The Shark holds the 3♦, so seat 1 is the seat to play and the human waits.
		await expect(page.locator('[data-seat="1"]')).toHaveAttribute('data-active', 'true');
		for (const id of ['9:diamonds', '9:spades', '11:diamonds', '11:hearts', '11:spades']) {
			await expect(
				page.locator(`#big-two-hand button.big-two-card[data-card-id="${id}"]`),
			).toBeVisible();
		}

		// The Shark opens 3♦4♠5♦6♦7♠ (eight cards left); seats 2 and 3 pass
		// before the human must beat the straight on their turn.
		await expect(page.locator('#big-two-lead-author')).toHaveText('Shark', {
			timeout: HUMAN_TURN_TIMEOUT,
		});
		await expect(page.locator('#big-two-lead-combo')).toHaveText('Straight');
		await expect(page.locator('[data-seat="1"] [data-seat-count]')).toHaveText('8');
		await expect(page.locator('[data-seat="2"] [data-seat-pass]')).toBeVisible();
		await expect(page.locator('[data-seat="3"] [data-seat-pass]')).toBeVisible();
		await expect(page.locator('#big-two-hint')).toBeEnabled({ timeout: HUMAN_TURN_TIMEOUT });
	});

	test('fits 390×844 without horizontal overflow and keeps exposed cards and actions tappable', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await installSeededDeal(page, 219);
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'true');
		await chooseStakeAndDeal(page, 5);
		await expect(page.locator('#big-two-hand button.big-two-card:visible')).toHaveCount(13);

		// Every in-hand action must be exposed on the human's opening turn: a
		// missing Hint/Sort/Play/Pass fails here instead of being skipped by the
		// tap sweep below. Deal / New Hand are phase-only controls, asserted by
		// the journey's own phase assertions.
		for (const id of ['big-two-hint', 'big-two-sort', 'big-two-play', 'big-two-pass']) {
			await expect(page.locator(`#${id}`)).toBeVisible();
		}

		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390,
		);

		// Every exposed card and action is tappable. The Astro dev toolbar is a
		// dev-server-only overlay at the bottom of the viewport (production has
		// none), so remove it before measuring real tap targets.
		const blocked = await page.evaluate(() => {
			document.querySelector('astro-dev-toolbar')?.remove();
			const offenders: string[] = [];
			const selectors = [
				'#big-two-hand button.big-two-card',
				'#big-two-pass',
				'#big-two-play',
				'#big-two-hint',
				'#big-two-sort',
			];
			for (const selector of selectors) {
				for (const element of document.querySelectorAll<HTMLElement>(selector)) {
					const label = `${selector}${element.dataset.cardId ? `:${element.dataset.cardId}` : ''}`;
					// No silent skips: a hidden or zero-size element is itself a
					// failure — the assertions above already demand every action
					// and every dealt card on screen.
					if (element.hidden || (element.checkVisibility && !element.checkVisibility())) {
						offenders.push(`${label} (hidden)`);
						continue;
					}
					element.scrollIntoView({ block: 'nearest' });
					const rect = element.getBoundingClientRect();
					if (rect.width === 0 || rect.height === 0) {
						offenders.push(`${label} (zero size)`);
						continue;
					}
					// Actions must be tappable at their centre. The phone hand fan
					// overlaps card centres by design, so a card only needs one tap
					// that lands inside its own (exposed) area.
					const points: Array<[number, number]> = [];
					if (selector.includes('big-two-card')) {
						for (let fx = 0.1; fx <= 0.9; fx += 0.2) {
							for (let fy = 0.25; fy <= 0.75; fy += 0.25) {
								points.push([rect.left + rect.width * fx, rect.top + rect.height * fy]);
							}
						}
					} else {
						points.push([rect.left + rect.width / 2, rect.top + rect.height / 2]);
					}
					const tappable = points.some(([x, y]) => {
						const hit = document.elementFromPoint(x, y);
						return hit !== null && element.contains(hit);
					});
					if (!tappable) offenders.push(`${label} (covered)`);
				}
			}
			return offenders;
		});
		expect(blocked).toEqual([]);
	});

	test('reduced motion keeps the selected-card lift and leaves neighbour indices exposed', async ({
		page,
	}) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await installSeededDeal(page, 219);
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'true');
		await chooseStakeAndDeal(page, 5);
		await expect(page.locator('#big-two-hand button.big-two-card:visible')).toHaveCount(13);

		// Seed 219 deals seat 0 the 3♦, so the dealt fan is interactive at once.
		// Keyboard selection must still LIFT the card under reduced motion: the
		// lift rides the `translate` property, which the global reduced-motion
		// :hover/:focus transform reset does not touch.
		const card = page.locator('#big-two-hand button.big-two-card:visible').nth(6);
		await card.focus(); // may scroll the fan into view — measure after it settles
		const before = await card.evaluate((el) => el.getBoundingClientRect().top);
		await page.keyboard.press('Space');
		await expect(card).toHaveAttribute('aria-pressed', 'true');
		const after = await card.evaluate((el) => el.getBoundingClientRect().top);
		expect(Math.round(before - after)).toBe(22);

		// The right neighbour's corner index stays unobstructed: hit-testing its
		// centre must land inside the neighbour, never on the raised card (the
		// lift slides the card up BENEATH the DOM-later neighbour).
		const covered = await page.evaluate(() => {
			const cards = [
				...document.querySelectorAll<HTMLButtonElement>('#big-two-hand button.big-two-card'),
			].filter((el) => !el.hidden);
			const raisedIndex = cards.findIndex((el) => el.getAttribute('aria-pressed') === 'true');
			const neighbour = cards[raisedIndex + 1];
			if (!neighbour) return 'no right neighbour';
			const corner = neighbour.querySelector('.card-corner-top');
			if (!corner) return 'no corner index';
			const rect = corner.getBoundingClientRect();
			const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return hit !== null && neighbour.contains(hit)
				? null
				: `covered by ${hit?.className ?? 'nothing'}`;
		});
		expect(covered).toBeNull();
	});

	test('a 38-chip bankroll is out of chips until the guest reset restores practice chips', async ({
		page,
	}) => {
		// Seed before the first load; the sessionStorage guard keeps the reload
		// after the reset from re-seeding the stale 38. The seed-2 shuffle is
		// armed for the broke-hand segment below (its one-shot Deal listener
		// stays idle until that segment's first Deal click).
		await page.addInitScript(() => {
			if (sessionStorage.getItem('e2e-bankroll-seeded') === '1') return;
			localStorage.setItem('big-two-bankroll:anonymous', '38');
			sessionStorage.setItem('e2e-bankroll-seeded', '1');
		});
		await installSeededDeal(page, 2);
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'true');

		// 38 < 39 * 1: no stake is affordable, so the whole board is the
		// out-of-chips state — the status shows and nothing can start a hand.
		await expect(page.locator('#big-two-out-of-chips')).toBeVisible();
		const stakes = page.locator('button[data-stake]');
		await expect(stakes).toHaveCount(4); // STAKES = [1, 5, 10, 25]
		for (const stake of await stakes.all()) await expect(stake).toBeDisabled();
		await expect(page.locator('#big-two-deal')).toBeDisabled();
		await expect(page.locator('#btn-guest-reset')).toBeVisible();

		await page.locator('#btn-guest-reset').click();
		await expect(page.getByTestId('chip-balance')).toHaveText('1,000 chips');
		await expect(page.locator('#big-two-out-of-chips')).toBeHidden();
		for (const stake of await stakes.all()) await expect(stake).toBeEnabled();
		await expect(page.locator('#big-two-deal')).toBeEnabled();
		await expect(page.locator('#btn-guest-reset')).toBeHidden();

		// The reset itself persisted 1,000: the reload below re-seeds nothing.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(page.getByTestId('chip-balance')).toHaveText('1,000 chips');

		// A finished hand that leaves the player below the 39-chip floor keeps
		// the out-of-chips status on screen even though the stake board is
		// phase-hidden: seed 2 with an always-passing human at stake 25 costs
		// 975 chips, finishing broke at 25 (the unit fixture's documented seed-2
		// loss, driven through the real Pass button).
		await chooseStakeAndDeal(page, 25);
		for (let turn = 0; turn < MAX_HUMAN_TURNS; turn += 1) {
			if (await page.locator('#big-two-result').isVisible()) break;
			// The hand can finish between the check and the click (the last
			// bot move lands while Pass is already disabled); the result wait
			// below is the guard against a genuinely stuck table.
			await page
				.locator('#big-two-pass')
				.click({ timeout: HUMAN_TURN_TIMEOUT })
				.catch(() => {});
		}
		await page.locator('#big-two-result').waitFor({ state: 'visible', timeout: 30_000 });
		await expect(page.locator('#big-two-out-of-chips')).toBeVisible();
	});
});

test.describe('Big Two signed in', () => {
	test('settles exactly one seeded winning command and adopts the server balance', async ({
		page,
	}) => {
		const commands: Array<Record<string, unknown>> = [];
		// The page's view of the settlement response, used for the 2xx and
		// balance-source checks below.
		const settleResponsePromise = page.waitForResponse((response) =>
			response.url().includes('/api/wallet/settle'),
		);
		// Let the settlement reach the local wallet, then verify what it did.
		await page.route(SETTLE_ROUTE, async (route) => {
			commands.push(route.request().postDataJSON() as Record<string, unknown>);
			const response = await route.fetch();
			await route.fulfill({ response });
		});
		await installSeededDeal(page, 219);
		await playSeededWinningHand(page);

		// The single finished hand sends exactly one command: one round, one
		// win, +145 chips at stake 5.
		await expect.poll(() => commands.length).toBe(1);
		expect(commands[0]).toMatchObject({
			game: 'big-two',
			delta: 145,
			stats: { rounds: 1, wins: 1, losses: 0, biggestWin: 145 },
		});

		// The wallet answered 2xx with an authoritative numeric balance.
		const settleResponse = await settleResponsePromise;
		expect(settleResponse.status()).toBeGreaterThanOrEqual(200);
		expect(settleResponse.status()).toBeLessThan(300);
		const serverBalance = ((await settleResponse.json()) as { balance: unknown }).balance;
		expect(typeof serverBalance).toBe('number');
		expect(Number.isFinite(serverBalance as number)).toBe(true);

		// The table adopted the SERVER number: the header and the result banner
		// show the response balance, not a locally computed one.
		const serverText = `${(serverBalance as number).toLocaleString('en-US')} chips`;
		await expect(page.getByTestId('chip-balance')).toHaveText(serverText);
		await expect(page.locator('#big-two-result-balance')).toHaveText(serverText);
		await expect(page.locator('#big-two-new-hand')).toBeVisible();

		// No late duplicate: still exactly one command once the settled UI is
		// up, after an extra settle window, and after New Hand — which must not
		// settle anything.
		expect(commands).toHaveLength(1);
		await page.waitForTimeout(1_000);
		expect(commands).toHaveLength(1);
		await page.locator('#big-two-new-hand').click();
		await expect(page.locator('#big-two-new-hand')).toBeHidden();
		expect(commands).toHaveLength(1);
	});

	test('adopts a fulfilled authoritative balance instead of its local arithmetic', async ({
		page,
	}) => {
		// Read the signed-in starting balance before the journey so the
		// fulfilled server number can sit exactly 7 chips above the client's
		// local expectation — a number no local arithmetic can produce.
		await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'false');
		await expect(page.getByTestId('chip-balance')).toContainText('chips');
		const startingBalance = parseChips(await page.getByTestId('chip-balance').textContent());
		const authoritativeBalance = startingBalance + 145 + 7;

		let commands = 0;
		await page.route(SETTLE_ROUTE, async (route) => {
			commands += 1;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ balance: authoritativeBalance, duplicate: false }),
			});
		});
		await installSeededDeal(page, 219);
		await playSeededWinningHand(page);

		expect(commands).toBe(1);
		const authoritativeText = `${authoritativeBalance.toLocaleString('en-US')} chips`;
		await expect(page.getByTestId('chip-balance')).toHaveText(authoritativeText);
		await expect(page.locator('#big-two-result-balance')).toHaveText(authoritativeText);
	});
});

test.describe('Big Two card-back isolation', () => {
	/** The cheapest non-default Poker back, equipped through the shop API. */
	const EQUIPPED_BACK_ID = 'card-back-sapphire';
	const EQUIPPED_BACK_IMAGE = '/images/shop/card-back-sapphire.webp';
	const STANDARD_BACK_IMAGE = '/images/poker/card-back.webp';
	/** The 5,000-chip item price plus a comfortable spending buffer. */
	const TARGET_BALANCE = 15_000;

	/** Computed background-image of the first element matching a selector. */
	function computedBackgroundImage(page: Page, selector: string): Promise<string> {
		return page.evaluate((sel) => {
			const el = document.querySelector(sel);
			if (!el) throw new Error(`${sel} not found`);
			return getComputedStyle(el).backgroundImage;
		}, selector);
	}

	type SettleAttempt = { ok: boolean; status: number; data: { balance?: unknown } | null };

	/**
	 * Settles one wallet round through in-page fetch on the missions page.
	 * The POST must go through the page (not `page.request`) because
	 * APIRequestContext traffic is invisible to page request listeners.
	 */
	async function settleViaPage(page: Page, body: Record<string, unknown>): Promise<SettleAttempt> {
		return page.evaluate(async (payload): Promise<SettleAttempt> => {
			const response = await fetch('/api/wallet/settle', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});
			return {
				ok: response.ok,
				status: response.status,
				data: (await response.json().catch(() => null)) as { balance?: unknown } | null,
			};
		}, body);
	}

	/**
	 * Tops the isolated user's wallet up through the same settled wallet API
	 * e2e/global-setup.ts provisions with: read the balance off the missions
	 * page first, then loop at most five times crediting only the outstanding
	 * shortfall, stopping as soon as the target is met. A balance that already
	 * covers the target issues no settlement at all, so a second call for the
	 * same user sends zero settle requests (a 409 replay just retries with a
	 * fresh settlement id).
	 */
	async function fundIsolatedUser(page: Page, baseURL: string): Promise<void> {
		await page.goto(`${baseURL}/missions`, { waitUntil: 'networkidle' });
		await page
			.locator('[data-chip-balance]')
			.first()
			.waitFor({ state: 'attached', timeout: 10_000 });
		let current = parseChips(await page.locator('[data-chip-balance]').first().innerText());
		for (let attempt = 0; current < TARGET_BALANCE && attempt < 5; attempt++) {
			const delta = Math.min(TARGET_BALANCE - current, 1_000_000);
			const settle = await settleViaPage(page, {
				settlementId: `e2e-big-two-cosmetic-${Date.now()}-${attempt}`,
				game: 'blackjack',
				delta,
				stats: { rounds: 1, wins: 1, losses: 0, biggestWin: delta },
			});
			if (settle.status === 409) continue;
			expect(settle.ok).toBe(true);
			if (typeof settle.data?.balance !== 'number') {
				throw new Error('Wallet settlement succeeded but returned no balance');
			}
			current = settle.data.balance;
		}
		if (current < TARGET_BALANCE) {
			throw new Error(`Chip balance top-up did not reach ${TARGET_BALANCE} (${current})`);
		}
	}

	/**
	 * Ensures the isolated user owns the sapphire back and has it equipped,
	 * through the same shop API the shop journey posts to. Rerun-safe: an
	 * already-owned purchase answers 409 and still leaves the item owned, and
	 * equipping an owned item is idempotent (200 every time).
	 */
	async function ownAndEquipSapphireBack(page: Page, baseURL: string): Promise<void> {
		const purchase = await page.request.post(`${baseURL}/api/shop/purchase`, {
			data: { itemId: EQUIPPED_BACK_ID },
		});
		expect([200, 409]).toContain(purchase.status());
		const equip = await page.request.post(`${baseURL}/api/shop/equip`, {
			data: { itemId: EQUIPPED_BACK_ID },
		});
		expect(equip.status()).toBe(200);
	}

	test('an equipped Poker back reaches Poker but leaves every Big Two card on the standard artwork', async ({
		browser,
		baseURL,
	}) => {
		// Settlements and a 5,000-chip purchase mutate per-user server state:
		// run on an isolated user so parallel workers and reruns never race a
		// balance the shared e2e user has already spent.
		const { context, page } = await createIsolatedPage(browser, baseURL, {
			emailPrefix: 'e2e-big-two-cosmetic',
			namePrefix: 'E2E Big Two Cosmetic',
		});
		try {
			// Fresh users start at 10,000 chips, so the first call settles a real
			// shortfall — proving the listener below actually counts settle
			// traffic before the idempotence assertion trusts its zero.
			let settleRequests = 0;
			const countSettle = (request: { url(): string }) => {
				if (request.url().includes('/api/wallet/settle')) settleRequests++;
			};
			page.on('request', countSettle);
			await fundIsolatedUser(page, baseURL!);
			expect(settleRequests).toBeGreaterThanOrEqual(1);

			// Idempotence: funding the SAME user again must issue no settlement.
			settleRequests = 0;
			await fundIsolatedUser(page, baseURL!);
			expect(settleRequests).toBe(0);
			page.off('request', countSettle);

			await ownAndEquipSapphireBack(page, baseURL!);

			// Sanity: the equip took effect — a Poker facedown deco paints sapphire.
			await page.goto('/games/poker', { waitUntil: 'domcontentloaded' });
			expect(await computedBackgroundImage(page, '.card-back-deco')).toContain(EQUIPPED_BACK_IMAGE);

			// Same authenticated context, Big Two: after a real painted lead,
			// inject ONLY the shop variable on the Big Two root — never
			// --card-back-image — then force the first lead slot into its
			// facedown state through the hooks PaintedCardSlot already ships
			// (un-hide [data-card-back], hide the face and placeholder) and read
			// what the cascade would paint. Only a sheet that maps
			// --card-back-image from --poker-card-back-image on Big Two can leak
			// the equipped back into this assertion.
			await installSeededDeal(page, 717);
			await page.goto('/games/big-two', { waitUntil: 'domcontentloaded' });
			await expect(page.locator('#big-two-root')).toHaveAttribute('data-guest-mode', 'false');
			await chooseStakeAndDeal(page, 1);
			await expect(page.locator('#big-two-lead-combo')).toHaveText('Straight', {
				timeout: HUMAN_TURN_TIMEOUT,
			});
			const leadFace = page
				.locator('.bt-lead-cards .card-slot')
				.first()
				.locator('[data-card-face]');
			await expect(leadFace).toBeVisible();

			await page.evaluate((imagePath) => {
				const root = document.querySelector('#big-two-root');
				if (!(root instanceof HTMLElement)) throw new Error('#big-two-root not found');
				root.style.setProperty('--poker-card-back-image', `url('${imagePath}')`);
			}, EQUIPPED_BACK_IMAGE);

			const forcedBackImage = await page.evaluate(() => {
				const slot = document.querySelector('#big-two-root .bt-lead-cards .card-slot');
				if (!slot) throw new Error('lead slot not found');
				const back = slot.querySelector('[data-card-back]');
				const face = slot.querySelector('[data-card-face]');
				const placeholder = slot.querySelector('[data-placeholder]');
				if (!back || !face) throw new Error('card-back hooks not found');
				back.classList.remove('hidden');
				face.classList.add('hidden');
				placeholder?.classList.add('hidden');
				const deco = back.querySelector('.card-back-deco');
				if (!deco) throw new Error('.card-back-deco not found');
				return getComputedStyle(deco).backgroundImage;
			});
			expect(forcedBackImage).toContain(STANDARD_BACK_IMAGE);
			expect(forcedBackImage).not.toContain(EQUIPPED_BACK_IMAGE);

			// The decorative rival backs paint the STANDARD card-back artwork:
			// Big Two never maps the shop variable, so an equipped Poker back
			// cannot reach them — and injecting --poker-card-back-image on the
			// root (as above) must not leak either.
			const rivalBackImage = await computedBackgroundImage(page, '.bt-back');
			expect(rivalBackImage).toContain(STANDARD_BACK_IMAGE);
			expect(rivalBackImage).not.toContain(EQUIPPED_BACK_IMAGE);
		} finally {
			await context.close();
		}
	});
});
