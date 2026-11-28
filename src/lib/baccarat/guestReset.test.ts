import { describe, expect, test } from 'bun:test';
import { canResetBaccaratGuest } from './guestReset';

describe('canResetBaccaratGuest', () => {
	test('allows a betting phase with no staged wagers', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'betting', activeBetCount: 0 }),
		).toBe(true);
	});

	test('denies a betting phase with staged wagers', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'betting', activeBetCount: 2 }),
		).toBe(false);
	});

	test('allows a finished resolution', () => {
		expect(
			canResetBaccaratGuest({ dealInFlight: false, phase: 'resolution', activeBetCount: 1 }),
		).toBe(true);
	});

	test('denies a pending deal animation regardless of phase', () => {
		expect(canResetBaccaratGuest({ dealInFlight: true, phase: 'betting', activeBetCount: 0 })).toBe(
			false,
		);
		expect(
			canResetBaccaratGuest({ dealInFlight: true, phase: 'resolution', activeBetCount: 0 }),
		).toBe(false);
	});

	test('denies mid-round phases', () => {
		for (const phase of ['dealing', 'playerThird', 'bankerThird'] as const) {
			expect(canResetBaccaratGuest({ dealInFlight: false, phase, activeBetCount: 0 })).toBe(false);
		}
	});
});
