import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { createIsolatedPage } from './isolated-page';

async function gotoBaccarat(page: Page) {
	await page.goto('/games/baccarat', { waitUntil: 'networkidle' });
}

const createIsolatedBaccaratPage = (browser: Browser, baseURL?: string) =>
	createIsolatedPage(browser, baseURL, {
		emailPrefix: 'baccarat-sync',
		namePrefix: 'Baccarat Sync',
		navigate: gotoBaccarat,
	});

// Phase 3: Basic Baccarat Round (US1)
test.describe('Baccarat Game - Basic Round Flow', () => {
	test('should load baccarat page with correct initial state', async ({ page }) => {
		await gotoBaccarat(page);

		// Check page title
		await expect(page.getByRole('heading', { name: 'Baccarat', exact: true })).toBeVisible();

		// Check balance is displayed
		await expect(page.locator('#chip-balance')).toBeVisible();

		// Check betting areas are present
		await expect(page.locator('[data-bet-type="player"]')).toBeVisible();
		await expect(page.locator('[data-bet-type="banker"]')).toBeVisible();
		await expect(page.locator('[data-bet-type="tie"]')).toBeVisible();

		// Check deal button exists and is disabled (no bets)
		const dealButton = page.locator('#deal-button');
		await expect(dealButton).toBeVisible();
		await expect(dealButton).toBeDisabled();
	});

	test('should place a bet and enable deal button', async ({ page }) => {
		await gotoBaccarat(page);

		// Explicitly select the lowest-value chip to avoid relying on defaults
		const lowestChip = page.locator('.chip-select[data-amount="10"]');
		await lowestChip.click();
		await expect(lowestChip).toHaveClass(/selected/);

		// Click on player bet area
		const playerBetArea = page.locator('[data-bet-type="player"]');
		await playerBetArea.click();

		// Check bet is placed with the selected chip amount
		await expect(page.locator('#total-bet')).toContainText('10 chips');

		// Check deal button is enabled
		const dealButton = page.locator('#deal-button');
		await expect(dealButton).toBeEnabled();
	});

	test('should complete a full round with player bet', async ({ browser, baseURL }) => {
		const { context, page } = await createIsolatedBaccaratPage(browser, baseURL);
		try {
			await gotoBaccarat(page);

			// Get initial balance
			const balanceText = await page.locator('#chip-balance').textContent();
			const initialBalance = parseInt(balanceText?.replace(/[$,]/g, '') || '1000');

			// Select $50 chip
			await page.click('.chip-select[data-amount="50"]');

			// Place bet on player
			await page.click('[data-bet-type="player"]');

			// Click deal
			await page.click('#deal-button');

			// Wait for round result to appear
			await expect(page.locator('#round-result')).toBeVisible({ timeout: 15000 });

			// Check result shows winner
			const resultText = await page.locator('.result-winner').textContent();
			expect(resultText).toMatch(/Player Wins!|Banker Wins!|Tie!/);

			// Check scores are displayed
			await expect(page.locator('.result-scores')).toContainText('Player:');
			await expect(page.locator('.result-scores')).toContainText('Banker:');

			// Balance may stay the same on tie; only assert change on decisive outcomes
			const newBalanceText = await page.locator('#chip-balance').textContent();
			const newBalance = parseInt(newBalanceText?.replace(/[$,]/g, '') || '0');
			if (resultText?.includes('Tie')) {
				expect(newBalance).toBe(initialBalance);
			} else {
				expect(newBalance).not.toBe(initialBalance);
			}
		} finally {
			await context.close();
		}
	});

	test('should allow placing multiple bet types', async ({ page }) => {
		await gotoBaccarat(page);

		// Select $50 chip so each click adds $50; total expected = $100
		await page.click('.chip-select[data-amount="50"]');

		// Place bets on player and tie
		await page.click('[data-bet-type="player"]');
		await page.click('[data-bet-type="tie"]');

		// Check both bet areas are highlighted
		await expect(page.locator('[data-bet-type="player"]')).toHaveClass(/bet-area-active/);
		await expect(page.locator('[data-bet-type="tie"]')).toHaveClass(/bet-area-active/);

		// Total bet should be 100 chips (50 + 50)
		await expect(page.locator('#total-bet')).toContainText('100 chips');
	});

	test('should clear bets when clear button is clicked', async ({ page }) => {
		await gotoBaccarat(page);

		// Place a bet (select chip first to avoid flakiness)
		await page.click('.chip-select[data-amount="10"]');
		await page.click('[data-bet-type="player"]');
		await expect(page.locator('#total-bet')).not.toContainText(/\b0 chips/);

		// Click clear button
		await page.click('#clear-bets-button');

		// Check bets are cleared
		await expect(page.locator('#total-bet')).toContainText('0 chips');
		await expect(page.locator('#deal-button')).toBeDisabled();
	});

	test('should start new round after result', async ({ browser, baseURL }) => {
		const { context, page } = await createIsolatedBaccaratPage(browser, baseURL);
		try {
			await gotoBaccarat(page);

			// Play a round
			const chip = page.locator('.chip-select[data-amount="10"]');
			await chip.click();
			await expect(chip).toHaveClass(/selected/);

			await page.click('[data-bet-type="banker"]');
			const settlementResponsePromise = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname === '/api/wallet/settle' &&
					response.request().method() === 'POST',
			);
			await page.click('#deal-button');
			await expect(page.locator('#round-result')).toBeVisible({ timeout: 15000 });
			const settlementResponse = await settlementResponsePromise;
			expect(settlementResponse.ok()).toBe(true);

			// Click new round button
			await page.click('#new-round-button');

			// Check result is hidden
			await expect(page.locator('#round-result')).toBeHidden();

			// Check we can place new bets
			await expect(page.locator('#deal-button')).toBeDisabled();

			await chip.click();
			await expect(chip).toHaveClass(/selected/);

			await page.click('[data-bet-type="player"]');
			await expect(page.locator('#deal-button')).toBeEnabled();
		} finally {
			await context.close();
		}
	});

	test('should show reload instructions inside the result overlay after an account mismatch', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedBaccaratPage(browser, baseURL);
		try {
			await page.route('**/api/wallet/settle', async (route) => {
				await route.fulfill({
					status: 409,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'SETTLEMENT_ACCOUNT_MISMATCH' }),
				});
			});

			await page.click('.chip-select[data-amount="10"]');
			await page.click('[data-bet-type="player"]');
			await page.click('#deal-button');

			const overlay = page.locator('#round-result');
			await expect(overlay).toBeVisible({ timeout: 15000 });
			await expect(overlay).toContainText(
				'You signed in as a different account in another tab. Reload this page before playing again.',
			);
			await expect(overlay.locator('#btn-retry-settlement')).toBeDisabled();
			await expect(overlay.locator('#btn-reset-settlement')).toBeDisabled();
		} finally {
			await context.close();
		}
	});

	test('defers the insufficient-chips overlay while account-mismatch recovery is visible', async ({
		browser,
		baseURL,
	}) => {
		const { context, page } = await createIsolatedPage(browser, baseURL, {
			emailPrefix: 'baccarat-low-sync',
			namePrefix: 'Baccarat Low Sync',
		});
		try {
			// Give this isolated user exactly one minimum wager. The negative
			// adjustment is a test setup settlement, not part of the measured round.
			await page.evaluate(async () => {
				const balanceResponse = await fetch('/api/chips/balance');
				if (!balanceResponse.ok) throw new Error('failed to read test balance');
				const data = (await balanceResponse.json()) as { balance?: unknown };
				if (typeof data.balance !== 'number') throw new Error('invalid test balance');
				const delta = 10 - data.balance;
				if (delta === 0) return;
				const response = await fetch('/api/wallet/settle', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						settlementId: `e2e-baccarat-low-${crypto.randomUUID()}`,
						game: 'baccarat',
						delta,
						stats: {
							rounds: 1,
							wins: delta > 0 ? 1 : 0,
							losses: delta < 0 ? 1 : 0,
							biggestWin: Math.max(delta, 0),
						},
					}),
				});
				if (!response.ok) throw new Error(`failed to adjust test balance: ${response.status}`);
			});

			// A constant-zero shuffle is deterministic regardless of unrelated
			// random consumers: banker wins naturally 9 over player 1, so a 10-chip
			// player wager loses the whole balance.
			await page.addInitScript(() => {
				Math.random = () => 0;
			});
			await page.route('**/api/wallet/settle', async (route) => {
				await route.fulfill({
					status: 409,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'SETTLEMENT_ACCOUNT_MISMATCH' }),
				});
			});
			await gotoBaccarat(page);

			await page.click('.chip-select[data-amount="10"]');
			await page.click('[data-bet-type="player"]');
			await page.click('#deal-button');

			const overlay = page.locator('#round-result');
			await expect(overlay).toBeVisible({ timeout: 15000 });
			await expect(overlay).toContainText(
				'You signed in as a different account in another tab. Reload this page before playing again.',
			);
			await expect(overlay.locator('#btn-retry-settlement')).toBeDisabled();
			await expect(overlay.locator('#btn-reset-settlement')).toBeDisabled();
			await expect(page.locator('#insufficient-chips-overlay')).toBeHidden();
		} finally {
			await context.close();
		}
	});

	test('should update scoreboard after round', async ({ browser, baseURL }) => {
		const { context, page } = await createIsolatedBaccaratPage(browser, baseURL);
		try {
			await gotoBaccarat(page);

			// Play a round
			await page.click('.chip-select[data-amount="10"]');
			await page.click('[data-bet-type="player"]');
			await page.click('#deal-button');
			await expect(page.locator('#round-result')).toBeVisible({ timeout: 15000 });

			// Check scoreboard has an entry
			await expect(page.locator('#scoreboard .scoreboard-dot')).toHaveCount(1);
		} finally {
			await context.close();
		}
	});
});

