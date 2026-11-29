/**
 * GameSettingsManager - Handles loading, saving, and applying Blackjack game settings
 */

import type { BlackjackSettings } from './types';
import { DEFAULT_SETTINGS, ABSOLUTE_MAX_BET, DEFAULT_MAX_BET } from './constants';

const SETTINGS_KEY_PREFIX = 'arcturus:blackjack:settings:';
const SETTING_KEYS: Array<keyof BlackjackSettings> = ['minBet', 'maxBet', 'dealerSpeed'];

/**
 * Validates settings values are within acceptable ranges
 * Returns a sanitized settings object with defaults for invalid values
 */
function validateSettings(settings: Partial<BlackjackSettings>): Partial<BlackjackSettings> {
	const validated: Partial<BlackjackSettings> = {};
	for (const key of SETTING_KEYS) {
		const value = settings[key];
		if (value !== undefined) {
			(validated as Record<string, unknown>)[key] = value;
		}
	}

	// Validate numeric ranges
	if (validated.minBet !== undefined) {
		if (typeof validated.minBet !== 'number' || !Number.isFinite(validated.minBet)) {
			validated.minBet = DEFAULT_SETTINGS.minBet;
		} else {
			validated.minBet = Math.trunc(validated.minBet);
			// Re-validate after truncation to ensure it's still > 0
			if (validated.minBet <= 0) {
				validated.minBet = DEFAULT_SETTINGS.minBet;
			}
		}
	}
	if (validated.maxBet !== undefined) {
		if (typeof validated.maxBet !== 'number' || !Number.isFinite(validated.maxBet)) {
			validated.maxBet = DEFAULT_SETTINGS.maxBet;
		} else {
			validated.maxBet = Math.trunc(validated.maxBet);
			// Re-validate after truncation
			if (validated.maxBet <= 0) {
				validated.maxBet = DEFAULT_SETTINGS.maxBet;
			}
		}
	}
	// Enforce absolute max bet cap (aligns with server API payout limits)
	if (validated.maxBet !== undefined && validated.maxBet > ABSOLUTE_MAX_BET) {
		validated.maxBet = ABSOLUTE_MAX_BET;
	}
	// The guest practice reset restores a 1,000-chip bankroll, so a minimum
	// above the default max bet would make a reset balance unplayable.
	if (validated.minBet !== undefined && validated.minBet > DEFAULT_MAX_BET) {
		validated.minBet = DEFAULT_MAX_BET;
	}

	// Ensure minBet <= maxBet
	const minBet = validated.minBet ?? DEFAULT_SETTINGS.minBet;
	const maxBet = validated.maxBet ?? DEFAULT_SETTINGS.maxBet;
	if (minBet > maxBet) {
		validated.minBet = DEFAULT_SETTINGS.minBet;
		validated.maxBet = DEFAULT_SETTINGS.maxBet;
	}

	// Validate dealerSpeed enum
	if (
		validated.dealerSpeed !== undefined &&
		!['slow', 'normal', 'fast'].includes(validated.dealerSpeed)
	) {
		validated.dealerSpeed = DEFAULT_SETTINGS.dealerSpeed;
	}

	return validated;
}

export class GameSettingsManager {
	private settings: BlackjackSettings;
	private readonly storageKey: string;

	constructor(userId: string) {
		this.storageKey = `${SETTINGS_KEY_PREFIX}${userId}`;
		this.settings = this.loadSettings();
	}

	/**
	 * Load settings from localStorage or use defaults
	 * Validates all loaded values are within acceptable ranges
	 */
	private loadSettings(): BlackjackSettings {
		try {
			const stored = localStorage.getItem(this.storageKey);
			if (stored) {
				const parsed = JSON.parse(stored) as Partial<BlackjackSettings>;
				const validSettings: Partial<BlackjackSettings> = {};

				for (const k of SETTING_KEYS) {
					const value = parsed[k];
					if (value != null) {
						(validSettings as Record<string, unknown>)[k] = value;
					}
				}

				// Validate values are within acceptable ranges
				const validated = validateSettings(validSettings);

				return {
					...DEFAULT_SETTINGS,
					...validated,
				};
			}
		} catch (error) {
			console.error('Failed to load blackjack settings:', error);
		}

		return { ...DEFAULT_SETTINGS };
	}

	/**
	 * Save current settings to localStorage
	 */
	private saveSettings(): void {
		try {
			localStorage.setItem(this.storageKey, JSON.stringify(this.settings));
		} catch (error) {
			console.error('Failed to save blackjack settings:', error);
		}
	}

	/**
	 * Get current settings (defensive copy)
	 */
	public getSettings(): BlackjackSettings {
		return { ...this.settings };
	}

	/**
	 * Update settings and persist them
	 * Validates all updates before applying
	 */
	public updateSettings(newSettings: Partial<BlackjackSettings>): void {
		// A type-valid patch can carry explicit `undefined` values
		// (`{ minBet: undefined }`); strip them before the merge so such a key
		// stays a no-op instead of erasing the stored field through the spread.
		const updates = Object.fromEntries(
			Object.entries(newSettings).filter(([, value]) => value !== undefined),
		) as Partial<BlackjackSettings>;
		// Validate the final merged object (current settings overlaid with the
		// update) once, then store exactly that: the lone-limit update is checked
		// against the stored cross-field pair (min <= max), and re-merging the
		// raw stored settings here could resurrect a stale value the validation
		// already replaced.
		this.settings = validateSettings({ ...this.settings, ...updates }) as BlackjackSettings;
		this.saveSettings();
	}

	/**
	 * Reset settings to defaults
	 */
	public resetToDefaults(): void {
		this.settings = { ...DEFAULT_SETTINGS };
		this.saveSettings();
	}

	/**
	 * Get dealer animation delay (ms) based on speed setting
	 */
	public getDealerDelay(): number {
		switch (this.settings.dealerSpeed) {
			case 'slow':
				return 1500;
			case 'fast':
				return 500;
			case 'normal':
			default:
				return 1000;
		}
	}
}
