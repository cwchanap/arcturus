/**
 * Fight the Landlord table messages: key parity across the four supported
 * locales (the compiler also enforces it), exhaustive rejection/combo/rule
 * description key maps over the closed engine unions, per-locale amount
 * formatting, card and rival naming, and the rules-sheet topic coverage.
 * Page-source assertions arrive with the rules-drawer task; there is no
 * page yet.
 */

import { describe, expect, test } from 'bun:test';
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
		expect(en('rulesCombosIntro')).toContain('only a higher bomb or the rocket beats a bomb');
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
