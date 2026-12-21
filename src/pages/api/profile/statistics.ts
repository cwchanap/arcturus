import type { APIRoute } from 'astro';
import { createDb } from '../../../lib/db';
import { getPlayerStatisticsDashboard } from '../../../lib/game-stats/player-statistics';
import { GAME_TYPES } from '../../../lib/game-stats/constants';
import type { GameType } from '../../../lib/game-stats/types';

// Clients compiled before catalog negotiation expect exactly these games.
export const PRE_NEGOTIATION_PROFILE_GAME_TYPES: readonly GameType[] = [
	'blackjack',
	'baccarat',
	'craps',
	'poker',
	'slots',
	'roulette',
	'keno',
	'video-poker',
	'sic-bo',
	'three-card-showdown',
	'pai-gow-poker',
	'big-two',
];

function resolveStatisticsCatalog(url: URL): readonly GameType[] {
	if (!url.searchParams.has('games')) return PRE_NEGOTIATION_PROFILE_GAME_TYPES;
	const requested = new Set(
		(url.searchParams.get('games') ?? '')
			.split(',')
			.map((game) => game.trim())
			.filter(Boolean),
	);
	return GAME_TYPES.filter((gameType) => requested.has(gameType));
}

export interface StatisticsRouteDependencies {
	createDb: typeof createDb;
	getPlayerStatisticsDashboard: typeof getPlayerStatisticsDashboard;
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set('content-type', 'application/json');
	headers.set('cache-control', 'private, no-store');
	return new Response(JSON.stringify(body), { ...init, headers });
}

export function createStatisticsGetHandler(
	overrides: Partial<StatisticsRouteDependencies> = {},
): APIRoute {
	const dependencies: StatisticsRouteDependencies = {
		createDb,
		getPlayerStatisticsDashboard,
		...overrides,
	};

	return async ({ locals, url }) => {
		if (!locals.session) return jsonResponse({ error: 'Unauthorized' }, { status: 401 });

		const binding = locals.env?.DB ?? null;
		if (!binding) {
			return jsonResponse({ error: 'Unable to load player statistics' }, { status: 500 });
		}

		try {
			const dashboard = await dependencies.getPlayerStatisticsDashboard(
				dependencies.createDb(binding),
				locals.session.user.id,
				resolveStatisticsCatalog(url),
			);
			return jsonResponse(dashboard);
		} catch (error) {
			console.error('[PLAYER_STATISTICS] API load failed', error);
			return jsonResponse({ error: 'Unable to load player statistics' }, { status: 500 });
		}
	};
}

export const GET = createStatisticsGetHandler();
