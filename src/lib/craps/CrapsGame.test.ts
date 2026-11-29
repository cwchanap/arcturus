import { describe, test, expect, mock, beforeEach, afterEach } from 'bun:test';

// Mock rollDice so we control the outcome
import type { DiceRoll } from './types';

let mockRoll: DiceRoll | null = null;
let CrapsGame: typeof import('./CrapsGame').CrapsGame;
let restoreCounter = 0;

// The roller replacement is installed per test and the real export restored
// after each one, so no file-scoped mock outlives a test or leaks into
// another suite over the shared module registry.
beforeEach(async () => {
	mockRoll = null;
	mock.module('./diceRoller', () => ({
		rollDie: () => 1,
		rollDice: () => mockRoll ?? { die1: 3, die2: 4, total: 7 },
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
	const realRoller = await import(`./diceRoller.ts?game-restore-${restoreCounter++}`);
	mock.module('./diceRoller', () => realRoller);
	mock.restore();
});

function makeGame(balance = 1000) {
	return new CrapsGame({ initialBalance: balance, settings: { minBet: 5, maxBet: 500 } });
}

function setRoll(die1: number, die2: number) {
	mockRoll = {
		die1: die1 as DiceRoll['die1'],
		die2: die2 as DiceRoll['die2'],
		total: (die1 + die2) as DiceRoll['total'],
	};
}

describe('CrapsGame — bet placement', () => {
	test('can place Pass Line during come-out', () => {
		const g = makeGame();
		const r = g.placeBet('passLine', 50);
		expect(r.success).toBe(true);
		expect(g.getBalance()).toBe(950);
	});

	test('cannot place Come bet during come-out', () => {
		const g = makeGame();
		const r = g.placeBet('come', 50);
		expect(r.success).toBe(false);
	});

	test('cannot place Pass Line during point phase', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // 6 — establishes point
		g.roll();
		const r = g.placeBet('passLine', 50);
		expect(r.success).toBe(false);
	});

	test('can place Come bet during point phase', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // establishes point 6
		g.roll();
		const r = g.placeBet('come', 50);
		expect(r.success).toBe(true);
	});

	test('rejects bet below min', () => {
		const g = makeGame();
		const r = g.placeBet('passLine', 3);
		expect(r.success).toBe(false);
		expect(r.error).toBe('below-minimum');
		expect(r.context).toEqual({ min: 5 });
	});

	test('rejects bet above max', () => {
		const g = makeGame();
		const r = g.placeBet('passLine', 1000);
		expect(r.success).toBe(false);
		expect(r.error).toBe('above-maximum');
		expect(r.context).toEqual({ max: 500, remaining: 500 });
	});

	test('rejects when insufficient balance', () => {
		const g = makeGame(10);
		const r = g.placeBet('passLine', 50);
		expect(r.success).toBe(false);
	});

	test('rejects duplicate Pass Line bets', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		const r = g.placeBet('passLine', 50);
		expect(r.success).toBe(false);
		expect(r.error).toBe('duplicate-pass-line');
	});

	test("rejects duplicate Don't Pass bets", () => {
		const g = makeGame();
		g.placeBet('dontPass', 50);
		const r = g.placeBet('dontPass', 50);
		expect(r.success).toBe(false);
		expect(r.error).toBe('duplicate-dont-pass');
	});

	test('enforces cumulative max bet across multiple bets of same type', () => {
		const g = makeGame();
		// maxBet is 500, place 5 bets of $100 each = $500 total
		for (let i = 0; i < 5; i++) {
			const r = g.placeBet('field', 100);
			expect(r.success).toBe(true);
		}
		// 6th bet of $100 would exceed maxBet
		const r = g.placeBet('field', 100);
		expect(r.success).toBe(false);
		expect(r.error).toBe('above-maximum');
		expect(r.context).toEqual({ max: 500, remaining: 0 });
	});

	test('allows partial bets up to cumulative max', () => {
		const g = makeGame();
		g.placeBet('any7', 300);
		// Should allow $200 more (total $500)
		const r1 = g.placeBet('any7', 200);
		expect(r1.success).toBe(true);

		// Should reject any more (minimum bet is $5)
		const r2 = g.placeBet('any7', 5);
		expect(r2.success).toBe(false);
		expect(r2.error).toBe('above-maximum');
		expect(r2.context).toEqual({ max: 500, remaining: 0 });
	});

	test('cumulative max enforcement shows correct remaining amount', () => {
		const g = makeGame();
		g.placeBet('hard6', 200);
		g.placeBet('hard6', 150);
		// Total so far: $350, remaining: $150
		const r1 = g.placeBet('hard6', 100);
		expect(r1.success).toBe(true);

		// Total so far: $450, remaining: $50
		const r2 = g.placeBet('hard6', 60);
		expect(r2.success).toBe(false);
		expect(r2.error).toBe('above-maximum');
		expect(r2.context).toEqual({ max: 500, remaining: 50 });
	});

	test('cumulative max works for place bets', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		const setupRoll = mockRoll;
		mockRoll = { die1: 3, die2: 3, total: 6 };
		g.roll();

		// Place multiple bets on place8
		g.placeBet('place8', 200);
		g.placeBet('place8', 200);
		const r = g.placeBet('place8', 200);
		expect(r.success).toBe(false);
		expect(r.error).toBe('above-maximum');
		expect(r.context).toEqual({ max: 500, remaining: 100 });

		mockRoll = setupRoll;
	});

	test('different bet types have independent cumulative limits', () => {
		const g = makeGame(2000); // Need higher balance for multiple max bets
		// Max out field bets
		g.placeBet('field', 500);
		// Should still allow bets on different types
		const r1 = g.placeBet('any7', 500);
		expect(r1.success).toBe(true);
		const r2 = g.placeBet('hard6', 500);
		expect(r2.success).toBe(true);
	});

	test('come bets enforce cumulative max including established bets to cap exposure', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		mockRoll = { die1: 3, die2: 3, total: 6 };
		g.roll();

		// Place a Come bet and establish a point
		g.placeBet('come', 200);
		mockRoll = { die1: 2, die2: 2, total: 4 };
		g.roll();

		// Place another Come bet and establish a point
		g.placeBet('come', 250);
		mockRoll = { die1: 4, die2: 4, total: 8 };
		g.roll();

		// After the second Come bet, we roll 8 which is the current point,
		// so we stay in point phase. Now we can place more Come bets.
		// ALL Come bets (on-the-line AND established) count against the limit
		// to prevent unbounded exposure that could exceed sync caps on a single roll.
		// Total existing = 200 + 250 = 450, so only 50 more allowed
		const r1 = g.placeBet('come', 50);
		expect(r1.success).toBe(true);

		// Try to place another Come bet - should fail (limit includes established bets)
		const r2 = g.placeBet('come', 100);
		expect(r2.success).toBe(false);
		expect(r2.error).toBe('above-maximum');
		expect(r2.context).toEqual({ max: 500, remaining: 0 });
	});

	test('multiple come bets on different points all count against cumulative max', () => {
		// Need higher balance to place multiple max bets
		const g = makeGame(2000);
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point 6
		g.roll();

		// Place first Come bet at half max
		const r1 = g.placeBet('come', 250);
		expect(r1.success).toBe(true);
		setRoll(2, 2); // 4 — come point established
		g.roll();

		// Established Come bets count against the limit to cap total exposure.
		// Total existing = 250, so we can place another up to 250.
		const r2 = g.placeBet('come', 250);
		expect(r2.success).toBe(true);
		setRoll(4, 4); // 8 — come point established
		g.roll();

		// Should have two come bets on different points
		const state = g.getState();
		const comeBets = state.activeBets.filter((b) => b.type === 'come');
		expect(comeBets).toHaveLength(2);
		expect(comeBets.some((b) => b.point === 4)).toBe(true);
		expect(comeBets.some((b) => b.point === 8)).toBe(true);

		// Cannot place a third - would exceed maxBet limit
		const r3 = g.placeBet('come', 100);
		expect(r3.success).toBe(false);
		expect(r3.error).toBe('above-maximum');
		expect(r3.context).toEqual({ max: 500, remaining: 0 });
	});

	test('come bet limit applies to all come bets including established ones', () => {
		// Need higher balance to place multiple max bets
		const g = makeGame(2000);
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point 6
		g.roll();

		// Place two Come bets that travel to points (half max each so they both fit)
		const r1 = g.placeBet('come', 250);
		expect(r1.success).toBe(true);
		setRoll(2, 2); // 4 — come point established
		g.roll();

		const r2 = g.placeBet('come', 250);
		expect(r2.success).toBe(true);
		setRoll(4, 4); // 8 — stay in point phase (point is 6)
		g.roll();

		// Total established Come bets = 250 + 250 = 500 (at maxBet limit)
		// Cannot place another Come bet as it would exceed cumulative max
		const r3 = g.placeBet('come', 100);
		expect(r3.success).toBe(false);
		expect(r3.error).toBe('above-maximum');
		expect(r3.context).toEqual({ max: 500, remaining: 0 });
	});
});

