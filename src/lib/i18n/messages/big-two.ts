/**
 * Big Two presentation messages. This catalog currently covers the rejection
 * reasons (keyed by the closed `BigTwoRejection` union) and the combo
 * category display names (keyed by the closed `BigTwoComboCategory` union),
 * plus the three shared Poker rival names re-exposed through
 * `pokerTranslator()`. Page/table UI keys arrive with the page and client
 * tasks; keep new keys grouped and use `{token}` placeholders for amounts.
 */

import type { BigTwoComboCategory, BigTwoRejection } from '../../big-two/types';
import type { Locale } from '../locale';
import { createTranslator, defineMessages, type MessageKey } from '../translate';
import { pokerTranslator } from './poker';

export const BIG_TWO_MESSAGES = defineMessages({
	en: {
		rejectNotYourTurn: 'It is not your turn.',
		rejectHandOver: 'This hand is already over.',
		rejectCannotPassOnLead: 'You hold the lead — you cannot pass.',
		rejectDoesNotBeat: 'That play does not beat the current trick.',
		rejectInvalidSelection: 'Invalid card selection.',
		rejectInvalidCombo: 'That card combination is not a legal Big Two combo.',
		rejectOpeningCardRequired: 'The first play of the hand must include the 3♦.',
		comboSingle: 'Single',
		comboPair: 'Pair',
		comboTriple: 'Triple',
		comboStraight: 'Straight',
		comboFlush: 'Flush',
		comboFullHouse: 'Full House',
		comboFourOfKind: 'Four of a Kind',
		comboStraightFlush: 'Straight Flush',
	},
	'zh-Hant': {
		rejectNotYourTurn: '還沒到你的回合。',
		rejectHandOver: '本局已結束。',
		rejectCannotPassOnLead: '你目前是領出者，不能過牌。',
		rejectDoesNotBeat: '這組牌蓋不過目前的牌。',
		rejectInvalidSelection: '選牌無效。',
		rejectInvalidCombo: '這組牌不是合法的鋤大D組合。',
		rejectOpeningCardRequired: '首出必須包含方塊三。',
		comboSingle: '單張',
		comboPair: '一對',
		comboTriple: '三條',
		comboStraight: '順子',
		comboFlush: '同花',
		comboFullHouse: '葫蘆',
		comboFourOfKind: '鐵支',
		comboStraightFlush: '同花順',
	},
	'zh-Hans': {
		rejectNotYourTurn: '还没到你的回合。',
		rejectHandOver: '本局已结束。',
		rejectCannotPassOnLead: '你目前是领出者，不能过牌。',
		rejectDoesNotBeat: '这组牌盖不过目前的牌。',
		rejectInvalidSelection: '选牌无效。',
		rejectInvalidCombo: '这组牌不是合法的锄大地组合。',
		rejectOpeningCardRequired: '首出必须包含方块三。',
		comboSingle: '单张',
		comboPair: '一对',
		comboTriple: '三条',
		comboStraight: '顺子',
		comboFlush: '同花',
		comboFullHouse: '葫芦',
		comboFourOfKind: '铁支',
		comboStraightFlush: '同花顺',
	},
	ja: {
		rejectNotYourTurn: 'まだあなたの番ではありません。',
		rejectHandOver: 'この局はすでに終了しています。',
		rejectCannotPassOnLead: 'リード中はパスできません。',
		rejectDoesNotBeat: 'その組み合わせでは現在のリードを超えられません。',
		rejectInvalidSelection: 'カードの選択が無効です。',
		rejectInvalidCombo: 'その組み合わせはビッグツーの有効な役ではありません。',
		rejectOpeningCardRequired: '最初の出し札にはダイヤの3を含める必要があります。',
		comboSingle: 'シングル',
		comboPair: 'ペア',
		comboTriple: 'トリプル',
		comboStraight: 'ストレート',
		comboFlush: 'フラッシュ',
		comboFullHouse: 'フルハウス',
		comboFourOfKind: 'フォーカード',
		comboStraightFlush: 'ストレートフラッシュ',
	},
});

export function bigTwoTranslator(locale: Locale) {
	return createTranslator(BIG_TWO_MESSAGES, locale);
}

/** Rejection reason → message key; exhaustive over `BigTwoRejection`. */
export const BIG_TWO_REJECTION_KEYS: Record<
	BigTwoRejection,
	MessageKey<typeof BIG_TWO_MESSAGES>
> = {
	'not-your-turn': 'rejectNotYourTurn',
	'hand-over': 'rejectHandOver',
	'cannot-pass-on-lead': 'rejectCannotPassOnLead',
	'does-not-beat': 'rejectDoesNotBeat',
	'invalid-selection': 'rejectInvalidSelection',
	'invalid-combo': 'rejectInvalidCombo',
	'opening-card-required': 'rejectOpeningCardRequired',
};

/** Combo category → message key; exhaustive over `BigTwoComboCategory`. */
export const BIG_TWO_CATEGORY_KEYS: Record<
	BigTwoComboCategory,
	MessageKey<typeof BIG_TWO_MESSAGES>
> = {
	single: 'comboSingle',
	pair: 'comboPair',
	triple: 'comboTriple',
	straight: 'comboStraight',
	flush: 'comboFlush',
	'full-house': 'comboFullHouse',
	'four-of-kind': 'comboFourOfKind',
	'straight-flush': 'comboStraightFlush',
};

export type BigTwoRivalKey = 'rivalShark' | 'rivalManiac' | 'rivalRock';

/** Localized rival display name, reusing the established Poker messages. */
export function getBigTwoRivalName(locale: Locale, key: BigTwoRivalKey): string {
	return pokerTranslator(locale)(key);
}
