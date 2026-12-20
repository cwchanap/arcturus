import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// The bankroll seed init script only runs on the active baseURL's main
// document; worktree configs may override the repo default's port.
const DEFAULT_BASE_URL = 'http://localhost:2000';

async function dealBlackjackHand(page: Page, bet: number = 50) {
	for (let attempt = 0; attempt < 5; attempt++) {
		await page.fill('#bet-amount', String(bet));
		await page.getByRole('button', { name: 'Deal' }).click();
		await page.locator('#game-controls').waitFor({ state: 'visible' });

		const newRoundButton = page.getByRole('button', { name: 'New Round' });
		const finished = await newRoundButton.isVisible().catch(() => false);
		if (!finished) return;

		await page.reload({ waitUntil: 'networkidle' });
	}

	throw new Error('Unable to reach player turn for testing');
}

// Guest journeys must stay local-only. This single guard watches every
// account-state endpoint the games can reach: /api/wallet/ (chip
// settlement), /api/games/ (authenticated game actions), /api/roulette/spin
// (roulette's authenticated spin), /api/achievements/sng-champion (SNG
// champion write) and /api/missions/ (the Poker table mission strip renders
// only for authenticated sessions, so POST /api/missions/claim is
// unreachable for guests — included so a regression fails loudly). Safe to
// exclude: BYOK AI requests go directly to the user-configured provider
// host, never through /api/.
function trackGuestAccountRequests(page: Page): string[] {
	const requests: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (
			url.includes('/api/wallet/') ||
			url.includes('/api/games/') ||
			url.includes('/api/roulette/spin') ||
			url.includes('/api/achievements/sng-champion') ||
			url.includes('/api/missions/')
		) {
			requests.push(url);
		}
	});
	return requests;
}

type PublicGame = {
	path: string;
	rootSelector: string;
	balanceSelector: string;
	heading: string;
	metadataTarget: 'balance' | 'root';
	accountOnlyButtonSelector?: string;
	aiStatusSelector?: string;
	shouldAvoidProviderRequests: boolean;
	guestAiEnabled: boolean;
	// Guest practice-chip reset journey: the anonymous bankroll key to seed,
	// the below-default seed balance, and the game's own reset control.
	bankrollKey: string;
	seedBalance: number;
	resetSelector: string;
};