describe('CrapsGame — canPlaceBet codes and context', () => {
	test('returns invalid-amount for non-integer amounts', () => {
		const g = makeGame();
		expect(g.canPlaceBet('passLine', Number.NaN)).toEqual({
			ok: false,
			error: 'invalid-amount',
		});
		expect(g.canPlaceBet('passLine', 10.5)).toEqual({ ok: false, error: 'invalid-amount' });
	});

	test('returns come-out-only with betType context during point phase', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3);
		g.roll();
		expect(g.canPlaceBet('passLine', 50)).toEqual({
			ok: false,
			error: 'come-out-only',
			context: { betType: 'passLine' },
		});
	});

	test('returns point-only with betType context during come-out', () => {
		const g = makeGame();
		expect(g.canPlaceBet('come', 50)).toEqual({
			ok: false,
			error: 'point-only',
			context: { betType: 'come' },
		});
	});

	test('returns missing-pass-line when no pass line bet exists', () => {
		const g = makeGame();
		g.placeBet('dontPass', 50);
		setRoll(3, 3);
		g.roll();
		expect(g.canPlaceBet('passLineOdds', 50)).toEqual({
			ok: false,
			error: 'missing-pass-line',
		});
	});

	test('returns missing-dont-pass when no dont pass bet exists', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3);
		g.roll();
		expect(g.canPlaceBet('dontPassOdds', 50)).toEqual({
			ok: false,
			error: 'missing-dont-pass',
		});
	});

	test('returns duplicate-pass-line and duplicate-dont-pass', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		expect(g.canPlaceBet('passLine', 50)).toEqual({
			ok: false,
			error: 'duplicate-pass-line',
		});
		g.placeBet('dontPass', 50);
		expect(g.canPlaceBet('dontPass', 50)).toEqual({
			ok: false,
			error: 'duplicate-dont-pass',
		});
	});

	test('returns above-max-odds with multiplier and remaining context', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3);
		g.roll();
		g.placeBet('passLineOdds', 100);
		// 2x multiplier, 100 odds already placed → 100 remaining
		expect(g.canPlaceBet('passLineOdds', 101)).toEqual({
			ok: false,
			error: 'above-max-odds',
			context: { multiplier: 2, remaining: 100 },
		});
	});

	test('returns insufficient-balance when amount exceeds balance', () => {
		const g = makeGame(10);
		expect(g.canPlaceBet('passLine', 50)).toEqual({
			ok: false,
			error: 'insufficient-balance',
		});
	});

	test('returns ok for a valid bet', () => {
		const g = makeGame();
		expect(g.canPlaceBet('passLine', 50)).toEqual({ ok: true });
	});
});

