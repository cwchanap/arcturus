import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CrapsBet, DiceRoll, RollResult } from './types';
import {
	buildCrapsSettlementCommand,
	celebrateCrapsRoll,
	getAvailableCrapsBalance,
	resolvedCrapsStake,
	resolvedEvaluations,
} from './settlement';
import { winTier } from '../celebration/tier';

// The celebration-seam describe drives real game.roll() results, so the dice
// roller is mocked exactly like CrapsGame.test.ts does — but installed per
// test in beforeEach and restored in afterEach (counter-unique ?query real
// re-imports) so the two craps suites never fight over the shared module
// registry (same specifier, different fixture variables).
let celebrationRoll: DiceRoll | null = null;
let CrapsGame: typeof import('./CrapsGame').CrapsGame;
let restoreCounter = 0;

beforeEach(async () => {
	celebrationRoll = null;
	mock.module('./diceRoller', () => ({
		rollDie: () => 1,
		rollDice: () => celebrationRoll ?? { die1: 3, die2: 4, total: 7 },
		createRoll: (d1: number, d2: number) => ({
			die1: d1 as DiceRoll['die1'],
			die2: d2 as DiceRoll['die2'],
			total: (d1 + d2) as DiceRoll['total'],
		}),
	}));
	({ CrapsGame } = await import('./CrapsGame'));
});