test.describe('public single-player games', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	const publicGames: PublicGame[] = [
		{
			path: '/games/poker',
			rootSelector: '#poker-root',
			balanceSelector: '#player-balance',
			heading: "Texas Hold'em Poker",
			metadataTarget: 'balance',
			accountOnlyButtonSelector: '#btn-ai-move',
			aiStatusSelector: '#ai-rival-status',
			shouldAvoidProviderRequests: true,
			guestAiEnabled: false,
			bankrollKey: 'poker-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-rebuy',
		},
		{
			path: '/games/blackjack',
			rootSelector: '#blackjack-root',
			balanceSelector: '#player-balance',
			heading: 'Blackjack',
			metadataTarget: 'root',
			accountOnlyButtonSelector: '#btn-ai-rival',
			aiStatusSelector: '#ai-rival-status',
			shouldAvoidProviderRequests: true,
			guestAiEnabled: true,
			bankrollKey: 'blackjack-bankroll:anonymous',
			seedBalance: 0,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/slots',
			rootSelector: '#slots-root',
			balanceSelector: '#chip-balance',
			heading: 'Slots',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'slots-bankroll:anonymous',
			seedBalance: 5,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/keno',
			rootSelector: '#keno-root',
			balanceSelector: '#chip-balance',
			heading: 'Keno',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'keno-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/baccarat',
			rootSelector: '#baccarat-root',
			balanceSelector: '#chip-balance',
			heading: 'Baccarat',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'baccarat-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/craps',
			rootSelector: '#craps-root',
			balanceSelector: '#chip-balance',
			heading: 'Craps',
			metadataTarget: 'root',
			accountOnlyButtonSelector: '#llm-advice-btn',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'craps-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/roulette',
			rootSelector: '#roulette-root',
			balanceSelector: '#chip-balance',
			heading: 'Roulette',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'roulette-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/video-poker',
			rootSelector: '#video-poker-root',
			balanceSelector: '#chip-balance',
			heading: 'Video Poker',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'video-poker-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/sic-bo',
			rootSelector: '#sic-bo-root',
			balanceSelector: '#chip-balance',
			heading: 'Sic Bo',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'sic-bo-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/three-card-showdown',
			rootSelector: '#three-card-showdown-root',
			balanceSelector: '#chip-balance',
			heading: 'Three-Card Showdown',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'three-card-showdown-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/pai-gow-poker',
			rootSelector: '#pai-gow-root',
			balanceSelector: '#chip-balance',
			heading: 'Pai Gow Poker',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'pai-gow-poker-bankroll:anonymous',
			seedBalance: 25,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/big-two',
			rootSelector: '#big-two-root',
			balanceSelector: '#chip-balance',
			heading: 'Big Two',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'big-two-bankroll:anonymous',
			seedBalance: 38,
			resetSelector: '#btn-guest-reset',
		},
		{
			path: '/games/fight-the-landlord',
			rootSelector: '#fight-the-landlord-root',
			balanceSelector: '#chip-balance',
			heading: 'Fight the Landlord',
			metadataTarget: 'root',
			shouldAvoidProviderRequests: false,
			guestAiEnabled: false,
			bankrollKey: 'fight-the-landlord-bankroll:anonymous',
			seedBalance: 63,
			resetSelector: '#btn-guest-reset',
		},
	];

	for (const game of publicGames) {
		test(`${game.path} renders in guest mode without sign-in`, async ({ page }) => {
			const providerRequests: string[] = [];
			page.on('request', (request) => {
				if (
					request.url().includes('api.openai.com') ||
					request.url().includes('generativelanguage.googleapis.com')
				) {
					providerRequests.push(request.url());
				}
			});

			await page.goto(game.path, { waitUntil: 'domcontentloaded' });

			await expect(page).toHaveURL(new RegExp(`${game.path}$`));
			await expect(page.getByRole('heading', { name: game.heading })).toBeVisible();
			await expect(page.locator(game.rootSelector)).toHaveAttribute('data-guest-mode', 'true');
			await expect(page.locator(game.balanceSelector)).toContainText('1,000 chips');
			await expect(page.getByText('Guest Balance')).toBeVisible();

			if (game.metadataTarget === 'balance') {
				const balance = page.locator(game.balanceSelector);
				await expect(balance).toHaveAttribute('data-balance', '1000');
				await expect(balance).toHaveAttribute('data-balance-available', 'true');
				await expect(balance).toHaveAttribute('data-guest-mode', 'true');
				await expect(balance).toHaveAttribute('data-user-id', 'anonymous');
			} else {
				const root = page.locator(game.rootSelector);
				await expect(root).toHaveAttribute('data-user-id', 'anonymous');
				await expect(root).toHaveAttribute('data-initial-balance', '1000');
			}

			if (game.accountOnlyButtonSelector) {
				if (game.guestAiEnabled) {
					await expect(page.locator(game.accountOnlyButtonSelector)).toBeEnabled();
				} else {
					await expect(page.locator(game.accountOnlyButtonSelector)).toBeDisabled();
				}
			}

			if (game.shouldAvoidProviderRequests) {
				await page.waitForLoadState('networkidle');
				if (game.accountOnlyButtonSelector && game.guestAiEnabled) {
					await expect(page.locator(game.accountOnlyButtonSelector)).toBeEnabled();
				} else if (game.accountOnlyButtonSelector) {
					await expect(page.locator(game.accountOnlyButtonSelector)).toBeDisabled();
				}
				if (!game.guestAiEnabled && game.aiStatusSelector) {
					await expect(page.locator(game.aiStatusSelector)).toContainText('Sign in');
				}
				expect(providerRequests).toEqual([]);
			}
		});

		test(`${game.path} guest reset restores practice chips locally and survives a reload`, async ({
			page,
			baseURL,
		}) => {
			const walletRequests = trackGuestAccountRequests(page);

			const unrelatedKey =
				game.bankrollKey === 'slots-bankroll:anonymous'
					? 'roulette-bankroll:anonymous'
					: 'slots-bankroll:anonymous';

			// Seed before the first load rather than after it: Poker persists its
			// in-memory stack on `beforeunload`, so seeding a page that already
			// holds the default 1,000 and then reloading would let the old page
			// overwrite the seed. A sessionStorage guard makes the init script
			// run exactly once, so the reload after the reset re-seeds nothing and
			// proves what the reset itself persisted.
			await page.addInitScript(
				({ key, unrelated, seed, origin }) => {
					// Main document on the app origin only: never seed iframes or
					// unrelated origins that share storage partitions.
					if (window.top !== window || location.origin !== origin) return;
					let alreadySeeded = false;
					try {
						alreadySeeded = sessionStorage.getItem('e2e-bankroll-seeded') === '1';
					} catch {
						// Storage can be unavailable; treat the tab as not yet seeded.
					}
					if (alreadySeeded) return;
					try {
						localStorage.setItem(key, seed);
						localStorage.setItem(unrelated, '4321');
					} catch {
						// Storage denied or full: never throw from an init script.
						return;
					}
					try {
						// The marker is written only after both seeds succeeded so a
						// failed seed retries on the next load.
						sessionStorage.setItem('e2e-bankroll-seeded', '1');
					} catch {
						// Without the marker the next load re-seeds; harmless fallback.
					}
				},
				{
					key: game.bankrollKey,
					unrelated: unrelatedKey,
					seed: String(game.seedBalance),
					origin: new URL(baseURL ?? DEFAULT_BASE_URL).origin,
				},
			);
			await page.goto(game.path, { waitUntil: 'domcontentloaded' });
			await expect(page.locator(game.rootSelector)).toHaveAttribute('data-guest-mode', 'true');

			const balance = page.locator(game.balanceSelector);
			await expect(balance).toContainText(`${game.seedBalance.toLocaleString('en-US')} chip`);

			// Reset through the game's own control.
			await page.locator(game.resetSelector).click();
			await expect(balance).toContainText('1,000 chip');
			await expect(page.locator(game.resetSelector)).toBeHidden();

			// The reset itself wrote 1,000: the reload below would also display
			// 1,000 if the key were merely deleted (the default), so assert the
			// persisted value directly before reloading.
			expect(await page.evaluate((key) => localStorage.getItem(key), game.bankrollKey)).toBe(
				'1000',
			);

			// Local-only: no account mutation request fired, and the unrelated
			// game's bankroll key is untouched.
			await page.waitForLoadState('networkidle');
			expect(walletRequests).toEqual([]);
			expect(await page.evaluate((key) => localStorage.getItem(key), unrelatedKey)).toBe('4321');

			// The restored bankroll survives a reload that reseeds nothing.
			await page.reload({ waitUntil: 'domcontentloaded' });
			await expect(page.locator(game.balanceSelector)).toContainText('1,000 chip');

			// The local-only guarantees still hold after the reload.
			expect(walletRequests).toEqual([]);
			expect(await page.evaluate((key) => localStorage.getItem(key), unrelatedKey)).toBe('4321');
		});
	}

	test('guest poker plays a hand after a practice-chip reset', async ({ page }) => {
		const walletRequests = trackGuestAccountRequests(page);
		await page.addInitScript(() => {
			localStorage.setItem('poker-bankroll:anonymous', '25');
		});

		await page.goto('/games/poker', { waitUntil: 'domcontentloaded' });
		await page.locator('#btn-rebuy').click();
		await expect(page.locator('#player-balance')).toContainText('1,000 chip');

		// The restored stack deals immediately: the hand starts and fold is live
		// (the idle fold button renders disabled, so visibility alone proves
		// nothing).
		await page.locator('#btn-deal').click();
		await expect(page.locator('#btn-fold')).toBeEnabled();
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('guest poker keeps the live hand when the active mode is clicked', async ({ page }) => {
		await page.goto('/games/poker', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#poker-root')).toHaveAttribute('data-guest-mode', 'true');
		await page.locator('#btn-deal').click();
		await expect(page.locator('#btn-fold')).toBeEnabled();

		const navigations: string[] = [];
		page.on('framenavigated', (frame) => {
			if (frame === page.mainFrame()) navigations.push(frame.url());
		});
		await page.locator('.poker-format[aria-current="page"]').click();

		// A reload would navigate and rebuild the table in its idle state, where
		// fold is disabled.
		await page.waitForTimeout(1000);
		expect(navigations).toEqual([]);
		await expect(page.locator('#btn-fold')).toBeEnabled();
	});

	test('guest blackjack plays a hand after a practice-chip reset', async ({ page }) => {
		const walletRequests = trackGuestAccountRequests(page);
		await page.addInitScript(() => {
			localStorage.setItem('blackjack-bankroll:anonymous', '0');
		});

		await page.goto('/games/blackjack', { waitUntil: 'domcontentloaded' });
		await page.locator('#btn-guest-reset').click();
		await expect(page.locator('#player-balance')).toContainText('1,000 chip');

		await page.locator('#bet-amount').fill('10');
		await page.getByRole('button', { name: 'Deal' }).click();
		await expect(page.locator('#game-controls')).toBeVisible();
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('guest craps rolls a round after a practice-chip reset', async ({ page }) => {
		const walletRequests = trackGuestAccountRequests(page);
		await page.addInitScript(() => {
			localStorage.setItem('craps-bankroll:anonymous', '25');
		});

		await page.goto('/games/craps', { waitUntil: 'domcontentloaded' });
		await page.locator('#btn-guest-reset').click();
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');

		// Place a pass-line bet and roll one legal round.
		await page.locator('[data-bet-type="passLine"]').click();
		await page.locator('#roll-button').click();
		await expect(page.locator('#roll-total')).toHaveText(/\d+/);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('guest roulette spins a round after a practice-chip reset', async ({ page }) => {
		const walletRequests = trackGuestAccountRequests(page);
		await page.addInitScript(() => {
			localStorage.setItem('roulette-bankroll:anonymous', '25');
		});

		await page.goto('/games/roulette', { waitUntil: 'domcontentloaded' });
		await page.locator('#btn-guest-reset').click();
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');

		// Bet red and spin; the reveal appears after the wheel animation.
		await page.locator('[data-bet-type="red"]').click();
		await page.locator('#spin-button').click();
		await expect(page.locator('#wheel-result')).toContainText(/\d+/, { timeout: 15000 });
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('guest video poker completes a hand after a practice-chip reset', async ({ page }) => {
		const walletRequests = trackGuestAccountRequests(page);
		await page.addInitScript(() => {
			localStorage.setItem('video-poker-bankroll:anonymous', '25');
		});

		await page.goto('/games/video-poker', { waitUntil: 'domcontentloaded' });
		await page.locator('#btn-guest-reset').click();
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');

		// One legal controller-game round: deal, draw, round complete.
		const action = page.locator('#video-poker-action');
		await action.click();
		await expect(action).toHaveText(/Draw/i);
		await action.click();
		await expect(action).toHaveText(/New Round/i);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);
	});

	test('guest craps with a zero balance and a live contract bet resolves without the overlay, then resets', async ({
		page,
	}) => {
		const walletRequests = trackGuestAccountRequests(page);

		// Seed once, after the first load: an addInitScript would re-run on the
		// reload below and restore the stale live-contract session plus the
		// broke balance, so the final reload could not prove what the reset
		// persisted.
		await page.goto('/games/craps', { waitUntil: 'domcontentloaded' });
		await page.evaluate(() => {
			// Point 6 with a live pass-line contract and a broke balance: the
			// table is not a dead end, so the insufficient overlay must stay
			// hidden until the contract resolves.
			localStorage.setItem(
				'craps-session:anonymous',
				JSON.stringify({
					gameState: {
						phase: 'point',
						point: 6,
						lastRoll: null,
						rollHistory: [],
						activeBets: [{ id: 'live-pass', type: 'passLine', amount: 5, point: 6 }],
						chipBalance: 0,
						rollCount: 1,
						settings: {
							minBet: 5,
							maxBet: 500,
							maxOddsMultiplier: 2,
							animationSpeed: 'normal',
							llmEnabled: false,
							soundEnabled: true,
						},
					},
					selectedChipAmount: 5,
				}),
			);
			localStorage.setItem('craps-bankroll:anonymous', '0');
		});
		await page.reload({ waitUntil: 'domcontentloaded' });

		await expect(page.locator('#chip-balance')).toHaveText('0 chips');
		await expect(page.locator('#insufficient-overlay')).toBeHidden();
		// Both reset entries (idle + overlay) render for guests; assert each
		// individually so the multi-match locator never hits strict mode.
		const resetButtons = page.locator('[data-testid="btn-guest-reset"]');
		await expect(resetButtons).toHaveCount(2);
		for (let i = 0; i < (await resetButtons.count()); i++) {
			await expect(resetButtons.nth(i)).toBeHidden();
		}

		// Deterministic dice: a cycling Math.random stub makes every roll (the
		// animation probe and the game roll alike) land on 3+4=7, so the
		// point-6 pass line always sevens out — the contract resolves, the
		// balance stays 0 and the overlay recovery path is reached without
		// relying on a lucky roll.
		await page.evaluate(() => {
			const queue = [0.4, 0.6];
			let call = 0;
			Math.random = () => queue[call++ % queue.length]!;
		});
		await page.locator('#roll-button').click();
		await expect(page.locator('#roll-total')).toHaveText('7');

		// Seven-out: the live contract resolved, the broke balance opens the
		// insufficient overlay and its reset entry restores the bankroll.
		await expect(page.locator('#insufficient-overlay')).toBeVisible();
		await page.locator('#btn-guest-reset-overlay').click();
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');
		await expect(page.locator('#insufficient-overlay')).toBeHidden();
		// The reset wrote 1,000: the reload below would also display 1,000 if
		// the key were merely deleted (the default), so assert the persisted
		// value directly before reloading.
		expect(await page.evaluate(() => localStorage.getItem('craps-bankroll:anonymous'))).toBe(
			'1000',
		);
		await page.waitForLoadState('networkidle');
		expect(walletRequests).toEqual([]);

		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');

		// The local-only guarantee still holds after the reload.
		expect(walletRequests).toEqual([]);
	});

	test('multiplayer poker lobby remains protected', async ({ page }) => {
		await page.goto('/games/poker-mp', { waitUntil: 'domcontentloaded' });

		await expect(page).toHaveURL(/\/signin$/);
	});

	test('public poker ignores persisted guest LLM opponent settings', async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('poker_game_settings', JSON.stringify({ useLLMAI: true }));
		});

		await page.goto('/games/poker', { waitUntil: 'domcontentloaded' });
		await page.waitForLoadState('networkidle');

		await expect(page).toHaveURL(/\/games\/poker$/);
		await expect(page.locator('#poker-root')).toHaveAttribute('data-guest-mode', 'true');
		await expect(page.locator('#btn-ai-move')).toBeDisabled();
		await expect(page.locator('#ai-rival-status')).toContainText('Sign in');
		await expect(page.locator('#setting-use-llm-ai')).not.toBeChecked();
		await expect(page.locator('#setting-use-llm-ai')).toBeDisabled();
		await expect(page.locator('#llm-overlay')).toBeHidden();
	});

	test('public blackjack guests receive local advice without provider requests', async ({
		page,
	}) => {
		const providerRequests: string[] = [];
		page.on('request', (request) => {
			if (
				request.url().includes('api.openai.com') ||
				request.url().includes('generativelanguage.googleapis.com')
			) {
				providerRequests.push(request.url());
			}
		});

		await page.goto('/games/blackjack', { waitUntil: 'domcontentloaded' });

		await expect(page).toHaveURL(/\/games\/blackjack$/);
		await expect(page.locator('#blackjack-root')).toHaveAttribute('data-guest-mode', 'true');
		await expect(page.locator('#btn-ai-rival')).toBeEnabled();

		await dealBlackjackHand(page, 50);
		await page.getByRole('button', { name: 'Ask AI Rival' }).click();
		await expect(page.locator('#ai-advice-action')).toContainText('Recommended:');
		await expect(page.locator('#ai-advice-reasoning')).not.toBeEmpty();
		await page.waitForLoadState('networkidle');

		expect(providerRequests).toEqual([]);
	});

	test('multiplayer poker room remains protected', async ({ page }) => {
		await page.goto('/games/poker-mp/MP-ABC123', { waitUntil: 'domcontentloaded' });

		await expect(page).toHaveURL(/\/signin$/);
	});

	test('guest blackjack can complete a round without wallet settlement', async ({ page }) => {
		const settlementRequests: string[] = [];
		const runRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) {
				settlementRequests.push(request.url());
			}
			if (request.url().includes('/api/blackjack-runs')) {
				runRequests.push(request.url());
			}
		});

		await page.addInitScript(() => {
			Math.random = () => 0;
		});

		await page.goto('/games/blackjack', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#blackjack-root')).toHaveAttribute('data-guest-mode', 'true');
		await expect(page.getByText('Casual', { exact: true })).toBeVisible();
		await page.locator('summary[aria-label="More game modes"]').click();
		await expect(page.getByTestId('ranked-blackjack-signin')).toBeVisible();
		await expect(page.getByTestId('ranked-blackjack-signin')).toHaveAttribute('href', '/signin');
		await page.locator('summary[aria-label="More game modes"]').click();

		await page.locator('#bet-amount').fill('50');
		await page.getByRole('button', { name: 'Deal' }).click();
		await expect(page.locator('#game-controls')).toBeVisible();

		for (let i = 0; i < 6; i++) {
			if (await page.locator('#btn-new-round').isVisible()) break;
			if (await page.locator('#btn-stand').isEnabled()) {
				await page.locator('#btn-stand').click();
			} else if (await page.locator('#btn-hit').isEnabled()) {
				await page.locator('#btn-hit').click();
			} else {
				break;
			}
		}

		await expect(page.locator('#btn-new-round')).toBeVisible({ timeout: 10000 });
		await expect(page.locator('#game-status')).toContainText('BLACKJACK');
		// Assert a valid chip-amount string rather than an exact balance — the
		// exact chip value is incidental to the deterministic shuffle and
		// would break on any shuffle refactor. The meaningful invariants are
		// the BLACKJACK outcome above and the no-wallet-settlement assertion below.
		await expect(page.locator('#player-balance')).toHaveText(/\d[\d,]* chips/);
		// Deterministically wait for network to settle before asserting no wallet
		// settlement requests fire, instead of a fixed sleep.
		await page.waitForLoadState('networkidle');
		expect(settlementRequests).toEqual([]);
		expect(runRequests).toEqual([]);
	});

	test('guest craps restores persisted local bankroll without wallet settlement', async ({
		page,
	}) => {
		const settlementRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) {
				settlementRequests.push(request.url());
			}
		});

		await page.addInitScript(() => {
			localStorage.setItem(
				'craps-session:anonymous',
				JSON.stringify({
					gameState: {
						phase: 'come-out',
						point: null,
						lastRoll: null,
						rollHistory: [],
						activeBets: [],
						chipBalance: 1025,
						rollCount: 0,
						settings: {
							minBet: 5,
							maxBet: 500,
							maxOddsMultiplier: 2,
							animationSpeed: 'normal',
							llmEnabled: false,
							soundEnabled: true,
						},
					},
					selectedChipAmount: 50,
				}),
			);
			// Also seed the shared bankroll key so both mechanisms agree.
			localStorage.setItem('craps-bankroll:anonymous', '1025');
		});

		await page.goto('/games/craps', { waitUntil: 'domcontentloaded' });

		await expect(page.locator('#craps-root')).toHaveAttribute('data-guest-mode', 'true');
		await expect(page.locator('#chip-balance')).toHaveText('1,025 chips');
		// Deterministically wait for network to settle before asserting no chip
		// sync requests fire, instead of a fixed sleep.
		await page.waitForLoadState('networkidle');
		expect(settlementRequests).toEqual([]);
	});

	test('guest craps restores bankroll from shared helper when no session exists', async ({
		page,
	}) => {
		const settlementRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) {
				settlementRequests.push(request.url());
			}
		});

		await page.addInitScript(() => {
			// Only seed the shared bankroll key — no craps-session snapshot.
			localStorage.setItem('craps-bankroll:anonymous', '850');
		});

		await page.goto('/games/craps', { waitUntil: 'domcontentloaded' });

		await expect(page.locator('#craps-root')).toHaveAttribute('data-guest-mode', 'true');
		await expect(page.locator('#chip-balance')).toHaveText('850 chips');
		await page.waitForLoadState('networkidle');
		expect(settlementRequests).toEqual([]);
	});

	test('guest baccarat can complete a round without wallet settlement', async ({ page }) => {
		const settlementRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/wallet/settle')) {
				settlementRequests.push(request.url());
			}
		});

		await page.goto('/games/baccarat', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#baccarat-root')).toHaveAttribute('data-guest-mode', 'true');

		// Place a player bet (default chip is $50) and deal.
		await page.locator('[data-bet-type="player"]').click();
		await expect(page.locator('#deal-button')).toBeEnabled();
		await page.locator('#deal-button').click();

		// Baccarat round animates card-by-card; wait for the result overlay's
		// "NEW ROUND" button to appear as the round-completion signal.
		await expect(page.locator('#new-round-button')).toBeVisible({ timeout: 15000 });

		await page.waitForLoadState('networkidle');
		expect(settlementRequests).toEqual([]);
	});

	test('guest baccarat resets practice chips from the round result panel', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('baccarat-bankroll:anonymous', '25'));

		await page.goto('/games/baccarat', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#baccarat-root')).toHaveAttribute('data-guest-mode', 'true');

		// A 10-chip bet on a 25-chip bankroll keeps every outcome below the
		// 1,000-chip default, so the finished round always offers the reset.
		await page.locator('.chip-select[data-amount="10"]').click();
		await page.locator('[data-bet-type="player"]').click();
		await page.locator('#deal-button').click();
		await expect(page.locator('#new-round-button')).toBeVisible({ timeout: 15000 });

		const resultReset = page.locator('#btn-guest-reset-result');
		await expect(resultReset).toBeVisible();
		await resultReset.click();

		// The result-panel entry restores and persists the bankroll and returns
		// the table to a clean betting state.
		await expect(page.locator('#chip-balance')).toContainText('1,000 chip');
		await expect(resultReset).toBeHidden();
		await expect(page.locator('#round-result')).toBeHidden();
		await expect(page.locator('#betting-area')).not.toHaveClass(/betting-disabled/);
		expect(await page.evaluate(() => localStorage.getItem('baccarat-bankroll:anonymous'))).toBe(
			'1000',
		);
	});
});
