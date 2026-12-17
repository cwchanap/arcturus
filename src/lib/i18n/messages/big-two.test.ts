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
import { SUPPORTED_LOCALES, type Locale } from '../locale';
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
		// SSR placeholder contract: nothing is dealt server-side, so the buttons
		// ship identity-less (empty data-card-id, no accessible name) and hidden.
		const cardOpen = hand.match(/<button type="button" class="big-two-card"[^>]*>/)?.[0] ?? '';
		expect(cardOpen).toContain('data-card-id=""');
		expect(cardOpen).toContain('hidden');
		expect(cardOpen).not.toContain('aria-label');
		// The handoff obligation to the browser client is stated in the source.
		expect(hand).toContain('before it removes hidden');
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
		// Turn text rides on CSS, not the hidden attr: Tailwind preflight's
		// layered [hidden] !important would defeat any author reveal.
		expect(src.match(/<p class="bt-seat-turn" data-seat-turn>/g)?.length).toBe(1);
		expect(src).toContain("t('seatToPlay')");
		expect(src).toContain('.bt-seat-turn { display: none;');
		expect(src).toContain(".bt-seat[data-active='true'] [data-seat-turn] { display: block; }");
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

	test('renders a stable reason hook on every stake option', () => {
		// Each stake button sits in its own option container next to a reason
		// span; the reason is a sibling, never inside the disabled button.
		expect(src.match(/class="bt-stake-option"/g)?.length).toBe(1);
		// The reason span renders unconditionally — empty + hidden while
		// affordable, filled + aria-describedby while unaffordable — so a later
		// balance change re-syncs the same element instead of creating it.
		expect(
			src.match(/class="bt-stake-reason" data-stake-reason={stake} hidden={affordable}/g)?.length,
		).toBe(1);
		expect(src).not.toContain('{!affordable && (');
		// Unaffordable only: the aria-describedby reference; the button stays
		// natively disabled.
		expect(src).toContain(
			'aria-describedby={!affordable ? `big-two-stake-reason-${stake}` : undefined}',
		);
		expect(src).toContain('disabled={!affordable}');
		const stakeButton =
			src.match(/<button type="button" class="deco-btn bt-stake"[^>]*>.*?<\/button>/)?.[0] ?? '';
		expect(stakeButton).not.toContain('stakeNeedsChips');
	});

	test('fans cards without shrinking and keeps exposed corner indices legible', () => {
		expect(src).toContain('flex: 0 0 auto');
		expect(src).toContain(
			'.big-two-card + .big-two-card { margin-left: calc(var(--bt-step) - var(--bt-card-w)); }',
		);
		// Faces and corner indices are painted by the shared painted-cards
		// stylesheet (imported after the cabinet CSS, opt-in class on the root);
		// the page only sizes each slot to its hand card so the fan never
		// shrinks and the painted top-left index stays legible in the overlap.
		expect(src).toContain("import '../../styles/painted-cards.css';");
		expect(src).toContain('class="table-cabinet big-two-cabinet painted-cards"');
		expect(src).toContain(
			'.big-two-card :global(.card-slot), .big-two-card :global(.playing-card) { width: 100%; height: 100%; }',
		);
		// The temporary fallback styling is gone; painting lives in
		// painted-cards.css.
		expect(src).not.toContain('.card-corner-top');
		expect(src).not.toContain('bt-lead-cards :global(.playing-card:not(.hidden))');
		// The selection lift rides transform alone: DOM order already paints the
		// right neighbour on top, so a raised card slides up BENEATH it and never
		// covers its neighbour's corner index (a z-index raise would).
		const pressed = src.match(/\.big-two-card\[aria-pressed='true'\] \{[^}]*\}/)?.[0] ?? '';
		expect(pressed).toContain('transform: translateY(-22px)');
		expect(pressed).not.toContain('z-index');
	});

	test('stays out of the Poker namespace', () => {
		expect(src).not.toContain('poker-room');
	});

	test('wires the header rules button to the big-two-rules drawer', () => {
		const button = src.match(
			/<button type="button" class="tc-icon" data-cabinet-panel="big-two-rules"[^>]*>/,
		)?.[0];
		// The CabinetDrawer script wires [data-cabinet-panel] → showModal() and
		// keeps aria-expanded in sync, so the button only needs the hook + ARIA.
		expect(button).toContain('aria-haspopup="dialog"');
		expect(button).toContain('aria-expanded="false"');
		expect(button).toContain(`aria-label={t('rulesLabel')}`);
		expect(button).toContain(`title={t('rulesLabel')}`);
		// The drawer id matches the button's panel and the close label is the
		// shared cabinet message, as on the craps table.
		expect(src).toContain(
			`<CabinetDrawer id="big-two-rules" title={t('rulesTitle')} closeLabel={cabinet('close')}>`,
		);
		// The seven rules blocks render through the localized keys.
		expect(src).toContain(`{t('rulesOpenLead')}`);
		expect(src).toContain(`{t('rulesSuitOrder')}`);
		expect(src).toContain(`{t('rulesCombosIntro')}`);
		expect(src).toContain(`{t('rulesCombosOrder')}`);
		expect(src).toContain(`{t('rulesPassing')}`);
		expect(src).toContain(`{t('rulesScoring')}`);
		expect(src).toContain(`{t('rulesEntry')}`);
		// The eight combo rows pair the shared combo names with drawer-only
		// descriptions, weakest to strongest.
		expect(src.match(/rules[A-Za-z]+Desc/g)?.length).toBe(8);
	});

	test('rules drawer keys are non-empty and placeholder-free in every locale', () => {
		const keys: MessageKey<typeof BIG_TWO_MESSAGES>[] = [
			'rulesLabel',
			'rulesTitle',
			'rulesOpenLead',
			'rulesSuitOrder',
			'rulesCombosIntro',
			'rulesCombosOrder',
			'rulesSingleDesc',
			'rulesPairDesc',
			'rulesTripleDesc',
			'rulesStraightDesc',
			'rulesFlushDesc',
			'rulesFullHouseDesc',
			'rulesFourOfKindDesc',
			'rulesStraightFlushDesc',
			'rulesPassing',
			'rulesScoring',
			'rulesEntry',
		];
		for (const locale of SUPPORTED_LOCALES) {
			const branch = BIG_TWO_MESSAGES[locale] as Record<string, string>;
			const t = bigTwoTranslator(locale);
			for (const key of keys) {
				expect(branch[key].length).toBeGreaterThan(0);
				// Single-line drawer strings; no {token} placeholder is left unresolved.
				expect(t(key)).toMatch(/^[^\n]+$/);
				expect(t(key)).not.toMatch(/\{[a-zA-Z]+\}/);
			}
			// The Critical fix: no locale may again claim a response needs the
			// lead's category — the engine only requires the same card count.
			const bannedSameCategoryWording: Record<Locale, string> = {
				en: 'same category',
				'zh-Hant': '牌型相同',
				'zh-Hans': '牌型相同',
				ja: '同じ役',
			};
			expect(t('rulesCombosIntro')).not.toContain(bannedSameCategoryWording[locale]);
		}
		// The response rule states the engine truth: same card count, higher
		// rank/suit for small plays, and a stronger five-card category wins.
		const en = bigTwoTranslator('en');
		expect(en('rulesCombosIntro')).toContain('same number of cards');
		expect(en('rulesCombosIntro')).toContain('higher rank');
		expect(en('rulesCombosIntro')).toContain('flush beats a straight');
		expect(en('rulesCombosOrder')).toContain('weakest');
		// The engine facts the drawer must state, in the English authoring copy:
		// suit order glyphs, the three scoring multipliers and the 39× entry rule.
		expect(en('rulesSuitOrder')).toContain('♦ ‹ ♣ ‹ ♥ ‹ ♠');
		expect(en('rulesScoring')).toContain('×1');
		expect(en('rulesScoring')).toContain('×2');
		expect(en('rulesScoring')).toContain('×3');
		expect(en('rulesEntry')).toContain('39');
	});

	test('table UI keys are non-empty in every locale', () => {
		const keys: MessageKey<typeof BIG_TWO_MESSAGES>[] = [
			'pageTitle',
			'suitOrderLabel',
			'suitOrderAria',
			'stakeReadout',
			'stakeNeedsChips',
			'seatToPlay',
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
