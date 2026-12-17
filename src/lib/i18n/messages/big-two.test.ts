/**
 * Big Two table page contract. Later tasks (browser client, Playwright
 * journey) build on the page's locator contract, and the browser smoke is a
 * throwaway, so the surface is asserted as source text — bun cannot render
 * Astro. Mirrors the poker.test.ts approach. Whitespace is normalized because
 * Prettier reflows long attribute lists onto multiple lines.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPPORTED_LOCALES } from '../locale';
import { BIG_TWO_MESSAGES, bigTwoTranslator } from './big-two';
import type { MessageKey } from '../translate';

const projectRoot = join(import.meta.dir, '../../../..');
const src = readFileSync(join(projectRoot, 'src/pages/games/big-two.astro'), 'utf8').replace(
	/\s+/g,
	' ',
);
const hand = src.slice(src.indexOf('id="big-two-hand"'), src.indexOf('<style>'));

describe('big-two table page contract', () => {
	test('carries the session, balance and stake locators', () => {
		expect(src).toContain('id="big-two-root"');
		expect(src).toContain('data-testid="big-two-root"');
		expect(src).toContain('data-user-id={gameSession.clientUserId}');
		expect(src).toContain('data-guest-mode={gameSession.guestModeValue}');
		expect(src).toContain('data-initial-balance={balance}');
		expect(src).toContain('id="chip-balance" data-testid="chip-balance" data-chip-balance');
		expect(src).toContain('id="big-two-stake-readout"');
		expect(src).toContain('data-sound-toggle="big-two"');
		expect(src).toContain(`data-sound-label-on={shell('soundOn')}`);
		expect(src).toContain(`data-sound-label-off={shell('soundOff')}`);
		expect(src).toContain('id="big-two-deal"');
		expect(src).toContain('id="big-two-out-of-chips"');
	});

	test('renders 13 hand card buttons via a loop, each wrapping one span slot', () => {
		expect(hand).toContain('Array.from({ length: 13 }');
		expect(hand.match(/<button type="button" class="big-two-card"/g)?.length).toBe(1);
		expect(hand).toContain(
			'<button type="button" class="big-two-card" data-card-id="" aria-pressed="false" hidden',
		);
		// The slot inside a button must be phrasing content, the lead slots stay default.
		expect(
			src.match(
				/<PaintedCardSlot index={i} size="normal" showPlaceholders={false} detailed as="span" \/>/g,
			)?.length,
		).toBe(1);
		expect(
			src.match(/<PaintedCardSlot index={i} size="normal" showPlaceholders={false} detailed \/>/g)
				?.length,
		).toBe(1);
		expect(src).toContain('[0, 1, 2, 3, 4].map');
	});

	test('exposes rivals, lead, readout, actions, result and recovery hooks', () => {
		expect(src).toContain("{ seat: 1, key: 'rivalShark'");
		expect(src).toContain("{ seat: 2, key: 'rivalManiac'");
		expect(src).toContain("{ seat: 3, key: 'rivalRock'");
		expect(src).toContain('data-seat={rival.seat}');
		expect(src.match(/data-seat-count/g)?.length).toBe(1);
		expect(src.match(/data-seat-pass hidden/g)?.length).toBe(1);
		expect(src.match(/data-active="false"/g)?.length).toBe(1);
		expect(src.match(/rivals\.map/g)?.length).toBe(1);
		expect(src).toContain('id="big-two-lead-author"');
		expect(src).toContain('id="big-two-lead-combo"');
		expect(src).toContain('id="big-two-lead-prompt"');
		expect(src).toContain(
			'id="big-two-readout" data-testid="big-two-readout" class="bt-readout" role="status" aria-live="polite"',
		);
		expect(src).toContain('id="big-two-pass"');
		expect(src).toContain('id="big-two-hint"');
		expect(src).toContain('id="big-two-sort"');
		expect(src).toContain('id="big-two-play"');
		expect(src).toContain('id="big-two-new-hand"');
		expect(src).toContain('id="big-two-result-winner"');
		expect(src).toContain('id="big-two-result-counts"');
		expect(src).toContain('id="big-two-result-delta"');
		expect(src).toContain('id="big-two-result-balance"');
		expect(src).toContain('id="big-two-recovery-host"');
		expect(src).toContain('id="btn-guest-reset"');
		expect(src).toContain('id="btn-guest-reset-caption"');
	});

	test('stays out of the Poker namespace and adds no dead rules button', () => {
		expect(src).not.toContain('poker-room');
		expect(src).not.toContain('data-cabinet-panel');
	});

	test('table UI keys are non-empty in every locale', () => {
		const keys: MessageKey<typeof BIG_TWO_MESSAGES>[] = [
			'pageTitle',
			'suitOrderLabel',
			'suitOrderAria',
			'stakeReadout',
			'maxLoss',
			'outOfChips',
			'readoutIdle',
			'deal',
			'pass',
			'hint',
			'sort',
			'play',
			'newHand',
		];
		for (const locale of SUPPORTED_LOCALES) {
			const branch = BIG_TWO_MESSAGES[locale] as Record<string, string>;
			const t = bigTwoTranslator(locale);
			for (const key of keys) {
				expect(branch[key].length).toBeGreaterThan(0);
				expect(t(key).length).toBeGreaterThan(0);
			}
		}
	});
});
