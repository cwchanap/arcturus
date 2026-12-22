import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { createIsolatedPage } from './isolated-page';

async function gotoCraps(page: Page) {
	await page.goto('/games/craps', { waitUntil: 'networkidle' });
}

const createIsolatedCrapsPage = (browser: Browser, baseURL?: string) =>
	createIsolatedPage(browser, baseURL, {
		emailPrefix: 'craps-sync',
		namePrefix: 'Craps Sync',
		navigate: gotoCraps,
	});

async function rollSnakeEyes(page: Page): Promise<void> {
	await page.evaluate(() => {
		Math.random = () => 0; // A come-out 1 + 1 settles the Pass Line wager immediately.
	});
	await page.getByTestId('roll-button').click();
	await expect(page.locator('#roll-total')).toHaveText('2');
}

function parseBalance(text: string): number {
	const normalized = text.replace(/,/g, '');
	const match = normalized.match(/-?\d+(?:\.\d+)?/);
	return Number(match?.[0] ?? '0');
}

async function ensureMinimumBalance(page: Page, minimumBalance: number): Promise<void> {
	const maxAttempts = 5;

	for (let attempt = 0; attempt < maxAttempts; attempt++) {
		await gotoCraps(page);
		const balanceText = await page
			.locator('#chip-balance')
			.innerText()
			.catch(() => '');
		const balance = parseBalance(balanceText);
		if (balance >= minimumBalance) return;

		const delta = minimumBalance - balance;
		const result = await page.evaluate(
			async ({ delta }) => {
				const response = await fetch('/api/wallet/settle', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						settlementId: `e2e-craps-topup-${crypto.randomUUID()}`,
						game: 'craps',
						delta,
						stats: { rounds: 1, wins: 1, losses: 0, biggestWin: delta },
					}),
				});

				return {
					ok: response.ok,
					status: response.status,
				};
			},
			{ delta },
		);

		if (result.ok || result.status === 409) continue;

		throw new Error(`Failed to top up craps balance for test (status ${result.status})`);
	}

	throw new Error(`Failed to reach minimum craps balance ${minimumBalance} after retries`);
}

// Test setup: leaves the isolated user with exactly `target` chips. The adjustment
// is a settlement made before the measured roll.
async function setExactCrapsBalance(page: Page, target: number): Promise<void> {
	await gotoCraps(page);
	const current = parseBalance(await page.locator('#chip-balance').innerText());
	const delta = target - current;
	if (delta === 0) return;
	const status = await page.evaluate(
		async ({ delta }) => {
			const response = await fetch('/api/wallet/settle', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					settlementId: `e2e-craps-exact-${crypto.randomUUID()}`,
					game: 'craps',
					delta,
					stats: {
						rounds: 1,
						wins: delta > 0 ? 1 : 0,
						losses: delta < 0 ? 1 : 0,
						biggestWin: Math.max(delta, 0),
					},
				}),
			});
			return response.status;
		},
		{ delta },
	);
	if (status !== 200) throw new Error(`Failed to set craps balance for test (status ${status})`);
	await gotoCraps(page);
}

test.describe('Craps — Initial State', () => {
	test('loads page with correct initial state', async ({ page }) => {
		await gotoCraps(page);

		await expect(page.getByRole('heading', { name: 'Craps', exact: true })).toBeVisible();
		await expect(page.locator('#chip-balance')).toBeVisible();
		await expect(page.locator('#phase-badge')).toContainText('Come-Out');
		await expect(page.getByTestId('roll-button')).toBeDisabled();
		await expect(page.locator('[data-bet-type="passLine"]')).toBeVisible();
		await expect(page.locator('[data-bet-type="dontPass"]')).toBeVisible();
		await expect(page.locator('[data-bet-type="field"]')).toBeVisible();
	});

	test('cabinet tabs retain wagers and the active-bets drawer restores focus', async ({ page }) => {
		await gotoCraps(page);
		await page.getByTestId('chip-5').click();
		await page.getByTestId('bet-buy4').click();
		await expect(page.getByTestId('bet-buy4').locator('.bet-amount')).toHaveText('5 chips');
		await page.getByRole('button', { name: 'Hardways & props', exact: true }).click();
		await expect(page.locator('#craps-main-bets')).toBeHidden();
		await page.getByTestId('bet-hard4').click();
		await expect(page.getByTestId('total-bet')).toHaveText('10 chips');
		await page.getByRole('button', { name: 'Main bets', exact: true }).click();
		await expect(page.getByTestId('bet-buy4').locator('.bet-amount')).toHaveText('5 chips');
		await page.getByRole('button', { name: 'Active Bets', exact: true }).click();
		await expect(page.getByRole('dialog', { name: 'Active Bets' })).toBeVisible();
		await expect(page.getByTestId('active-bets')).toContainText('Hard 4');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('button', { name: 'Active Bets', exact: true })).toBeFocused();
	});

	test('odds row is hidden during come-out', async ({ page }) => {
		await gotoCraps(page);
		await expect(page.locator('#odds-row')).toBeHidden();
	});
});