describe('CrapsGame — come bet odds', () => {
	test('can add odds to an established come bet', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point = 6
		g.roll();

		const come = g.placeBet('come', 50);
		setRoll(2, 2); // establish come point = 4
		g.roll();

		const result = g.addComeBetOdds(come.bet!.id, 100);
		expect(result.success).toBe(true);
		expect(g.getTotalAtRisk()).toBe(200); // pass 50 + come 50 + odds 100
		expect(g.getBalance()).toBe(800);
	});

	test('rejects adding odds when bet id is missing', () => {
		const g = makeGame();
		expect(g.addComeBetOdds('missing-id', 50).success).toBe(false);
	});

	test('rejects adding odds to non-come bet', () => {
		const g = makeGame();
		const line = g.placeBet('passLine', 50);
		expect(g.addComeBetOdds(line.bet!.id, 50).success).toBe(false);
	});

	test('rejects adding odds before come point is established', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point = 6
		g.roll();

		const come = g.placeBet('come', 50);
		const result = g.addComeBetOdds(come.bet!.id, 50);
		expect(result.success).toBe(false);
		expect(result.error).toBe('no-come-point');
	});

	test('rejects non-finite and over-limit come odds amounts', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point = 6
		g.roll();

		const come = g.placeBet('come', 50);
		setRoll(2, 2); // establish come point = 4
		g.roll();

		expect(g.addComeBetOdds(come.bet!.id, Number.NaN).success).toBe(false);
		expect(g.addComeBetOdds(come.bet!.id, 10.5).success).toBe(false);
		expect(g.addComeBetOdds(come.bet!.id, 0).success).toBe(false);
		expect(g.addComeBetOdds(come.bet!.id, 101).success).toBe(false); // max is 2x line amount
	});

	test('rejects odds when chip balance or existing bet values are invalid', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point = 6
		g.roll();

		const come = g.placeBet('come', 50);
		setRoll(2, 2); // establish come point = 4
		g.roll();

		(g as any).state.chipBalance = Number.NaN;
		expect(g.addComeBetOdds(come.bet!.id, 10).success).toBe(false);

		(g as any).state.chipBalance = 1000;
		const idx = (g as any).state.activeBets.findIndex((b: { id: string }) => b.id === come.bet!.id);
		(g as any).state.activeBets[idx].amount = Number.NaN;
		expect(g.addComeBetOdds(come.bet!.id, 10).success).toBe(false);
	});
});

