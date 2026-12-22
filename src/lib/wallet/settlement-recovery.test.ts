import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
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
		const win = new Window();
		const retry = { disabled: false } as HTMLButtonElement;
		const reset = { disabled: false } as HTMLButtonElement;
		const container = win.document.createElement('div') as unknown as HTMLElement;
		container.className = 'hidden';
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
		expect(container.classList.contains('hidden')).toBe(false);
		win.close();
	});

	test('does not duplicate the live status copy in the container by default', () => {
		const win = new Window();
		const container = win.document.createElement('div') as unknown as HTMLElement;

		presentSettlementRecovery({
			controls: { container, retry: null, reset: null },
			requiresReload: false,
			locale: 'en',
			fallback: 'settlement failed',
			showMessage: () => {},
		});

		expect(container.querySelector('[data-settlement-recovery-message]')).toBeNull();
		win.close();
	});

	test('writes the active recovery copy into the container when persistence is opted in', () => {
		const win = new Window();
		const container = win.document.createElement('div') as unknown as HTMLElement;
		const shown: string[] = [];

		presentSettlementRecovery({
			controls: { container, retry: null, reset: null },
			requiresReload: false,
			locale: 'en',
			fallback: 'settlement failed',
			persistMessage: true,
			showMessage: (message) => shown.push(message),
		});

		expect(shown).toEqual(['settlement failed']);
		expect(container.querySelector('[data-settlement-recovery-message]')?.textContent).toBe(
			'settlement failed',
		);
		win.close();
	});

	test('reuses an existing recovery paragraph instead of duplicating it', () => {
		const win = new Window();
		const container = win.document.createElement('div') as unknown as HTMLElement;
		container.innerHTML = '<p>Settlement needs attention</p><button>Retry</button>';
		const paragraph = container.querySelector('p');

		presentSettlementRecovery({
			controls: { container, retry: null, reset: null },
			requiresReload: false,
			locale: 'en',
			fallback: 'settlement failed',
			persistMessage: true,
			showMessage: () => {},
		});

		expect(container.querySelectorAll('p')).toHaveLength(1);
		expect(paragraph?.textContent).toBe('settlement failed');
		expect(paragraph?.getAttribute('data-settlement-recovery-message')).toBe('');
		win.close();
	});
});