// Phase 4: Side Bets (US2)
test.describe('Baccarat Game - Side Bets', () => {
	test('should place player pair bet', async ({ page }) => {
		await gotoBaccarat(page);

		// Select chip and place main bet before side bet
		const chip = page.locator('.chip-select[data-amount="10"]');
		await chip.click();
		await expect(chip).toHaveClass(/selected/);

		const playerBet = page.locator('[data-bet-type="player"]');
		await playerBet.click();
		await expect(playerBet).toHaveClass(/bet-area-active/);

		// Place side bet
		const playerPairBet = page.locator('[data-bet-type="playerPair"]');
		await playerPairBet.click();

		// Check side bet is active (main bet remains active)
		await expect(playerPairBet).toHaveClass(/bet-area-active/);
		await expect(playerBet).toHaveClass(/bet-area-active/);
	});

	test('should place banker pair bet', async ({ page }) => {
		await gotoBaccarat(page);

		// Select chip and place required main bet
		const chip = page.locator('.chip-select[data-amount="10"]');
		await chip.click();
		await expect(chip).toHaveClass(/selected/);

		const bankerBet = page.locator('[data-bet-type="banker"]');
		await bankerBet.click();
		await expect(bankerBet).toHaveClass(/bet-area-active/);

		// Place side bet
		const bankerPairBet = page.locator('[data-bet-type="bankerPair"]');
		await bankerPairBet.click();

		// Check both bets are active
		await expect(bankerPairBet).toHaveClass(/bet-area-active/);
		await expect(bankerBet).toHaveClass(/bet-area-active/);
	});

	test('should complete round with side bet', async ({ browser, baseURL }) => {
		const { context, page } = await createIsolatedBaccaratPage(browser, baseURL);
		try {
			await gotoBaccarat(page);

			// Select $50 chip for deterministic bet amounts
			await page.click('.chip-select[data-amount="50"]');

			// Place main bet and side bet
			await page.click('[data-bet-type="player"]');
			await page.click('[data-bet-type="playerPair"]');

			// Deal
			await page.click('#deal-button');
			await expect(page.locator('#round-result')).toBeVisible({ timeout: 15000 });

			// Check results show both bet outcomes
			await expect(page.locator('.result-bets')).toContainText('Player');
			await expect(page.locator('.result-bets')).toContainText('P. Pair');
		} finally {
			await context.close();
		}
	});
});