describe('CrapsGame — pass line odds', () => {
	test('can add pass line odds during point phase', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3); // point = 6
		g.roll();
		const r = g.placeBet('passLineOdds', 100);
		expect(r.success).toBe(true);
		expect(g.getBalance()).toBe(800); // 1000 - 100 (passLine) - 100 (odds)
	});

	test('cannot add odds exceeding max multiplier', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3);
		g.roll();
		// 2x max odds = 200, try to add 201
		const r = g.placeBet('passLineOdds', 201);
		expect(r.success).toBe(false);
		expect(r.error).toBe('above-max-odds');
		expect(r.context).toEqual({ multiplier: 2, remaining: 200 });
	});

	test('rejects odds without a pass line bet', () => {
		const g = makeGame();
		g.placeBet('dontPass', 100);
		setRoll(3, 3); // establish point while keeping no Pass Line bet active
		g.roll();
		expect(g.getState().phase).toBe('point');
		const r = g.placeBet('passLineOdds', 100);
		expect(r.success).toBe(false);
		expect(r.error).toBe('missing-pass-line');
	});
});

describe('CrapsGame — numeric guardrails', () => {
	test('rejects non-finite bet amounts', () => {
		const g = makeGame();

		expect(g.placeBet('passLine', Number.NaN).success).toBe(false);
		expect(g.placeBet('passLine', Number.POSITIVE_INFINITY).success).toBe(false);
		expect(g.placeBet('passLine', Number.NEGATIVE_INFINITY).success).toBe(false);
	});

	test('rejects fractional chip amounts and balances', () => {
		const g = makeGame();

		expect(g.placeBet('passLine', 10.5).success).toBe(false);
		expect(g.setBalance(750.5)).toBe(false);
		expect(g.applyServerBalance(800.5)).toBe(false);
		expect(g.getBalance()).toBe(1000);

		const restored = g.restoreState({
			phase: 'come-out',
			point: null,
			chipBalance: 900.5,
			activeBets: [],
		});
		expect(restored).toBe(false);
	});

	test('sanitizes invalid settings in constructor and updates', () => {
		const g = new CrapsGame({
			initialBalance: 1000,
			settings: {
				minBet: 5.5,
				maxBet: Number.POSITIVE_INFINITY,
				maxOddsMultiplier: 1.5,
			},
		});

		const initial = g.getState().settings;
		expect(initial.minBet).toBe(5);
		expect(initial.maxBet).toBe(500);
		expect(initial.maxOddsMultiplier).toBe(2);

		g.updateSettings({ minBet: 700, maxBet: 100, maxOddsMultiplier: Number.NaN });
		const updated = g.getState().settings;
		expect(updated.minBet).toBe(100);
		expect(updated.maxBet).toBe(100);
		expect(updated.maxOddsMultiplier).toBe(2);
	});
});

