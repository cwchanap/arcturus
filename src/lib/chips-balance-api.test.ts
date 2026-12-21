import { describe, expect, test } from 'bun:test';
import type { APIRoute } from 'astro';
import type { D1Database } from '@cloudflare/workers-types';
import { createGetHandler } from '../pages/api/chips/balance';
import { createWalletAccountBinding } from './wallet/account-binding';

const AUTH_SECRET = 'test-secret';

function context({
	secret = AUTH_SECRET,
	db = {} as D1Database,
}: {
	secret?: string;
	db?: D1Database | null;
} = {}): Parameters<APIRoute>[0] {
	return {
		locals: {
			user: { id: 'user-1' },
			env: { DB: db, BETTER_AUTH_SECRET: secret },
		},
	} as unknown as Parameters<APIRoute>[0];
}

describe('GET /api/chips/balance', () => {
	test('returns the balance with the authenticated account binding', async () => {
		const response = await createGetHandler({ readBalance: async () => 4321 })(context());

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			balance: 4321,
			accountBinding: createWalletAccountBinding('user-1', AUTH_SECRET),
		});
	});

	test('omits the account binding when the server cannot mint one', async () => {
		const response = await createGetHandler({ readBalance: async () => 4321 })(
			context({ secret: '' }),
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ balance: 4321 });
	});
});
