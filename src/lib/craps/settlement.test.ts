import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { CrapsBet, RollResult } from './types';
import { celebrateWin } from '../celebration';
import { formatChips } from '../i18n/messages/common';
import {
	buildCrapsSettlementCommand,
	getAvailableCrapsBalance,
	resolvedCrapsStake,
	resolvedEvaluations,
} from './settlement';
import { winTier } from '../celebration/tier';

function bet(id: string, type: CrapsBet['type']): CrapsBet {
	return { id, type, amount: 25 };
}

function rollResult(overrides: Partial<RollResult> = {}): RollResult {
	return {
		roll: { die1: 3, die2: 4, total: 7 },
		phase: 'come-out',
		point: null,
		evaluations: [],
		netDelta: 0,
		...overrides,
	};
}

describe('Craps wallet settlement command', () => {
	test('returns null when a roll has no resolved wagers', () => {
		const result = rollResult({
			evaluations: [{ bet: bet('continue', 'passLine'), outcome: 'continue', payout: 0 }],
		});

		expect(buildCrapsSettlementCommand('craps-unresolved', result)).toBeNull();
	});

	test('summarizes resolved wagers with the positive net delta as biggest win', () => {
		const result = rollResult({
			evaluations: [
				{ bet: bet('win-small', 'field'), outcome: 'win', payout: 40 },
				{ bet: bet('win-large', 'passLine'), outcome: 'win', payout: 80 },
				{ bet: bet('loss', 'place4'), outcome: 'lose', payout: 0 },
				{ bet: bet('push', 'dontPass'), outcome: 'push', payout: 0 },
				{ bet: bet('continue', 'place8'), outcome: 'continue', payout: 0 },
			],
			netDelta: -5,
		});

		expect(buildCrapsSettlementCommand('craps-1', result)).toEqual({
			settlementId: 'craps-1',
			game: 'craps',
			delta: result.netDelta,
			stats: {
				rounds: 4,
				wins: 2,
				losses: 1,
				biggestWin: 0,
			},
		});
	});

	test('reports the positive net delta as biggest win on a net-positive roll', () => {
		const result = rollResult({
			evaluations: [
				{ bet: bet('win-small', 'field'), outcome: 'win', payout: 50 },
				{ bet: bet('win-large', 'passLine'), outcome: 'win', payout: 100 },
			],
			netDelta: 75,
		});

		const command = buildCrapsSettlementCommand('craps-win', result)!;
		expect(command.stats.biggestWin).toBe(75);
	});
});

describe('Craps resolved wagers', () => {
	test('keeps only resolved win/lose/push evaluations', () => {
		const result = rollResult({
			evaluations: [
				{ bet: bet('win', 'passLine'), outcome: 'win', payout: 10 },
				{ bet: bet('continue', 'place6'), outcome: 'continue', payout: 0 },
				{ bet: bet('lose', 'field'), outcome: 'lose', payout: 0 },
				{ bet: bet('push', 'dontPass'), outcome: 'push', payout: 0 },
			],
		});

		expect(resolvedEvaluations(result).map((evaluation) => evaluation.bet.id)).toEqual([
			'win',
			'lose',
			'push',
		]);
	});

	test('counts attached odds in the stake but excludes continuing wagers', () => {
		const result = rollResult({
			evaluations: [
				{
					bet: { id: 'pass', type: 'passLine', amount: 10, odds: 50 },
					outcome: 'win',
					payout: 60,
				},
				{ bet: bet('continue', 'place8'), outcome: 'continue', payout: 0 },
			],
			netDelta: 110,
		});

		// 10 Pass Line + 50 attached Odds = 60 at risk; +110 net is only 1.83×,
		// not a big win — the celebration classifier must agree.
		expect(resolvedCrapsStake(result)).toBe(60);
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBeNull();
		// Same round at a stake-level big win: 300 net over the 60 stake clears 5×.
		expect(winTier(300, resolvedCrapsStake(result))).toBe('big');
	});
});

describe('Craps available balance', () => {
	test('subtracts active at-risk wagers from the wallet balance', () => {
		expect(getAvailableCrapsBalance(1000, 250)).toBe(750);
	});

	test('leaves the wallet balance unchanged with no active wagers', () => {
		expect(getAvailableCrapsBalance(1000, 0)).toBe(1000);
	});

	test('rejects active wagers that exceed the wallet balance', () => {
		expect(() => getAvailableCrapsBalance(100, 150)).toThrow(
			'Active Craps wagers exceed the settled wallet balance',
		);
	});

	test('rejects an invalid wallet balance with a distinct message', () => {
		expect(() => getAvailableCrapsBalance(-1, 0)).toThrow('Invalid wallet balance');
		expect(() => getAvailableCrapsBalance(100.5, 0)).toThrow('Invalid wallet balance');
	});

	test('rejects an invalid active at-risk amount with a distinct message', () => {
		expect(() => getAvailableCrapsBalance(1000, -1)).toThrow('Invalid active at-risk amount');
		expect(() => getAvailableCrapsBalance(1000, 50.5)).toThrow('Invalid active at-risk amount');
	});
});

describe('Craps big-win celebration seam', () => {
	// Drives the exact celebrateWin call shape of the craps.astro roll handler
	// against the real celebration renderer: a qualifying roll must celebrate
	// once with the NET delta over the resolved stake — never the gross payout,
	// and never a below-threshold net win.
	const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
	const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
	const happyWindow = new Window();
	const doc = happyWindow.document as unknown as Document;

	beforeAll(() => {
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			writable: true,
			value: happyWindow,
		});
		Object.defineProperty(globalThis, 'document', {
			configurable: true,
			writable: true,
			value: doc,
		});
	});

	afterAll(() => {
		happyWindow.close();
		if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
		else Reflect.deleteProperty(globalThis, 'window');
		if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
		else Reflect.deleteProperty(globalThis, 'document');
	});

	test('a sub-threshold net win never celebrates', () => {
		const result = rollResult({
			evaluations: [
				{
					bet: { id: 'pass', type: 'passLine', amount: 10, odds: 50 },
					outcome: 'win',
					payout: 70,
				},
			],
			netDelta: 100,
		});

		celebrateWin({ win: result.netDelta, stake: resolvedCrapsStake(result) });

		// 100 net over the 60 resolved stake is 1.67x — below the 5x threshold.
		expect(doc.querySelectorAll('[data-celebration-overlay]')).toHaveLength(0);
	});

	test('a qualifying net win celebrates once with the net delta as the badge amount', () => {
		const result = rollResult({
			evaluations: [
				{
					bet: { id: 'pass', type: 'passLine', amount: 10, odds: 50 },
					outcome: 'win',
					payout: 70,
				},
				{ bet: bet('continue', 'place8'), outcome: 'continue', payout: 0 },
			],
			netDelta: 320,
		});

		celebrateWin({ win: result.netDelta, stake: resolvedCrapsStake(result) });

		expect(doc.querySelectorAll('[data-celebration-overlay]')).toHaveLength(1);
		// The 320 net (5.3x the 60 stake) is celebrated, not the gross payout.
		expect(doc.querySelector('[data-celebration-amount]')?.textContent).toBe(
			formatChips(320, 'en'),
		);
		expect(doc.querySelector('[data-celebration-title]')?.textContent).toBe('Big Win');
		expect(doc.querySelector('[data-celebration-ribbon]')).toBeNull();
		expect(doc.querySelectorAll('[data-celebration-overlay] img').length).toBeGreaterThan(0);
	});
});
