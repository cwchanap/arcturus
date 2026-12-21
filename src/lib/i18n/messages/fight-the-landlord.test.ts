/**
 * Fight the Landlord table messages: key parity across the four supported
 * locales (the compiler also enforces it), exhaustive rejection/combo/rule
 * description key maps over the closed engine unions, per-locale amount
 * formatting, card and rival naming, the rules-sheet topic coverage, and
 * the table-page source contract for the rules drawer (mirrors the Big
 * Two approach: bun cannot render Astro, so the page is read as source
 * text with normalized whitespace).
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Card } from '../../cards';
import type { LandlordComboCategory, LandlordRejection } from '../../fight-the-landlord/types';
import { formatWholeNumber } from '../../formatting';
import { SUPPORTED_LOCALES, type Locale } from '../locale';
import type { MessageKey } from '../translate';
import { formatChips } from './common';
import {
	LANDLORD_CATEGORY_KEYS,
	LANDLORD_MESSAGES,
	LANDLORD_REJECTION_KEYS,
	LANDLORD_RULE_DESC_KEYS,
	formatLandlordNet,
	getLandlordCardName,
	getLandlordRivalName,
	landlordTranslator,
} from './fight-the-landlord';

const ALL_REJECTIONS: readonly LandlordRejection[] = [
	'not-your-turn',
	'hand-over',
	'cannot-pass-on-lead',
	'does-not-beat',
	'deal-over',
	'wrong-phase',
	'invalid-action',
	'invalid-bid',
	'invalid-selection',
	'invalid-combo',
];

const ALL_CATEGORIES: readonly LandlordComboCategory[] = [
	'single',
	'pair',
	'triple',
	'triple-single',
	'triple-pair',
	'straight',
	'pair-run',
	'airplane',
	'airplane-singles',
	'airplane-pairs',
	'four-two-singles',
	'four-two-pairs',
	'bomb',
	'rocket',
];

const sortKeys = (keys: readonly string[]): string[] => [...keys].sort();

describe('landlord message catalog', () => {
	test('every locale branch carries exactly the English key set', () => {
		const enKeys = sortKeys(Object.keys(LANDLORD_MESSAGES.en));
		expect(enKeys.length).toBeGreaterThan(0);
		for (const locale of SUPPORTED_LOCALES) {
			expect(sortKeys(Object.keys(LANDLORD_MESSAGES[locale]))).toEqual(enKeys);
		}
	});

	test('rejection keys are exhaustive over LandlordRejection and resolve per locale', () => {
		expect(sortKeys(Object.keys(LANDLORD_REJECTION_KEYS))).toEqual(sortKeys(ALL_REJECTIONS));
		for (const locale of SUPPORTED_LOCALES) {
			const t = landlordTranslator(locale);
			for (const key of Object.values(LANDLORD_REJECTION_KEYS)) {
				expect(t(key).length).toBeGreaterThan(0);
			}
		}
	});

	test('combo name keys are exhaustive over LandlordComboCategory and resolve per locale', () => {
		expect(sortKeys(Object.keys(LANDLORD_CATEGORY_KEYS))).toEqual(sortKeys(ALL_CATEGORIES));
		for (const locale of SUPPORTED_LOCALES) {
			const t = landlordTranslator(locale);
			for (const key of Object.values(LANDLORD_CATEGORY_KEYS)) {
				expect(t(key).length).toBeGreaterThan(0);
			}
		}
	});

	test('rule description keys are exhaustive (R6) and non-empty in every locale', () => {
		expect(sortKeys(Object.keys(LANDLORD_RULE_DESC_KEYS))).toEqual(sortKeys(ALL_CATEGORIES));
		for (const locale of SUPPORTED_LOCALES) {
			const t = landlordTranslator(locale);
			for (const key of Object.values(LANDLORD_RULE_DESC_KEYS)) {
				expect(t(key).length).toBeGreaterThan(0);
				// Single-line drawer strings; no {token} placeholder left unresolved.
				expect(t(key)).toMatch(/^[^\n]+$/);
				expect(t(key)).not.toMatch(/\{[a-zA-Z]+\}/);
			}
		}
	});

	test('rules sheet covers the six topics in every locale', () => {
		const topicKeys: MessageKey<typeof LANDLORD_MESSAGES>[] = [
			'rulesLabel',
			'rulesTitle',
			'rulesBidding',
			'rulesCombosIntro',
			'rulesCombosOrder',
			'rulesPassing',
			'rulesSpring',
			'rulesScoring',
			'rulesEntry',
		];
		for (const locale of SUPPORTED_LOCALES) {
			const branch = LANDLORD_MESSAGES[locale] as Record<string, string>;
			for (const key of topicKeys) {
				expect(branch[key].length).toBeGreaterThan(0);
			}
		}
		// English authoring copy carries the engine facts: the ×32 cap, the
		// 64 × base requirement, the bomb/rocket ranking and the spring double.
		const en = landlordTranslator('en');
		expect(en('rulesTitle')).toBe('Fight the Landlord rules');
		expect(en('rulesScoring')).toContain('×32');
		expect(en('rulesScoring')).toContain('2 × base × m');
		expect(en('rulesEntry')).toContain('64');
		// Bomb-vs-rocket ranking matches the engine (rules.ts beats(): a bomb
		// never beats the rocket — only the rocket beats everything).
		expect(en('rulesCombosIntro')).toContain('A bomb beats any ordinary combination');
		expect(en('rulesCombosIntro')).toContain('a higher bomb beats a lower bomb');
		expect(en('rulesCombosIntro')).toContain(
			'the rocket (both jokers) beats everything, including any bomb',
		);
		expect(en('rulesCombosIntro')).not.toContain('beats every non-bomb play');
		expect(en('rulesBombDesc')).toBe(
			'Four cards of one rank — beats any ordinary combination; a higher bomb beats a lower bomb.',
		);
		expect(en('rulesRocketDesc')).toContain('beats everything, including any bomb');
		expect(en('rulesSpring')).toContain('Spring');
		expect(en('rulesSpring')).toContain('Anti-spring');
		// Fix round 1: the wording matches the engine — accepted plays, not
		// cards; no strength order between ordinary categories; bombs double m.
		expect(en('rulesSpring')).toContain('never made a play');
		expect(en('rulesSpring')).toContain('only one play (the opening lead)');
		expect(en('rulesSpring')).not.toContain('opening card');
		expect(en('rulesCombosOrder')).not.toContain('weakest to strongest');
		expect(en('rulesCombosOrder')).toContain('reference list');
		expect(en('rulesCombosOrder')).toContain('only bombs and the rocket');
		expect(en('rulesScoring')).toContain('doubles for each bomb or rocket');
		expect(en('rulesScoring')).toContain('2 × 32 × base');
		// Locale parity on the corrected facts: no locale's bomb description
		// still promises a win over non-bomb plays (the rocket is one).
		for (const locale of SUPPORTED_LOCALES) {
			const branch = LANDLORD_MESSAGES[locale] as Record<string, string>;
			expect(branch.rulesBombDesc).not.toMatch(/非炸彈|非炸弹|ボム以外|non-bomb/);
		}
	});

	test('table UI keys are non-empty in every locale', () => {
		const keys: MessageKey<typeof LANDLORD_MESSAGES>[] = [
			'pageTitle',
			'backToGames',
			'stakeBoard',
			'stakeReadout',
			'stakeNeedsChips',
			'maxLoss',
			'outOfChips',
			'readoutIdle',
			'deal',
			'pass',
			'hint',
			'play',
			'newHand',
			'biddingCaption',
			'bubbleBid',
			'currentTrick',
			'yourHand',
			'seatToPlay',
			'you',
			'kittyLabel',
			'kittyHidden',
			'kittyRevealed',
			'badgeLandlord',
			'badgeFarmer',
			'multiplierBidding',
			'multiplierLandlord',
			'multiplierFarmer',
			'multiplierCappedPrefix',
			'readoutYourTurnBid',
			'readoutYourTurn',
			'readoutYourTurnLead',
			'readoutRivalTurn',
			'readoutRocketBeatsBomb',
			'readoutAllPassed',
			'readoutHandOver',
			'readoutHintPick',
			'readoutHintPass',
			'leadPromptYou',
			'leadPromptRival',
			'resultLandlordWin',
			'resultFarmersWin',
			'resultYouWin',
			'resultYouLose',
			'resultCountEntry',
			'retrySettlement',
			'resetRound',
			'settlementFailed',
			'retryingSettlement',
			'settlementRetryFailed',
			'balanceRefreshFailed',
		];
		for (const locale of SUPPORTED_LOCALES) {
			const t = landlordTranslator(locale);
			for (const key of keys) {
				expect(t(key).length).toBeGreaterThan(0);
			}
		}
	});

	test('multiplier captions and bidding caption match the spec wording', () => {
		const en = landlordTranslator('en');
		expect(en('biddingCaption')).toBe(
			'Highest bid becomes Landlord and takes the kitty · bid 3 ends bidding',
		);
		expect(en('multiplierBidding')).toBe('bid × bombs · the Landlord pays or collects double');
		expect(en('multiplierLandlord')).toBe(
			'bid × bombs × Landlord (pays or collects from both Farmers)',
		);
		expect(en('multiplierFarmer')).toBe('bid × bombs (you pay or collect from the Landlord)');
		expect(en('multiplierCappedPrefix')).toBe('Hand capped at ×32');
	});

	test('amounts format per locale', () => {
		expect(formatLandlordNet('en', 145)).toBe('+145 chips');
		expect(formatLandlordNet('en', -39)).toBe('−39 chips');
		expect(formatLandlordNet('en', 0)).toBe('0 chips');
		expect(formatLandlordNet('en', 1)).toBe('+1 chip');
		expect(formatLandlordNet('zh-Hant', 145)).toBe('+145 籌碼');
		expect(formatLandlordNet('zh-Hans', -64)).toBe('−64 筹码');
		// Grouping follows the locale's number format.
		expect(formatLandlordNet('ja', 12345)).toBe('+12,345 チップ');
		// Interpolated stake amounts use the same chip phrase.
		const en = landlordTranslator('en');
		expect(en('stakeNeedsChips', { amount: formatChips(320, 'en') })).toBe('Requires 320 chips');
		expect(en('stakeReadout', { stake: formatWholeNumber(5, 'en') })).toBe('5 / point');
	});

	test('card names localize ranks and suits and distinguish the two jokers', () => {
		const seven: Card = { rank: 7, suit: 'hearts' };
		const ace: Card = { rank: 14, suit: 'spades' };
		expect(getLandlordCardName('en', seven)).toBe('7 of Hearts');
		expect(getLandlordCardName('en', ace)).toBe('Ace of Spades');
		expect(getLandlordCardName('en', { joker: 'red' })).toBe('Red Joker');
		expect(getLandlordCardName('en', { joker: 'black' })).toBe('Black Joker');
		expect(getLandlordCardName('zh-Hant', seven)).toBe('紅心7');
		expect(getLandlordCardName('zh-Hans', seven)).toBe('红心7');
		expect(getLandlordCardName('ja', seven)).toBe('ハートの7');
		expect(getLandlordCardName('zh-Hant', { joker: 'red' })).toBe('紅色鬼牌');
		expect(getLandlordCardName('zh-Hant', { joker: 'black' })).toBe('黑色鬼牌');
		expect(getLandlordCardName('ja', { joker: 'black' })).toBe('黒のジョーカー');
	});

	test('rival names reuse the Poker translator (Shark and Maniac only)', () => {
		expect(getLandlordRivalName('en', 'rivalShark')).toBe('Shark');
		expect(getLandlordRivalName('en', 'rivalManiac')).toBe('Maniac');
		expect(getLandlordRivalName('zh-Hant', 'rivalShark')).toBe('鯊魚');
		expect(getLandlordRivalName('zh-Hans', 'rivalManiac')).toBe('疯子');
		expect(getLandlordRivalName('ja', 'rivalManiac')).toBe('マニアック');
	});
});

describe('fight-the-landlord table page contract', () => {
	const projectRoot = join(import.meta.dir, '../../../..');
	const pageSrc = readFileSync(
		join(projectRoot, 'src/pages/games/fight-the-landlord.astro'),
		'utf8',
	).replace(/\s+/g, ' ');

	test('wires the header rules button to the fight-the-landlord-rules drawer', () => {
		// CabinetDrawer silently skips a panel id that does not match, so this
		// source contract is the only guard against a dead "?" button.
		const button = pageSrc.match(
			/<button type="button" class="tc-icon" data-cabinet-panel="fight-the-landlord-rules"[^>]*>/,
		)?.[0];
		// The CabinetDrawer script wires [data-cabinet-panel] → showModal() and
		// keeps aria-expanded in sync, so the button only needs the hook + ARIA.
		expect(button).toContain('aria-haspopup="dialog"');
		expect(button).toContain('aria-expanded="false"');
		expect(button).toContain(`aria-label={t('rulesLabel')}`);
		expect(button).toContain(`title={t('rulesLabel')}`);
		// The drawer id matches the button's panel; the title and close label
		// are the shared rules/cabinet messages, as on the Big Two table.
		const drawerOpen = pageSrc.match(/<CabinetDrawer id="fight-the-landlord-rules"[^>]*>/);
		expect(drawerOpen?.[0]).toContain(`title={t('rulesTitle')}`);
		expect(drawerOpen?.[0]).toContain(`closeLabel={cabinet('close')}`);
		// Every rules topic renders through its localized key: bidding, roles
		// and the kitty; passing and leading; spring and anti-spring; scoring
		// and the 64 × base entry rule.
		expect(pageSrc).toContain(`{t('rulesBidding')}`);
		expect(pageSrc).toContain(`{t('rulesCombosIntro')}`);
		expect(pageSrc).toContain(`{t('rulesCombosOrder')}`);
		expect(pageSrc).toContain(`{t('rulesPassing')}`);
		expect(pageSrc).toContain(`{t('rulesSpring')}`);
		expect(pageSrc).toContain(`{t('rulesScoring')}`);
		expect(pageSrc).toContain(`{t('rulesEntry')}`);
		// The combo list derives from the shared exhaustive description map —
		// no literal row list in the page to drift — so "all 14 descriptions
		// render" holds by construction: the map carries exactly the 14
		// categories in every locale and the drawer block maps over the rows
		// derived from it, rendering each one through the translator.
		expect(pageSrc).toContain('const comboRules = Object.entries(LANDLORD_RULE_DESC_KEYS)');
		expect(pageSrc).not.toMatch(/descKey: '/);
		expect(Object.entries(LANDLORD_RULE_DESC_KEYS)).toHaveLength(14);
		expect(sortKeys(Object.keys(LANDLORD_RULE_DESC_KEYS))).toEqual(sortKeys(ALL_CATEGORIES));
		for (const locale of SUPPORTED_LOCALES) {
			const translate = landlordTranslator(locale);
			for (const descKey of Object.values(LANDLORD_RULE_DESC_KEYS)) {
				expect(translate(descKey).length).toBeGreaterThan(0);
			}
		}
		// Inside the drawer block itself: the rows iterate through .map() with
		// each category name from the shared category map and every description
		// rendered through the translator with its key.
		const drawerClose = pageSrc.indexOf('</CabinetDrawer>', drawerOpen!.index);
		expect(drawerClose).toBeGreaterThan(drawerOpen!.index!);
		const drawerBlock = pageSrc.slice(drawerOpen!.index, drawerClose);
		expect(drawerBlock).toContain('comboRules.map((row) =>');
		expect(drawerBlock).toContain('LANDLORD_CATEGORY_KEYS[row.category]');
		expect(drawerBlock).toContain('{t(row.descKey)}');
	});
});
