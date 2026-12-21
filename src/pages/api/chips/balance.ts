import type { APIRoute } from 'astro';
import type { D1Database } from '@cloudflare/workers-types';
import { createDb } from '../../../lib/db';
import { user } from '../../../db/schema';
import { eq } from 'drizzle-orm';
import { createWalletAccountBinding } from '../../../lib/wallet/account-binding';

async function readChipBalance(dbBinding: D1Database, userId: string): Promise<number | null> {
	const db = createDb(dbBinding);
	const [userRow] = await db
		.select({ chipBalance: user.chipBalance })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return userRow ? userRow.chipBalance : null;
}

type ReadChipBalance = typeof readChipBalance;

export function createGetHandler({
	readBalance = readChipBalance,
}: {
	readBalance?: ReadChipBalance;
} = {}): APIRoute {
	return async ({ locals }) => {
		if (!locals.user) {
			return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' },
			});
		}

		const dbBinding = locals.env?.DB;
		if (!dbBinding) {
			return new Response(JSON.stringify({ error: 'DATABASE_UNAVAILABLE' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}

		const balance = await readBalance(dbBinding, locals.user.id);
		if (balance === null) {
			return new Response(JSON.stringify({ error: 'USER_NOT_FOUND' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' },
			});
		}

		const secret = locals.env?.BETTER_AUTH_SECRET;
		const accountBinding = secret ? createWalletAccountBinding(locals.user.id, secret) : null;
		return new Response(
			JSON.stringify({
				balance: Math.trunc(balance),
				...(accountBinding ? { accountBinding } : {}),
			}),
			{
				headers: { 'Content-Type': 'application/json' },
			},
		);
	};
}

export const GET: APIRoute = createGetHandler();
