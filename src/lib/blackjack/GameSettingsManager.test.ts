import { describe, expect, test, beforeEach, afterEach, mock } from 'bun:test';
import { GameSettingsManager } from './GameSettingsManager';
import { DEFAULT_SETTINGS, DEFAULT_MAX_BET, ABSOLUTE_MAX_BET } from './constants';
import type { BlackjackSettings } from './types';

const USER_ID = 'test-user';
const STORAGE_KEY = `arcturus:blackjack:settings:${USER_ID}`;

describe('Blackjack GameSettingsManager', () => {
	let manager: GameSettingsManager;
	let mockLocalStorage: {
		store: Record<string, string>;
		getItem: ReturnType<typeof mock>;
		setItem: ReturnType<typeof mock>;
		clear: () => void;
	};
	let originalLocalStorage: Storage;

	const withMockedConsoleError = (testFn: (consoleErrorSpy: ReturnType<typeof mock>) => void) => {
		const consoleErrorSpy = mock(() => {});
		const originalConsoleError = console.error;
		console.error = consoleErrorSpy;

		try {
			testFn(consoleErrorSpy);
		} finally {
			console.error = originalConsoleError;
		}
	};

	beforeEach(() => {
		originalLocalStorage = global.localStorage;

		mockLocalStorage = {
			store: {},
			getItem: mock((key: string) => mockLocalStorage.store[key] || null),
			setItem: mock((key: string, value: string) => {
				mockLocalStorage.store[key] = value;
			}),
			clear: () => {
				mockLocalStorage.store = {};
			},
		};

		global.localStorage = mockLocalStorage as unknown as Storage;
	});

	afterEach(() => {
		mockLocalStorage.clear();
		global.localStorage = originalLocalStorage;
	});

	describe('constructor & initialization', () => {
		test('initializes with default settings when localStorage is empty', () => {
			manager = new GameSettingsManager(USER_ID);
			const settings = manager.getSettings();
			expect(settings).toEqual(DEFAULT_SETTINGS);
		});

		test('loads settings from localStorage when available', () => {
			const custom: BlackjackSettings = {
				...DEFAULT_SETTINGS,
				minBet: 20,
				maxBet: 2000,
				dealerSpeed: 'fast',
			};

			mockLocalStorage.store[STORAGE_KEY] = JSON.stringify(custom);
			manager = new GameSettingsManager(USER_ID);

			const settings = manager.getSettings();
			expect(settings.minBet).toBe(20);
			expect(settings.maxBet).toBe(2000);
			expect(settings.dealerSpeed).toBe('fast');
		});

		test('ignores removed provider-toggle data from localStorage', () => {
			const removedToggle = 'use' + 'LLM';
			mockLocalStorage.store[STORAGE_KEY] = JSON.stringify({
				...DEFAULT_SETTINGS,
				[removedToggle]: true,
			});

			manager = new GameSettingsManager(USER_ID);

			expect(manager.getSettings()).toEqual(DEFAULT_SETTINGS);
			expect(manager.getSettings()).not.toHaveProperty(removedToggle);
		});

		test('merges partial settings with defaults', () => {
			const partial = {
				minBet: 25,
				dealerSpeed: 'slow' as const,
			};

			mockLocalStorage.store[STORAGE_KEY] = JSON.stringify(partial);
			manager = new GameSettingsManager(USER_ID);

			const settings = manager.getSettings();
			expect(settings.minBet).toBe(25);
			expect(settings.dealerSpeed).toBe('slow');
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});

		test('handles corrupted localStorage data', () => {
			withMockedConsoleError((consoleErrorSpy) => {
				mockLocalStorage.store[STORAGE_KEY] = 'not-json';
				manager = new GameSettingsManager(USER_ID);

				const settings = manager.getSettings();
				expect(settings).toEqual(DEFAULT_SETTINGS);
				expect(consoleErrorSpy).toHaveBeenCalled();
			});
		});

		test('handles localStorage.getItem throwing error', () => {
			withMockedConsoleError((consoleErrorSpy) => {
				mockLocalStorage.getItem = mock(() => {
					throw new Error('localStorage unavailable');
				});

				manager = new GameSettingsManager(USER_ID);
				const settings = manager.getSettings();

				expect(settings).toEqual(DEFAULT_SETTINGS);
				expect(consoleErrorSpy).toHaveBeenCalled();
			});
		});
	});

	describe('getSettings', () => {
		beforeEach(() => {
			manager = new GameSettingsManager(USER_ID);
		});

		test('returns a copy of settings', () => {
			const a = manager.getSettings();
			const b = manager.getSettings();

			expect(a).toEqual(b);
			expect(a).not.toBe(b);
		});

		test('modifying returned object does not affect internal state', () => {
			const settings = manager.getSettings();
			settings.minBet = 9999;

			const next = manager.getSettings();
			expect(next.minBet).toBe(DEFAULT_SETTINGS.minBet);
		});
	});

	describe('updateSettings', () => {
		beforeEach(() => {
			manager = new GameSettingsManager(USER_ID);
		});

		test('updates single setting and saves to localStorage', () => {
			manager.updateSettings({ maxBet: 2000 });

			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(2000);
			expect(mockLocalStorage.setItem).toHaveBeenCalled();
			const saved = JSON.parse(mockLocalStorage.store[STORAGE_KEY]);
			expect(saved.maxBet).toBe(2000);
		});

		test('updates multiple settings', () => {
			manager.updateSettings({
				minBet: 20,
				maxBet: 500,
				dealerSpeed: 'fast',
			});

			const settings = manager.getSettings();
			expect(settings.minBet).toBe(20);
			expect(settings.maxBet).toBe(500);
			expect(settings.dealerSpeed).toBe('fast');
		});

		test('a lone maxBet lowering below a stored 1000/1000 pair never persists the stale minimum', () => {
			// Stored 1,000/1,000 is legal. A partial update { maxBet: 500 } must be
			// validated against the final merged pair — the regression validated
			// the update alone (minimum fell back to the default) and then
			// re-merged the stale stored minimum, persisting 1000/500.
			manager.updateSettings({ minBet: 1000, maxBet: 1000 });
			manager.updateSettings({ maxBet: 500 });

			const settings = manager.getSettings();
			expect(settings.minBet).toBeLessThanOrEqual(settings.maxBet);
			// The invalid merged pair resets both limits to the defaults.
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
			const saved = JSON.parse(mockLocalStorage.store[STORAGE_KEY]);
			expect(saved).toEqual({ minBet: 10, maxBet: 1000, dealerSpeed: 'normal' });
		});

		test('an explicit undefined value is a no-op for that field', () => {
			manager.updateSettings({ minBet: 50 });
			// A type-valid patch with an explicit `undefined` must not erase the
			// stored field from memory or the persisted JSON.
			manager.updateSettings({ minBet: undefined });

			expect(manager.getSettings().minBet).toBe(50);
			const saved = JSON.parse(mockLocalStorage.store[STORAGE_KEY]);
			expect(saved.minBet).toBe(50);
		});

		test('ignores removed provider-toggle data in updates', () => {
			manager.updateSettings({ ['use' + 'LLM']: true } as Partial<BlackjackSettings>);

			expect(manager.getSettings()).toEqual(DEFAULT_SETTINGS);
			expect(manager.getSettings()).not.toHaveProperty('use' + 'LLM');
		});

		test('handles localStorage.setItem throwing error but keeps in-memory state', () => {
			withMockedConsoleError((consoleErrorSpy) => {
				mockLocalStorage.setItem = mock(() => {
					throw new Error('localStorage full');
				});

				manager.updateSettings({ maxBet: 1800 });

				const settings = manager.getSettings();
				expect(settings.maxBet).toBe(1800);
				expect(consoleErrorSpy).toHaveBeenCalled();
			});
		});
	});

	describe('resetToDefaults', () => {
		beforeEach(() => {
			manager = new GameSettingsManager(USER_ID);
		});

		test('resets all settings to defaults and saves', () => {
			manager.updateSettings({ maxBet: 1234, dealerSpeed: 'fast' });
			manager.resetToDefaults();

			const settings = manager.getSettings();
			expect(settings).toEqual(DEFAULT_SETTINGS);
			const saved = JSON.parse(mockLocalStorage.store[STORAGE_KEY]);
			expect(saved).toEqual(DEFAULT_SETTINGS);
		});

		test('handles localStorage.setItem throwing error during reset', () => {
			withMockedConsoleError((consoleErrorSpy) => {
				mockLocalStorage.setItem = mock(() => {
					throw new Error('localStorage unavailable');
				});

				manager.resetToDefaults();

				const settings = manager.getSettings();
				expect(settings).toEqual(DEFAULT_SETTINGS);
				expect(consoleErrorSpy).toHaveBeenCalled();
			});
		});
	});

	describe('getDealerDelay', () => {
		beforeEach(() => {
			manager = new GameSettingsManager(USER_ID);
		});

		test('returns correct delay for slow speed', () => {
			manager.updateSettings({ dealerSpeed: 'slow' });
			const delay = manager.getDealerDelay();
			expect(delay).toBe(1500);
		});

		test('returns correct delay for normal speed', () => {
			manager.updateSettings({ dealerSpeed: 'normal' });
			const delay = manager.getDealerDelay();
			expect(delay).toBe(1000);
		});

		test('returns correct delay for fast speed', () => {
			manager.updateSettings({ dealerSpeed: 'fast' });
			const delay = manager.getDealerDelay();
			expect(delay).toBe(500);
		});

		test('uses normal speed as default', () => {
			const delay = manager.getDealerDelay();
			expect(delay).toBe(1000);
		});
	});

	describe('persistence across instances', () => {
		test('settings persist across multiple instances for same user', () => {
			const m1 = new GameSettingsManager(USER_ID);
			m1.updateSettings({ maxBet: 2222, dealerSpeed: 'fast' });

			const m2 = new GameSettingsManager(USER_ID);
			const settings = m2.getSettings();
			expect(settings.maxBet).toBe(2222);
			expect(settings.dealerSpeed).toBe('fast');
		});

		test('settings are isolated per user id', () => {
			const m1 = new GameSettingsManager('user-a');
			m1.updateSettings({ maxBet: 1111 });

			const m2 = new GameSettingsManager('user-b');
			const settingsB = m2.getSettings();
			expect(settingsB.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});
	});

	describe('settings validation', () => {
		beforeEach(() => {
			manager = new GameSettingsManager(USER_ID);
		});

		test('rejects negative minBet and uses default', () => {
			manager.updateSettings({ minBet: -10 });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
		});

		test('rejects zero minBet and uses default', () => {
			manager.updateSettings({ minBet: 0 });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
		});

		test('rejects negative maxBet and uses default', () => {
			manager.updateSettings({ maxBet: -100 });
			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});

		test('rejects zero maxBet and uses default', () => {
			manager.updateSettings({ maxBet: 0 });
			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});

		test('caps maxBet at ABSOLUTE_MAX_BET (10000)', () => {
			manager.updateSettings({ maxBet: 50000 });
			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(10000); // ABSOLUTE_MAX_BET from constants
		});

		test('allows maxBet up to ABSOLUTE_MAX_BET', () => {
			manager.updateSettings({ maxBet: 10000 });
			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(10000);
		});

		test('caps minBet at the default max bet so a practice reset stays playable', () => {
			manager.updateSettings({ minBet: DEFAULT_MAX_BET + 500, maxBet: ABSOLUTE_MAX_BET });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_MAX_BET);
			// min/max consistency is preserved by the cap, not by resetting both.
			expect(settings.maxBet).toBe(ABSOLUTE_MAX_BET);
		});

		test('allows minBet at the default max bet boundary', () => {
			manager.updateSettings({ minBet: DEFAULT_MAX_BET, maxBet: DEFAULT_MAX_BET });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_MAX_BET);
			expect(settings.maxBet).toBe(DEFAULT_MAX_BET);
		});

		test('rejects minBet greater than maxBet and uses defaults for both', () => {
			manager.updateSettings({ minBet: 500, maxBet: 100 });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});

		test('accepts valid minBet less than or equal to maxBet', () => {
			manager.updateSettings({ minBet: 50, maxBet: 500 });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(50);
			expect(settings.maxBet).toBe(500);
		});

		test('rejects invalid dealerSpeed and uses default', () => {
			manager.updateSettings({ dealerSpeed: 'invalid' as 'slow' | 'normal' | 'fast' });
			const settings = manager.getSettings();
			expect(settings.dealerSpeed).toBe(DEFAULT_SETTINGS.dealerSpeed);
		});

		test('accepts valid dealerSpeed values', () => {
			manager.updateSettings({ dealerSpeed: 'slow' });
			expect(manager.getSettings().dealerSpeed).toBe('slow');

			manager.updateSettings({ dealerSpeed: 'normal' });
			expect(manager.getSettings().dealerSpeed).toBe('normal');

			manager.updateSettings({ dealerSpeed: 'fast' });
			expect(manager.getSettings().dealerSpeed).toBe('fast');
		});

		test('validates settings loaded from localStorage', () => {
			const invalidSettings = {
				minBet: -10,
				maxBet: 0,
				dealerSpeed: 'ultra-fast',
				['use' + 'LLM']: 'yes',
			};

			mockLocalStorage.store[STORAGE_KEY] = JSON.stringify(invalidSettings);
			const newManager = new GameSettingsManager(USER_ID);

			const settings = newManager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
			expect(settings.dealerSpeed).toBe(DEFAULT_SETTINGS.dealerSpeed);
			expect(settings).not.toHaveProperty('use' + 'LLM');
		});

		test('rejects non-number minBet and uses default', () => {
			manager.updateSettings({ minBet: '50' as unknown as number });
			const settings = manager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_SETTINGS.minBet);
		});

		test('rejects non-number maxBet and uses default', () => {
			manager.updateSettings({ maxBet: '1000' as unknown as number });
			const settings = manager.getSettings();
			expect(settings.maxBet).toBe(DEFAULT_SETTINGS.maxBet);
		});

		test('normalizes an oversized stored minBet when loading from localStorage', () => {
			mockLocalStorage.store[STORAGE_KEY] = JSON.stringify({
				minBet: 5000,
				maxBet: 6000,
			});
			const newManager = new GameSettingsManager(USER_ID);
			const settings = newManager.getSettings();
			expect(settings.minBet).toBe(DEFAULT_MAX_BET);
			expect(settings.maxBet).toBe(6000);
		});
	});
});