test.describe('Craps — Bet Placement', () => {
	test('places a Pass Line bet and enables Roll button', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 25);

		// Select $25 chip
		await page.getByTestId('chip-25').click();
		await page.click('[data-bet-type="passLine"]');

		await expect(page.getByTestId('total-bet')).toContainText('25 chips');
		await expect(page.getByTestId('roll-button')).toBeEnabled();
	});

	test('places multiple bet types', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 10);

		await page.getByTestId('chip-5').click();
		await page.click('[data-bet-type="passLine"]');
		await page.click('[data-bet-type="field"]');

		await expect(page.getByTestId('total-bet')).toContainText('10 chips');
	});

	test('Clear Bets removes all bets and resets total', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 25);

		await page.getByTestId('chip-25').click();
		await page.click('[data-bet-type="passLine"]');
		await page.getByTestId('clear-bets-button').click();

		await expect(page.getByTestId('total-bet')).toContainText('0 chips');
		await expect(page.getByTestId('roll-button')).toBeDisabled();
	});
});

test.describe('Craps — Game Flow', () => {
	test('rolling dice shows total and updates message', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 25);

		await page.getByTestId('chip-25').click();
		await page.click('[data-bet-type="passLine"]');
		await page.getByTestId('roll-button').click();

		// Wait for roll to complete (animation ~420ms + processing)
		await page.waitForTimeout(800);

		// Roll total should be a number 2–12
		const totalText = await page.locator('#roll-total').textContent();
		const total = parseInt(totalText ?? '0');
		expect(total).toBeGreaterThanOrEqual(2);
		expect(total).toBeLessThanOrEqual(12);

		// Message should be non-empty
		const msg = await page.locator('#game-message').textContent();
		expect(msg).toBeTruthy();
		expect(msg!.length).toBeGreaterThan(0);
	});

	test('rolling a point establishes point phase', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 100);

		// Keep rolling until a point is established
		await page.getByTestId('chip-5').click();
		await page.click('[data-bet-type="passLine"]');

		let pointEstablished = false;
		for (let attempt = 0; attempt < 15; attempt++) {
			await page.getByTestId('roll-button').click();
			await page.waitForTimeout(700);

			const phase = await page.locator('#phase-badge').textContent();
			if (phase?.includes('Point')) {
				pointEstablished = true;
				break;
			}
			// If natural or craps, place a new pass line bet and try again
			const rollBtn = page.getByTestId('roll-button');
			const disabled = await rollBtn.isDisabled();
			if (disabled) {
				await page.click('[data-bet-type="passLine"]');
			}
		}

		expect(pointEstablished).toBe(true);
		await expect(page.locator('#point-badge')).toBeVisible();
		await expect(page.locator('#odds-row')).toBeVisible();
	});

	test('roll history is populated after rolls', async ({ page }) => {
		await gotoCraps(page);
		await ensureMinimumBalance(page, 10);

		await page.getByTestId('chip-5').click();
		await page.click('[data-bet-type="passLine"]');
		await page.click('[data-bet-type="field"]');
		await expect(page.getByTestId('total-bet')).toContainText('10 chips');
		await page.getByTestId('roll-button').click();
		await page.waitForTimeout(700);

		const badges = page.getByTestId('roll-history').locator('.roll-badge');
		await expect(badges).toHaveCount(1);
	});

	test('blocks the next authenticated roll until the exact settlement is retried', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await ensureMinimumBalance(page, 100);
			const walletBalance = parseBalance(await page.locator('#chip-balance').innerText());
			const persistedSessionKey = await page.locator('#craps-root').evaluate((root) => {
				const userId = (root as HTMLElement).dataset.userId ?? 'anonymous';
				return `craps-session:${userId}`;
			});
			const settlementCommands: Array<Record<string, unknown>> = [];
			await page.route('**/api/wallet/settle', async (route) => {
				const command = route.request().postDataJSON() as Record<string, unknown>;
				settlementCommands.push(command);
				if (settlementCommands.length === 1) {
					await route.fulfill({
						status: 503,
						contentType: 'application/json',
						body: JSON.stringify({ error: 'offline' }),
					});
					return;
				}
				const delta = typeof command.delta === 'number' ? command.delta : 0;
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						balance: walletBalance + delta,
						duplicate: false,
					}),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			const snapshotBeforeFailedRoll = await page.evaluate(
				(sessionKey) => window.localStorage.getItem(sessionKey),
				persistedSessionKey,
			);
			await rollSnakeEyes(page);

			await expect(page.getByTestId('settlement-recovery')).toBeVisible();
			await expect(page.getByTestId('roll-button')).toBeDisabled();
			expect(settlementCommands).toHaveLength(1);
			// A failed settlement keeps the exact command only in the in-memory gate;
			// the resolved roll must not overwrite the last durable game snapshot.
			expect(
				await page.evaluate(
					(sessionKey) => window.localStorage.getItem(sessionKey),
					persistedSessionKey,
				),
			).toBe(snapshotBeforeFailedRoll);

			await page.getByTestId('retry-settlement').click();
			await expect(page.getByTestId('settlement-recovery')).toBeHidden();
			expect(settlementCommands).toHaveLength(2);
			expect(settlementCommands[1]).toEqual(settlementCommands[0]);
			// Retry success adopts the authoritative wallet result before clearing the
			// resolved, now-empty session snapshot.
			await expect
				.poll(
					async () =>
						page.evaluate(
							(sessionKey) => window.localStorage.getItem(sessionKey),
							persistedSessionKey,
						),
					{ timeout: 5000 },
				)
				.toBeNull();
		} finally {
			await context.close();
		}
	});

	test('reset ignores a refreshed balance from a different account binding', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await ensureMinimumBalance(page, 100);
			const walletBalance = parseBalance(await page.locator('#chip-balance').innerText());
			await page.route('**/api/wallet/settle', async (route) => {
				await route.fulfill({
					status: 503,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'offline' }),
				});
			});
			await page.route('**/api/chips/balance', async (route) => {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ balance: 5, accountBinding: 'wrong-account-binding' }),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			await rollSnakeEyes(page);
			await expect(page.getByTestId('settlement-recovery')).toBeVisible();

			await page.getByTestId('reset-settlement').click();

			await expect(page.getByTestId('settlement-recovery')).toBeHidden();
			expect(parseBalance(await page.locator('#chip-balance').innerText())).toBe(walletBalance);
		} finally {
			await context.close();
		}
	});

	test('defers the insufficient-chips overlay while account-mismatch recovery is visible', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			// Losing the only minimum wager empties the bankroll, the state that opens
			// the insufficient-chips overlay.
			await setExactCrapsBalance(page, 5);
			await page.route('**/api/wallet/settle', async (route) => {
				await route.fulfill({
					status: 409,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'SETTLEMENT_ACCOUNT_MISMATCH' }),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			await rollSnakeEyes(page);

			await expect(page.getByTestId('settlement-recovery')).toBeVisible();
			await expect(page.locator('#game-message')).toContainText(
				'You signed in as a different account in another tab. Reload this page before playing again.',
			);
			await expect(page.getByTestId('retry-settlement')).toBeDisabled();
			await expect(page.getByTestId('reset-settlement')).toBeDisabled();
			await expect(page.locator('#insufficient-overlay')).toBeHidden();
		} finally {
			await context.close();
		}
	});

	test('shows the insufficient-chips overlay once a deferred last-chip settlement succeeds on retry', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await setExactCrapsBalance(page, 5);
			let settleRequests = 0;
			await page.route('**/api/wallet/settle', async (route) => {
				settleRequests += 1;
				if (settleRequests > 1) return route.continue();
				await route.fulfill({
					status: 503,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'offline' }),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			await rollSnakeEyes(page);

			await expect(page.getByTestId('settlement-recovery')).toBeVisible();
			await expect(page.locator('#insufficient-overlay')).toBeHidden();

			// The retry settles the loss for real, leaving an empty bankroll that must
			// reopen the overlay once recovery clears.
			await page.getByTestId('retry-settlement').click();

			await expect(page.getByTestId('settlement-recovery')).toBeHidden();
			await expect(page.locator('#insufficient-overlay')).toBeVisible();
		} finally {
			await context.close();
		}
	});

	test('persists the settled session after an initial wallet success', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await ensureMinimumBalance(page, 100);
			const walletBalance = parseBalance(await page.locator('#chip-balance').innerText());
			const persistedSessionKey = await page.locator('#craps-root').evaluate((root) => {
				const userId = (root as HTMLElement).dataset.userId ?? 'anonymous';
				return `craps-session:${userId}`;
			});
			const settlementCommands: Array<Record<string, unknown>> = [];
			await page.route('**/api/wallet/settle', async (route) => {
				const command = route.request().postDataJSON() as Record<string, unknown>;
				settlementCommands.push(command);
				const delta = typeof command.delta === 'number' ? command.delta : 0;
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						balance: walletBalance + delta,
						duplicate: false,
					}),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			await rollSnakeEyes(page);

			await expect.poll(() => settlementCommands.length).toBe(1);
			await expect(page.getByTestId('settlement-recovery')).toBeHidden();
			await expect
				.poll(
					async () =>
						page.evaluate(
							(sessionKey) => window.localStorage.getItem(sessionKey),
							persistedSessionKey,
						),
					{ timeout: 5000 },
				)
				.toBeNull();
		} finally {
			await context.close();
		}
	});

	test('does not resurrect a settled wager after a failed settlement and page reload', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await ensureMinimumBalance(page, 100);
			const walletBalance = parseBalance(await page.locator('#chip-balance').innerText());
			const persistedSessionKey = await page.locator('#craps-root').evaluate((root) => {
				const userId = (root as HTMLElement).dataset.userId ?? 'anonymous';
				return `craps-session:${userId}`;
			});
			const settlementCommands: Array<Record<string, unknown>> = [];
			await page.route('**/api/wallet/settle', async (route) => {
				const command = route.request().postDataJSON() as Record<string, unknown>;
				settlementCommands.push(command);
				// Simulate a committed-but-response-lost settlement: the server
				// processes the request but the client never receives the result.
				await route.fulfill({
					status: 503,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'offline' }),
				});
			});

			await page.getByTestId('chip-5').click();
			await page.click('[data-bet-type="passLine"]');
			await rollSnakeEyes(page);

			// A settlement must have been attempted and failed.
			await expect(page.getByTestId('settlement-recovery')).toBeVisible();
			expect(settlementCommands).toHaveLength(1);

			// The authenticated session must not persist table state to localStorage.
			// If it did, a reload would restore the pre-roll wager and allow it to be
			// settled a second time under a new settlement id.
			expect(
				await page.evaluate(
					(sessionKey) => window.localStorage.getItem(sessionKey),
					persistedSessionKey,
				),
			).toBeNull();

			// Reload: the page re-renders the authoritative server balance and must
			// start with a clean come-out table — no resurrected wagers.
			await page.reload({ waitUntil: 'networkidle' });

			await expect(page.getByTestId('settlement-recovery')).toBeHidden();
			await expect(page.getByTestId('roll-button')).toBeDisabled();
			await expect(page.getByTestId('total-bet')).toContainText('0 chips');
			await expect(page.getByTestId('active-bets')).toContainText('No bets placed');
			expect(
				await page.evaluate(
					(sessionKey) => window.localStorage.getItem(sessionKey),
					persistedSessionKey,
				),
			).toBeNull();

			// The server balance is unchanged because the mocked settlement returned
			// 503 (no server-side commit in the test harness). The reloaded balance
			// must equal the original wallet balance — no wager is deducted.
			const balanceAfterReload = parseBalance(await page.locator('#chip-balance').innerText());
			expect(balanceAfterReload).toBe(walletBalance);
		} finally {
			await context.close();
		}
	});
});