describe('CrapsGame — rolling and phase transitions', () => {
	test('cannot roll without any bets', () => {
		const g = makeGame();
		expect(g.roll()).toBeNull();
	});

	test('cannot roll during come-out when only off bets remain on the table', () => {
		// Place bets survive when the point is made (persistent win keeps stake on table).
		// During the subsequent come-out they are off, so the player has no active risk.
		// Rolling should be blocked until a working bet is added.
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // establish point 6
		g.roll();
		g.placeBet('place8', 60);
		setRoll(3, 3); // point 6 hit: pass line wins, place8 persists, phase → come-out
		g.roll();

		// Now in come-out phase with only place8 (off) remaining
		expect(g.getState().phase).toBe('come-out');
		expect(g.getState().activeBets.some((b) => b.type === 'place8')).toBe(true);
		expect(g.canRoll()).toBe(false);
	});

	test('can roll during come-out when a working bet is present alongside off bets', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // establish point 6
		g.roll();
		g.placeBet('place8', 60);
		setRoll(3, 3); // point 6 hit: place8 persists, phase → come-out
		g.roll();

		// Add a working bet (passLine counts as working during come-out)
		g.placeBet('passLine', 50);
		expect(g.canRoll()).toBe(true);
	});

	test('winning place bet remains active for future rolls', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // establish point 6
		g.roll();

		g.placeBet('place8', 60);
		setRoll(4, 4); // place8 wins
		g.roll();

		const state = g.getState();
		expect(state.activeBets.some((b) => b.type === 'place8')).toBe(true);
		// Persistent bets: payout only (stake stays on table)
		// 1000 - 50 - 60 + 70 (payout) = 960
		expect(g.getBalance()).toBe(960);
	});

	test('natural 7 on come-out keeps come-out phase and wins pass line', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 4); // 7 — natural
		const result = g.roll();
		expect(result?.phase).toBe('come-out');
		expect(result?.point).toBeNull();
		expect(g.getBalance()).toBe(1100); // 900 (after bet) + 100 returned + 100 profit
	});

	test('point number establishes point phase', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3); // 6
		const result = g.roll();
		expect(result?.phase).toBe('point');
		expect(result?.point).toBe(6);
	});

	test('rolling point during point phase wins and resets to come-out', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3); // point = 6
		g.roll();
		setRoll(3, 3); // roll 6 again — point made
		const result = g.roll();
		expect(result?.phase).toBe('come-out');
		expect(result?.point).toBeNull();
		// Should have won: balance was 900 after bet placed, now 900 + 100 (return) + 100 (win) = 1100
		expect(g.getBalance()).toBe(1100);
	});

	test('seven-out resets to come-out and loses pass line', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3); // point = 6
		g.roll();
		setRoll(3, 4); // seven out
		const result = g.roll();
		expect(result?.phase).toBe('come-out');
		expect(result?.point).toBeNull();
		// Bet was already deducted; no refund on lose
		expect(g.getBalance()).toBe(900);
	});

	test('come bet establishes come point', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3); // point = 6
		g.roll();
		g.placeBet('come', 50);
		setRoll(2, 2); // 4 — come point established
		g.roll();
		const state = g.getState();
		const comeBet = state.activeBets.find((b) => b.type === 'come');
		expect(comeBet?.point).toBe(4);
	});
});

describe('CrapsGame — balance and at-risk tracking', () => {
	test('getTotalAtRisk includes all active bets', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		g.placeBet('field', 50);
		expect(g.getTotalAtRisk()).toBe(150);
	});

	test('getTotalAtRisk includes odds', () => {
		const g = makeGame();
		g.placeBet('passLine', 100);
		setRoll(3, 3); // point = 6
		g.roll();
		g.placeBet('passLineOdds', 200);
		expect(g.getTotalAtRisk()).toBe(300);
	});
});

describe('CrapsGame — removing bets', () => {
	test('can remove a free-standing place bet', () => {
		const g = makeGame();
		g.placeBet('passLine', 50); // need a bet to roll
		setRoll(3, 3); // point 6
		g.roll();
		const r = g.placeBet('place8', 60);
		const id = r.bet!.id;
		const remove = g.removeBet(id);
		expect(remove.success).toBe(true);
		// balance: 1000 - 50 (passLine) - 60 (place8) + 60 (returned) = 950
		expect(g.getBalance()).toBe(950);
	});

	test('cannot remove pass line after point is established', () => {
		const g = makeGame();
		const r = g.placeBet('passLine', 100);
		const id = r.bet!.id;
		setRoll(3, 3); // point 6
		g.roll();
		const remove = g.removeBet(id);
		expect(remove.success).toBe(false);
	});
});