afterEach(async () => {
	// Bun's mock.restore() does not reset module overrides from mock.module(),
	// and rebinding to the original namespace object is ignored. Point the
	// specifier at a fresh real instance instead (PokerGame.test.ts pattern).
	const realRoller = await import(`./diceRoller.ts?settlement-restore-${restoreCounter++}`);
	mock.module('./diceRoller', () => realRoller);
	mock.restore();
});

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
	// craps.astro fires the celebration once per roll through the extracted
	// celebrateCrapsRoll seam (settlement.ts), passing
	// { win: result.netDelta, stake: resolvedCrapsStake(result) }. The seam is
	// driven here with REAL game.roll() results (deterministic dice) while the
	// celebration module is module-mocked to a recording spy, so the runtime
	// dispatch count and argument shape are pinned. winTier stays real: every
	// recorded dispatch is classified with it, proving which rolls celebrate.
	const celebrateDispatches: Array<{ win: number; stake: number }> = [];

	beforeAll(async () => {
		const actual = await import(`../celebration/index.ts?craps-seam-spy=${Date.now()}`);
		mock.module('../celebration/index', () => ({
			...actual,
			celebrateWin: (args: { win: number; stake: number }) => {
				celebrateDispatches.push(args);
			},
		}));
	});

	afterAll(async () => {
		const restored = await import(`../celebration/index.ts?craps-seam-restore=${Date.now()}`);
		mock.module('../celebration/index', () => restored);
		mock.restore();
	});

	function setRoll(die1: number, die2: number) {
		celebrationRoll = {
			die1: die1 as DiceRoll['die1'],
			die2: die2 as DiceRoll['die2'],
			total: (die1 + die2) as DiceRoll['total'],
		};
	}

	beforeEach(() => {
		celebrateDispatches.length = 0;
	});

	test('craps.astro wires the roll celebration through the single celebrateCrapsRoll seam', () => {
		const pageSource = readFileSync(
			new URL('../../pages/games/craps.astro', import.meta.url),
			'utf8',
		);
		expect(pageSource.match(/celebrateCrapsRoll\(/g)).toHaveLength(1);
		expect(pageSource).not.toContain('celebrateWin(');
	});

	test('a hard 8 hit from a real roll dispatches one celebration netting 9x the resolved stake', () => {
		const game = new CrapsGame({ initialBalance: 1000, settings: { minBet: 5, maxBet: 500 } });
		expect(game.placeBet('passLine', 5).success).toBe(true);
		setRoll(2, 3); // come-out 5 establishes the point
		game.roll();
		expect(game.placeBet('hard8', 5).success).toBe(true);
		setRoll(4, 4); // hard 8 pays 9:1; the pass line continues
		const result = game.roll()!;

		expect(result.netDelta).toBe(45);
		expect(resolvedCrapsStake(result)).toBe(5);
		celebrateCrapsRoll(result);
		// Exactly one dispatch, carrying the roll's net and resolved stake.
		expect(celebrateDispatches).toEqual([{ win: 45, stake: 5 }]);
		// +45 on a 5-chip stake is 9x: past the 5x big threshold, under 20x.
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBe('big');
		// The win credited exactly the payout — the fixture settles legally.
		expect(game.getBalance()).toBe(1035);
	});

	test('a come-out 7 win dispatches once with a pair that never crosses the threshold', () => {
		const game = new CrapsGame({ initialBalance: 1000, settings: { minBet: 5, maxBet: 500 } });
		expect(game.placeBet('passLine', 10).success).toBe(true);
		setRoll(3, 4); // come-out 7: pass line even money
		const result = game.roll()!;

		expect(result.netDelta).toBe(10);
		expect(resolvedCrapsStake(result)).toBe(10);
		celebrateCrapsRoll(result);
		expect(celebrateDispatches).toEqual([{ win: 10, stake: 10 }]);
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBeNull();
		expect(game.getBalance()).toBe(1010);
	});

	test('a pass line with max odds hitting the point dispatches once and stays far under 5x', () => {
		const game = new CrapsGame({
			initialBalance: 1000,
			settings: { minBet: 5, maxBet: 500, maxOddsMultiplier: 5 },
		});
		expect(game.placeBet('passLine', 10).success).toBe(true);
		setRoll(3, 3); // point 6
		game.roll();
		expect(game.placeBet('passLineOdds', 50).success).toBe(true);
		setRoll(3, 3); // point hits: line 1:1 plus odds 6:5
		const result = game.roll()!;

		// 10 line profit + floor(50 * 6 / 5) odds profit = 70 net over 60 staked.
		expect(result.netDelta).toBe(70);
		expect(resolvedCrapsStake(result)).toBe(60);
		celebrateCrapsRoll(result);
		expect(celebrateDispatches).toEqual([{ win: 70, stake: 60 }]);
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBeNull();
		expect(game.getBalance()).toBe(1070);
	});

	test('a seven-out loss dispatches once with the negative net and never celebrates', () => {
		const game = new CrapsGame({ initialBalance: 1000, settings: { minBet: 5, maxBet: 500 } });
		expect(game.placeBet('passLine', 10).success).toBe(true);
		setRoll(2, 2); // point 4
		game.roll();
		setRoll(3, 4); // seven-out
		const result = game.roll()!;

		expect(result.netDelta).toBe(-10);
		celebrateCrapsRoll(result);
		expect(celebrateDispatches).toEqual([{ win: -10, stake: 10 }]);
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBeNull();
		expect(game.getBalance()).toBe(990);
	});

	test('a roll with no resolved wagers dispatches once at zero win and zero stake', () => {
		const game = new CrapsGame({ initialBalance: 1000, settings: { minBet: 5, maxBet: 500 } });
		expect(game.placeBet('passLine', 5).success).toBe(true);
		setRoll(2, 3); // come-out 5 establishes the point; the line continues
		game.roll();
		expect(game.placeBet('hard8', 5).success).toBe(true);
		setRoll(2, 2); // neutral 4: neither 8 nor seven-out, nothing resolves
		const result = game.roll()!;

		expect(result.netDelta).toBe(0);
		expect(resolvedCrapsStake(result)).toBe(0);
		celebrateCrapsRoll(result);
		expect(celebrateDispatches).toEqual([{ win: 0, stake: 0 }]);
		expect(winTier(result.netDelta, resolvedCrapsStake(result))).toBeNull();
	});
});