test.describe('Craps — Guest Session', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('restores a played round and keeps error, win, and loss colors', async ({ page }) => {
		const pageErrors: string[] = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await page.addInitScript(() => {
			Math.random = () => 0.4; // Roll 3 + 3 before and after reload.
		});
		await gotoCraps(page);
		const startingBalance = parseBalance(await page.locator('#chip-balance').innerText());
		const message = page.locator('#game-message');
		const history = page.getByTestId('roll-history').locator('.roll-badge');

		await page.getByTestId('chip-5').click();
		await page.getByTestId('bet-passLine').click();
		await page.getByTestId('bet-passLine').click();
		await expect(message).toContainText('You can only have one Pass Line bet');
		await expect(message).toHaveCSS('color', 'rgb(154, 45, 51)');
		await page.getByTestId('roll-button').click();
		await expect(page.locator('#roll-total')).toHaveText('6');
		await expect(history).toHaveCount(1);

		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.locator('#phase-badge')).toContainText('Point');
		await expect(page.locator('#point-badge')).toContainText('6');
		await expect(page.locator('#roll-total')).toHaveText('6');
		await expect(page.locator('#die1-dots circle')).toHaveCount(3);
		await expect(page.locator('#die2-dots circle')).toHaveCount(3);
		await expect(history).toHaveCount(1);
		await expect(page.getByTestId('total-bet')).toHaveText('5 chips');
		await expect(page.getByTestId('chip-5')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('roll-button')).toBeEnabled();

		await page.getByTestId('roll-button').click();
		await expect(history).toHaveCount(2);
		await expect(message).toHaveCSS('color', 'rgb(47, 158, 111)');
		expect(parseBalance(await page.locator('#chip-balance').innerText())).toBe(startingBalance + 5);
		await expect(page.locator('#die1')).not.toHaveClass(/die-rolling/);

		await page.evaluate(() => {
			Math.random = () => 0; // Roll 1 + 1, losing the next Pass Line wager.
		});
		await page.getByTestId('bet-passLine').click();
		await page.getByTestId('roll-button').click();
		await expect(page.locator('#roll-total')).toHaveText('2');
		await expect(history).toHaveCount(3);
		await expect(message).toHaveCSS('color', 'rgb(154, 45, 51)');
		expect(parseBalance(await page.locator('#chip-balance').innerText())).toBe(startingBalance);
		expect(pageErrors).toEqual([]);
	});
});

