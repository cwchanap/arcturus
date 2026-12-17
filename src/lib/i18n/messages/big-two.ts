/**
 * Big Two presentation messages. This catalog covers the page shell (the
 * table page renders these server-side), the rejection reasons (keyed by the
 * closed `BigTwoRejection` union) and the combo category display names
 * (keyed by the closed `BigTwoComboCategory` union), plus the three shared
 * Poker rival names re-exposed through `pokerTranslator()`. Client/rules keys
 * arrive with their tasks; keep new keys grouped and use `{token}`
 * placeholders for amounts.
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
		pageTitle: '{game} - Arcturus Casino',
		backToGames: 'Back to Games',
		suitOrderLabel: 'Suit order',
		suitOrderAria: 'Suit order: diamonds, then clubs, then hearts, then spades.',
		stakeBoard: 'Chips per card',
		stakeReadout: '{stake} / card',
		stakeNeedsChips: 'Requires {amount}',
		maxLoss: 'Chips are staked per remaining card. One hand can cost at most {amount}.',
		outOfChips: 'Out of chips — no stake is affordable.',
		readoutIdle: 'Choose a stake, then deal.',
		deal: 'Deal',
		pass: 'Pass',
		hint: 'Hint',
		sort: 'Sort',
		play: 'Play',
		newHand: 'New Hand',
		currentTrick: 'Current trick',
		yourHand: 'Your hand',
		seatToPlay: 'To play',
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
		pageTitle: '{game} - Arcturus Casino',
		backToGames: '返回遊戲',
		suitOrderLabel: '花色大小',
		suitOrderAria: '花色大小：方塊、梅花、紅心、黑桃（由小到大）。',
		stakeBoard: '每張牌籌碼',
		stakeReadout: '每張 {stake}',
		stakeNeedsChips: '需要 {amount}',
		maxLoss: '籌碼按剩餘張數計算，單局最高可能輸 {amount}。',
		outOfChips: '籌碼不足，沒有可選的注級。',
		readoutIdle: '請選擇注級，然後發牌。',
		deal: '發牌',
		pass: '過牌',
		hint: '提示',
		sort: '排序',
		play: '出牌',
		newHand: '新一局',
		currentTrick: '目前的牌面',
		yourHand: '你的手牌',
		seatToPlay: '輪到出牌',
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
		pageTitle: '{game} - Arcturus Casino',
		backToGames: '返回游戏',
		suitOrderLabel: '花色大小',
		suitOrderAria: '花色大小：方块、梅花、红心、黑桃（从小到大）。',
		stakeBoard: '每张牌筹码',
		stakeReadout: '每张 {stake}',
		stakeNeedsChips: '需要 {amount}',
		maxLoss: '筹码按剩余张数计算，单局最高可能输 {amount}。',
		outOfChips: '筹码不足，没有可选的注级。',
		readoutIdle: '请选择注级，然后发牌。',
		deal: '发牌',
		pass: '过牌',
		hint: '提示',
		sort: '排序',
		play: '出牌',
		newHand: '新一局',
		currentTrick: '当前的牌面',
		yourHand: '你的手牌',
		seatToPlay: '轮到出牌',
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
		pageTitle: '{game} - Arcturus Casino',
		backToGames: 'ゲームに戻る',
		suitOrderLabel: 'スートの順序',
		suitOrderAria: 'スートの順序：ダイヤ、クラブ、ハート、スペードの順に強い。',
		stakeBoard: '1 枚あたりのチップ',
		stakeReadout: '1 枚 {stake}',
		stakeNeedsChips: '{amount} 必要',
		maxLoss: 'チップは残り枚数ごとに支払います。1 局の最大損失は {amount} です。',
		outOfChips: 'チップが不足していて、選べるステークスがありません。',
		readoutIdle: 'ステークスを選んでから配ってください。',
		deal: '配る',
		pass: 'パス',
		hint: 'ヒント',
		sort: '並べ替え',
		play: 'プレイ',
		newHand: '次の局',
		currentTrick: '現在のトリック',
		yourHand: 'あなたの手札',
		seatToPlay: '出番です',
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
