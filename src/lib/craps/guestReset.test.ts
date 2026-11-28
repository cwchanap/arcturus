import { describe, expect, test } from 'bun:test';
import { canResetCrapsGuest } from './guestReset';
import { canOfferGuestReset } from '../public-game-session';

describe('canResetCrapsGuest', () => {
	test('allows a reset with no bets and no pending roll', () => {
		expect(canResetCrapsGuest({ rollInFlight: false, activeBetCount: 0 })).toBe(true);
	});

	test('denies a reset while a roll is in flight', () => {
		expect(canResetCrapsGuest({ rollInFlight: true, activeBetCount: 0 })).toBe(false);
	});

	test('denies a reset with live contract bets on the table', () => {
		expect(canResetCrapsGuest({ rollInFlight: false, activeBetCount: 1 })).toBe(false);
		expect(canResetCrapsGuest({ rollInFlight: true, activeBetCount: 2 })).toBe(false);
	});

	test('guest eligibility comes from the shared balance rule', () => {
		expect(canOfferGuestReset(true, 0)).toBe(true);
		expect(canOfferGuestReset(true, 25)).toBe(true);
		expect(canOfferGuestReset(true, 1000)).toBe(false);
	});
});
