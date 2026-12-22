import { describe, expect, test } from 'bun:test';
import { ensureSettlementRecoveryControls, presentSettlementRecovery } from './settlement-recovery';

describe('ensureSettlementRecoveryControls', () => {
	test('returns nulls without throwing when document is undefined', () => {
		const originalDocument = globalThis.document;
		// @ts-expect-error -- deliberately remove document to simulate SSR/test env
		delete globalThis.document;
		try {
			const result = ensureSettlementRecoveryControls({ attachTo: null });
			expect(result).toEqual({ container: null, retry: null, reset: null });
		} finally {
			if (originalDocument !== undefined) {
				globalThis.document = originalDocument;
			}
		}
	});
});

describe('presentSettlementRecovery', () => {
	test('a reload-required gate disables recovery actions and shows the reload copy', () => {
		let containerShown = false;
		const retry = { disabled: false } as HTMLButtonElement;
		const reset = { disabled: false } as HTMLButtonElement;
		const container = {
			classList: {
				remove: () => {
					containerShown = true;
				},
			},
		} as unknown as HTMLElement;
		const shown: string[] = [];

		presentSettlementRecovery({
			controls: { container, retry, reset },
			requiresReload: true,
			locale: 'en',
			fallback: 'try again later',
			showMessage: (message) => shown.push(message),
		});

		expect(shown).toEqual([
			'You signed in as a different account in another tab. Reload this page before playing again.',
		]);
		expect(retry.disabled).toBe(true);
		expect(reset.disabled).toBe(true);
		expect(containerShown).toBe(true);
	});
});