test.describe('Craps — Active Bets Panel', () => {
	test('active bets shows placed bet', async ({ page }) => {
		await gotoCraps(page);

		await ensureMinimumBalance(page, 50);

		await page.getByTestId('chip-50').click();
		await page.click('[data-bet-type="passLine"]');

		await expect(page.getByTestId('total-bet')).toContainText('50 chips');
		await expect(page.getByTestId('active-bets')).toContainText('Pass Line');
		await expect(page.getByTestId('active-bets')).toContainText('50 chips');
	});

	test('balance decreases when bet is placed', async ({ page }) => {
		await ensureMinimumBalance(page, 100);

		const balanceBefore = parseBalance(await page.locator('#chip-balance').innerText());

		await page.getByTestId('chip-100').click();
		await page.click('[data-bet-type="passLine"]');
		await expect(page.getByTestId('total-bet')).toContainText('100 chips');

		const balanceAfter = parseBalance(await page.locator('#chip-balance').innerText());

		expect(balanceAfter).toBe(balanceBefore - 100);
	});
});

test.describe('Craps — Local Bet Clearing', () => {
	test('clearing bets refunds locally without wallet settlement', async ({ browser, baseURL }) => {
		const { context, page } = await createIsolatedCrapsPage(browser, baseURL);
		try {
			await ensureMinimumBalance(page, 200);
			let walletSettlementRequests = 0;
			page.on('request', (request) => {
				if (
					request.method() === 'POST' &&
					new URL(request.url()).pathname === '/api/wallet/settle'
				) {
					walletSettlementRequests += 1;
				}
			});

			// Place some removable bets
			await page.getByTestId('chip-25').click();
			await page.click('[data-bet-type="passLine"]');
			await page.click('[data-bet-type="field"]');
			await page.click('[data-bet-type="field"]');

			const balanceBeforeClear = parseBalance(await page.locator('#chip-balance').innerText());

			// Clear bets — the refund is a local mutation and must not settle a round.
			await page.getByTestId('clear-bets-button').click();

			// Balance should be refunded locally
			const balanceAfterClear = parseBalance(await page.locator('#chip-balance').innerText());
			expect(balanceAfterClear).toBe(balanceBeforeClear + 75); // passLine $25 + field $50
			await page.waitForTimeout(250);
			expect(walletSettlementRequests).toBe(0);

			const persistedSessionKey = await page.locator('#craps-root').evaluate((root) => {
				const userId = (root as HTMLElement).dataset.userId ?? 'anonymous';
				return `craps-session:${userId}`;
			});

			await expect
				.poll(
					async () =>
						page.evaluate(
							(sessionKey) => window.localStorage.getItem(sessionKey),
							persistedSessionKey,
						),
					{ timeout: 15000 },
				)
				.toBeNull();
			await page.evaluate(
				(sessionKey) => window.localStorage.removeItem(sessionKey),
				persistedSessionKey,
			);

			// Reload to verify the local session was cleared and the wallet remains unchanged.
			await page.reload({ waitUntil: 'networkidle' });
			const balanceAfterReload = parseBalance(await page.locator('#chip-balance').innerText());
			expect(balanceAfterReload).toBe(balanceAfterClear);
		} finally {
			await context.close();
		}
	});
});
