import { describe, expect, test } from 'bun:test';
import { canResetRouletteGuest } from './guestReset';
import { canOfferGuestReset } from '../public-game-session';

describe('canResetRouletteGuest', () => {
	test('allows a reset with no bets and no pending reveal', () => {
		expect(canResetRouletteGuest({ revealPending: false, activeBetCount: 0 })).toBe(true);
	});

	test('denies a reset while the wheel reveal is still pending', () => {
		expect(canResetRouletteGuest({ revealPending: true, activeBetCount: 0 })).toBe(false);
	});

	test('denies a reset while bets remain on the table', () => {
		expect(canResetRouletteGuest({ revealPending: false, activeBetCount: 3 })).toBe(false);
		expect(canResetRouletteGuest({ revealPending: true, activeBetCount: 1 })).toBe(false);
	});

	test('guest eligibility comes from the shared balance rule', () => {
		expect(canOfferGuestReset(true, 25)).toBe(true);
		expect(canOfferGuestReset(true, 1000)).toBe(false);
	});
});
