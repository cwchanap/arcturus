import { z } from 'zod';
import { GAME_TYPES } from './game-stats/constants';
import type { PlayerStatisticsDashboard } from './game-stats/player-statistics-types';

const safeInteger = z.number().refine(Number.isSafeInteger, 'Expected a safe integer');
const nonNegativeSafeInteger = safeInteger.refine((value) => value >= 0, 'Expected >= 0');
const percentage = z.number().finite().min(0).max(100);
const gameType = z.enum(GAME_TYPES);

const summarySchema = z
	.object({
		totalHands: nonNegativeSafeInteger,
		totalWins: nonNegativeSafeInteger,
		totalLosses: nonNegativeSafeInteger,
		overallWinRate: percentage,
		totalNetProfit: safeInteger,
		mostPlayedGame: gameType.nullable(),
	})
	.strict();

const gameSchema = z
	.object({
		gameType,
		totalWins: nonNegativeSafeInteger,
		totalLosses: nonNegativeSafeInteger,
		handsPlayed: nonNegativeSafeInteger,
		winRate: percentage,
		netProfit: safeInteger,
		biggestWin: nonNegativeSafeInteger,
		winsRank: safeInteger.refine((value) => value > 0).nullable(),
	})
	.strict();

const dashboardSchema = z
	.object({ summary: summarySchema, games: z.array(gameSchema) })
	.strict()
	.superRefine((dashboard, context) => {
		const seenGameTypes = new Set<string>();
		for (const game of dashboard.games) {
			if (seenGameTypes.has(game.gameType)) {
				context.addIssue({ code: 'custom', message: 'Games must be unique' });
			}
			seenGameTypes.add(game.gameType);
			if (game.handsPlayed === 0 && game.winsRank !== null) {
				context.addIssue({ code: 'custom', message: 'Zero-hand games must be unranked' });
			}
		}
	});

const knownGameTypes = new Set<string>(GAME_TYPES);

// Mixed-version deployments serve a catalog the bundle may not know (newer
// server) or may partially know (rolled-back server). Unknown entries are
// dropped and missing entries tolerated so one catalog diff never blanks the
// whole dashboard; malformed entries for recognized games still fail closed.
function dropUnknownGames(value: unknown): unknown {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
	const input = value as Record<string, unknown>;
	if (!Array.isArray(input.games)) return value;
	const result: Record<string, unknown> = {
		...input,
		games: input.games.filter((game) => {
			if (!game || typeof game !== 'object') return true;
			const gameType = (game as { gameType?: unknown }).gameType;
			return typeof gameType !== 'string' || knownGameTypes.has(gameType);
		}),
	};

	// A summary reference to a dropped newer game cannot be represented in
	// this bundle's closed union. Clear it instead of rejecting recognized
	// statistics; malformed non-string values still fail strict validation.
	const summary = input.summary;
	if (summary && typeof summary === 'object' && !Array.isArray(summary)) {
		const summaryInput = summary as Record<string, unknown>;
		const mostPlayedGame = summaryInput.mostPlayedGame;
		if (typeof mostPlayedGame === 'string' && !knownGameTypes.has(mostPlayedGame)) {
			result.summary = { ...summaryInput, mostPlayedGame: null };
		}
	}
	return result;
}

export function parsePlayerStatisticsDashboard(value: unknown): PlayerStatisticsDashboard {
	return dashboardSchema.parse(dropUnknownGames(value)) as PlayerStatisticsDashboard;
}
