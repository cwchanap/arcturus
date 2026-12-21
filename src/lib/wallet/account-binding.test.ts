import { describe, expect, test } from 'bun:test';
import { createWalletAccountBinding } from './account-binding';

describe('createWalletAccountBinding', () => {
	test('derives a stable opaque account binding without exposing the user id', () => {
		const binding = createWalletAccountBinding('user-1', 'test-secret');

		expect(binding).toBe('4036920f58f6c0068ba02e9b063c221e31cbb2c8dcdb228fb87da2a7bbcd45f9');
		expect(binding).not.toContain('user-1');
	});

	test('changes with the account and with the server secret', () => {
		const binding = createWalletAccountBinding('user-1', 'test-secret');

		expect(createWalletAccountBinding('user-2', 'test-secret')).not.toBe(binding);
		expect(createWalletAccountBinding('user-1', 'other-secret')).not.toBe(binding);
	});
});