describe('CrapsGame — clear bets', () => {
	test('clearBets keeps locked bets and refunds removable bets', () => {
		const g = makeGame();

		g.placeBet('passLine', 100);
		setRoll(3, 3); // point = 6
		g.roll();

		const come = g.placeBet('come', 50);
		setRoll(2, 2); // establish come point = 4
		g.roll();
		expect(come.success).toBe(true);

		g.placeBet('place8', 60);
		expect(g.getBalance()).toBe(790);

		g.clearBets();

		const state = g.getState();
		expect(state.activeBets.some((b) => b.type === 'passLine')).toBe(true);
		expect(state.activeBets.some((b) => b.type === 'come' && b.point === 4)).toBe(true);
		expect(state.activeBets.some((b) => b.type === 'place8')).toBe(false);
		expect(g.getBalance()).toBe(850);
	});
});

describe('CrapsGame — applyServerBalance', () => {
	test('updates chip balance', () => {
		const g = makeGame(1000);
		g.applyServerBalance(800);
		expect(g.getBalance()).toBe(800);
	});

	test('setBalance updates on valid values and rejects invalid values', () => {
		const g = makeGame(1000);
		expect(g.setBalance(750)).toBe(true);
		expect(g.getBalance()).toBe(750);
		expect(g.setBalance(-1)).toBe(false);
		expect(g.setBalance(Number.NaN)).toBe(false);
		expect(g.getBalance()).toBe(750);
	});
});

describe('CrapsGame — restoreState', () => {
	test('restores persisted unresolved game state', () => {
		const g = makeGame(1000);
		const restored = g.restoreState({
			phase: 'point',
			point: 6,
			chipBalance: 835,
			rollCount: 3,
			lastRoll: { die1: 2, die2: 3, total: 5 },
			rollHistory: [
				{ die1: 2, die2: 3, total: 5 },
				{ die1: 3, die2: 3, total: 6 },
			],
			activeBets: [
				{ id: 'bet-pass', type: 'passLine', amount: 50, odds: 50 },
				{ id: 'bet-come', type: 'come', amount: 25, point: 4, odds: 25 },
			],
		});

		expect(restored).toBe(true);
		const state = g.getState();
		expect(state.phase).toBe('point');
		expect(state.point).toBe(6);
		expect(state.chipBalance).toBe(835);
		expect(state.rollCount).toBe(3);
		expect(state.lastRoll?.total).toBe(5);
		expect(state.rollHistory).toHaveLength(2);
		expect(state.activeBets).toHaveLength(2);
		expect(g.getTotalAtRisk()).toBe(150);
	});

	test('rejects invalid persisted state', () => {
		const g = makeGame(1000);
		const restored = g.restoreState({
			phase: 'point',
			point: 7 as any,
			chipBalance: 900,
			activeBets: [],
		});

		expect(restored).toBe(false);
		expect(g.getState().phase).toBe('come-out');
		expect(g.getBalance()).toBe(1000);
	});

	test('drops restored bets that carry odds on non-odds bet types', () => {
		const g = makeGame(1000);
		const restored = g.restoreState({
			phase: 'come-out',
			point: null,
			chipBalance: 1000,
			activeBets: [{ id: 'bet-place8', type: 'place8', amount: 25, odds: 50 }],
		});

		expect(restored).toBe(true);
		expect(g.getState().activeBets).toHaveLength(0);
		expect(g.getTotalAtRisk()).toBe(0);
		expect(g.getBalance()).toBe(1000);
	});
});

describe('CrapsGame — state immutability', () => {
	test('getState returns defensive copies of nested state', () => {
		const g = makeGame();
		g.placeBet('passLine', 50);
		setRoll(3, 3);
		g.roll();

		const snapshot = g.getState() as unknown as {
			activeBets: Array<{ amount: number }>;
			rollHistory: Array<{ total: number }>;
			lastRoll: { total: number } | null;
			settings: { minBet: number };
		};

		snapshot.activeBets[0].amount = 999;
		snapshot.rollHistory[0].total = 12;
		if (snapshot.lastRoll) snapshot.lastRoll.total = 12;
		snapshot.settings.minBet = 999;

		const fresh = g.getState();
		expect(fresh.activeBets[0]?.amount).toBe(50);
		expect(fresh.rollHistory[0]?.total).toBe(6);
		expect(fresh.lastRoll?.total).toBe(6);
		expect(fresh.settings.minBet).toBe(5);
	});
});

