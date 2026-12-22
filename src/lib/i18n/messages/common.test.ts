import { describe, expect, test } from 'bun:test';
import {
	formatChips,
	getGuestResetConfirmation,
	getGuestResetExplanation,
	getGuestResetLabel,
	getSettlementAccountMismatchMessage,
} from './common';
import { SUPPORTED_LOCALES } from '../locale';

describe('formatChips', () => {
	test('English uses the real singular only for 1', () => {
		expect(formatChips(1, 'en')).toBe('1 chip');
		expect(formatChips(2, 'en')).toBe('2 chips');
		expect(formatChips(10000, 'en')).toBe('10,000 chips');
		expect(formatChips(0, 'en')).toBe('0 chips');
	});

	test('Traditional Chinese uses its invariant noun', () => {
		expect(formatChips(1, 'zh-Hant')).toBe('1 籌碼');
		expect(formatChips(10000, 'zh-Hant')).toBe('10,000 籌碼');
	});

	test('Simplified Chinese uses its invariant noun', () => {
		expect(formatChips(1, 'zh-Hans')).toBe('1 筹码');
		expect(formatChips(10000, 'zh-Hans')).toBe('10,000 筹码');
	});

	test('Japanese uses its invariant noun', () => {
		expect(formatChips(1, 'ja')).toBe('1 チップ');
		expect(formatChips(10000, 'ja')).toBe('10,000 チップ');
	});

	test('every supported locale produces a non-empty phrase', () => {
		for (const locale of SUPPORTED_LOCALES) {
			for (const value of [0, 1, 5, 1000, 12500]) {
				expect(formatChips(value, locale).length).toBeGreaterThan(0);
			}
		}
	});
});

describe('settlement account mismatch copy', () => {
	test('tells the player to reload in every supported locale', () => {
		expect(getSettlementAccountMismatchMessage('en')).toBe(
			'You signed in as a different account in another tab. Reload this page before playing again.',
		);
		for (const locale of SUPPORTED_LOCALES) {
			expect(getSettlementAccountMismatchMessage(locale).length).toBeGreaterThan(0);
		}
	});
});

describe('guest reset copy', () => {
	test('label is non-empty in every supported locale', () => {
		for (const locale of SUPPORTED_LOCALES) {
			expect(getGuestResetLabel(locale).length).toBeGreaterThan(0);
		}
	});

	test('explanation interpolates the localized restored amount and scopes to this game', () => {
		expect(getGuestResetExplanation('en')).toBe(
			"Restore this game's practice balance to 1,000 chips. Practice chips live in this browser, are per game, and never affect your account.",
		);
		expect(getGuestResetExplanation('zh-Hant')).toContain('1,000 籌碼');
		expect(getGuestResetExplanation('zh-Hant')).toContain('本遊戲');
		expect(getGuestResetExplanation('zh-Hans')).toContain('1,000 筹码');
		expect(getGuestResetExplanation('zh-Hans')).toContain('本游戏');
		expect(getGuestResetExplanation('ja')).toContain('1,000 チップ');
		expect(getGuestResetExplanation('ja')).toContain('このゲーム');
	});

	test('explanation accepts a custom restored amount', () => {
		expect(getGuestResetExplanation('en', 500)).toContain('500 chips');
	});

	test('confirmation reports the completed restore with the localized amount', () => {
		expect(getGuestResetConfirmation('en')).toBe('Practice balance restored to 1,000 chips.');
		expect(getGuestResetConfirmation('en', 500)).toBe('Practice balance restored to 500 chips.');
		expect(getGuestResetConfirmation('zh-Hant')).toContain('1,000 籌碼');
		expect(getGuestResetConfirmation('zh-Hans')).toContain('1,000 筹码');
		expect(getGuestResetConfirmation('ja')).toContain('1,000 チップ');
	});
});
