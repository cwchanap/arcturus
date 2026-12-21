import { describe, expect, test } from 'bun:test';
import { GAME_TYPES } from './game-stats/constants';
import type { PlayerStatisticsDashboard } from './game-stats/player-statistics-types';
import { parsePlayerStatisticsDashboard } from './profile-statistics-payload';

function createDashboard(): PlayerStatisticsDashboard {
	return {
		summary: {
			totalHands: 4,
			totalWins: 3,
			totalLosses: 1,
			overallWinRate: 75,
			totalNetProfit: 50,
			mostPlayedGame: 'blackjack',
		},
		games: GAME_TYPES.map((gameType, index) => ({
			gameType,
			totalWins: index === 0 ? 3 : 0,
			totalLosses: index === 0 ? 1 : 0,
			handsPlayed: index === 0 ? 4 : 0,
			winRate: index === 0 ? 75 : 0,
			netProfit: index === 0 ? 50 : 0,
			biggestWin: index === 0 ? 50 : 0,
			winsRank: index === 0 ? 1 : null,
		})),
	};
}

function cloneDashboard(): PlayerStatisticsDashboard {
	return structuredClone(createDashboard());
}

describe('parsePlayerStatisticsDashboard', () => {
	test('accepts the canonical payload without recomputing its aggregate values', () => {
		const dashboard = cloneDashboard();
		dashboard.summary = {
			...dashboard.summary,
			totalHands: 999,
			totalWins: 998,
			totalLosses: 997,
			overallWinRate: 12.5,
			totalNetProfit: -123,
			mostPlayedGame: 'keno',
		};

		expect(parsePlayerStatisticsDashboard(dashboard)).toEqual(dashboard);
	});

	test('drops games from a newer server catalog instead of rejecting the dashboard', () => {
		const dashboard = cloneDashboard();
		dashboard.games.push({
			gameType: 'war' as never,
			totalWins: 2,
			totalLosses: 1,
			handsPlayed: 3,
			winRate: 66.67,
			netProfit: 10,
			biggestWin: 10,
			winsRank: 1,
		});

		const parsed = parsePlayerStatisticsDashboard(dashboard);

		expect(parsed.games.map((game) => game.gameType)).toEqual([...GAME_TYPES]);
	});

	test('clears an unknown most-played reference while keeping recognized games', () => {
		const dashboard = cloneDashboard();
		dashboard.games.push({
			gameType: 'war' as never,
			totalWins: 2,
			totalLosses: 1,
			handsPlayed: 3,
			winRate: 66.67,
			netProfit: 10,
			biggestWin: 10,
			winsRank: 1,
		});
		dashboard.summary.mostPlayedGame = 'war' as never;

		const parsed = parsePlayerStatisticsDashboard(dashboard);

		expect(parsed.games.map((game) => game.gameType)).toEqual([...GAME_TYPES]);
		expect(parsed.summary.mostPlayedGame).toBeNull();
	});

	test('rejects duplicate recognized games', () => {
		const duplicate = cloneDashboard();
		duplicate.games[1] = { ...duplicate.games[1], gameType: 'blackjack' };

		expect(() => parsePlayerStatisticsDashboard(duplicate)).toThrow();
	});

	test('accepts a response missing games an older server does not know', () => {
		const dashboard = cloneDashboard();
		dashboard.games.pop();

		const parsed = parsePlayerStatisticsDashboard(dashboard);

		expect(parsed.games).toHaveLength(GAME_TYPES.length - 1);
		expect(parsed.games.some((game) => game.gameType === 'fight-the-landlord')).toBe(false);
	});

	test('accepts any game order the server emits', () => {
		const reordered = cloneDashboard();
		[reordered.games[0], reordered.games[1]] = [reordered.games[1], reordered.games[0]];

		const parsed = parsePlayerStatisticsDashboard(reordered);

		expect(parsed.games[0].gameType).toBe('baccarat');
	});

	test('still rejects malformed entries for recognized games', () => {
		const malformed = cloneDashboard();
		malformed.games[0] = { ...malformed.games[0], handsPlayed: '4' as never };

		expect(() => parsePlayerStatisticsDashboard(malformed)).toThrow();
	});

	test('rejects negative, fractional, and unsafe integer counts', () => {
		const negative = cloneDashboard();
		negative.games[0].handsPlayed = -1;

		const fractional = cloneDashboard();
		fractional.summary.totalWins = 1.5;

		const unsafe = cloneDashboard();
		unsafe.games[0].totalLosses = Number.MAX_SAFE_INTEGER + 1;

		for (const invalid of [negative, fractional, unsafe]) {
			expect(() => parsePlayerStatisticsDashboard(invalid)).toThrow();
		}
	});

	test('rejects percentages outside the inclusive 0-to-100 range', () => {
		const belowRange = cloneDashboard();
		belowRange.games[0].winRate = -0.01;

		const aboveRange = cloneDashboard();
		aboveRange.summary.overallWinRate = 100.01;

		for (const invalid of [belowRange, aboveRange]) {
			expect(() => parsePlayerStatisticsDashboard(invalid)).toThrow();
		}
	});

	test('rejects non-positive ranks and ranks assigned to zero-hand games', () => {
		const nonPositiveRank = cloneDashboard();
		nonPositiveRank.games[0].winsRank = 0;

		const zeroHandRank = cloneDashboard();
		zeroHandRank.games[1].winsRank = 2;

		for (const invalid of [nonPositiveRank, zeroHandRank]) {
			expect(() => parsePlayerStatisticsDashboard(invalid)).toThrow();
		}
	});
});