describe('CrapsGame — reset and restoreState edge cases', () => {
	test('reset clears state and preserves settings with the given balance', () => {
		const g = makeGame(1000);
		g.placeBet('passLine', 50);
		setRoll(3, 3);
		g.roll();
		expect(g.getState().phase).toBe('point');

		g.reset(750);
		const state = g.getState();
		expect(state.phase).toBe('come-out');
		expect(state.point).toBeNull();
		expect(state.activeBets).toEqual([]);
		expect(state.rollHistory).toEqual([]);
		expect(state.lastRoll).toBeNull();
		expect(state.rollCount).toBe(0);
		expect(state.chipBalance).toBe(750);
		expect(state.settings.minBet).toBe(5);
	});

	test('restoreState returns false for non-object snapshot', () => {
		const g = makeGame();
		expect(g.restoreState(null as unknown as never)).toBe(false);
		expect(g.restoreState('not-an-object' as unknown as never)).toBe(false);
	});

	test('restoreState returns false for invalid phase', () => {
		const g = makeGame();
		expect(
			g.restoreState({
				phase: 'invalid' as unknown as 'come-out',
				point: null,
				chipBalance: 1000,
				activeBets: [],
			}),
		).toBe(false);
	});

	test('restoreState returns false when point is set during come-out', () => {
		const g = makeGame();
		expect(
			g.restoreState({
				phase: 'come-out',
				point: 6,
				chipBalance: 1000,
				activeBets: [],
			}),
		).toBe(false);
	});

	test('restoreState returns false when point phase has no point', () => {
		const g = makeGame();
		expect(
			g.restoreState({
				phase: 'point',
				point: null,
				chipBalance: 1000,
				activeBets: [],
			}),
		).toBe(false);
	});

	test('restoreState returns false for invalid point number', () => {
		const g = makeGame();
		expect(
			g.restoreState({
				phase: 'point',
				point: 7 as unknown as never,
				chipBalance: 1000,
				activeBets: [],
			}),
		).toBe(false);
	});

	test('restoreState returns false for negative chip balance', () => {
		const g = makeGame();
		expect(
			g.restoreState({
				phase: 'come-out',
				point: null,
				chipBalance: -50,
				activeBets: [],
			}),
		).toBe(false);
	});

	test('restoreState sanitizes invalid roll history and active bets', () => {
		const g = makeGame();
		const ok = g.restoreState({
			phase: 'point',
			point: 6,
			chipBalance: 1000,
			activeBets: [
				{ type: 'passLine', amount: 50 } as unknown as never, // missing id → dropped
				{ id: 'bet-bad', type: 'invalidType', amount: 50 } as unknown as never, // invalid type → dropped
			],
			rollHistory: [
				{ die1: 7, die2: 3, total: 10 } as unknown as never, // die1 out of range → dropped
				{ die1: 'x', die2: 3, total: 6 } as unknown as never, // non-numeric die → dropped
			],
			lastRoll: { die1: 0, die2: 3, total: 3 } as unknown as never, // die1 < 1 → null
			rollCount: 3,
		});
		expect(ok).toBe(true);
		const state = g.getState();
		expect(state.phase).toBe('point');
		expect(state.point).toBe(6);
		expect(state.chipBalance).toBe(1000);
		expect(state.rollCount).toBe(3);
		expect(state.activeBets).toEqual([]);
		expect(state.rollHistory).toEqual([]);
		expect(state.lastRoll).toBeNull();
	});

	test('hasInsufficientChips reflects balance vs minBet with an empty table', () => {
		const g = makeGame(1000);
		expect(g.hasInsufficientChips()).toBe(false);
		g.setBalance(3);
		expect(g.hasInsufficientChips()).toBe(true);
	});

	test('hasInsufficientChips stays false with a live contract bet at a broke balance', () => {
		const g = makeGame(10);
		g.placeBet('passLine', 5);
		setRoll(4, 2); // point 6 established
		g.roll();
		g.setBalance(0);
		expect(g.getState().activeBets.length).toBeGreaterThan(0);
		expect(g.hasInsufficientChips()).toBe(false);
	});

	test('hasInsufficientChips is false with off-only removable bets and a low balance', () => {
		const g = makeGame(10);
		// Place/buy/hardway bets sit off during the come-out; they are removable,
		// so the player is not stuck and the overlay must not fire.
		g.placeBet('place6', 5);
		g.setBalance(0);
		expect(g.getState().activeBets.length).toBe(1);
		expect(g.hasInsufficientChips()).toBe(false);
	});
});
