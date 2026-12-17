/**
 * Big Two presentation messages. This catalog covers the page shell (the
 * table page renders these server-side), the rejection reasons (keyed by the
 * closed `BigTwoRejection` union) and the combo category display names
 * (keyed by the closed `BigTwoComboCategory` union), plus the three shared
 * Poker rival names re-exposed through `pokerTranslator()`. Client/rules keys
 * arrive with their tasks; keep new keys grouped and use `{token}`
 * placeholders for amounts.
 */

import type { Card } from '../../cards';
import type { BigTwoComboCategory, BigTwoRejection } from '../../big-two/types';
import type { Locale } from '../locale';
import { createTranslator, defineMessages, type MessageKey } from '../translate';
import { formatChips } from './common';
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
		you: 'You',
		readoutYourTurn: 'Your turn — pick cards to play, or pass.',
		readoutYourTurnLead: 'Your lead — pick cards to play.',
		readoutRivalTurn: 'Waiting for {name}…',
		readoutBeats: '{pick} beats {lead}.',
		readoutHandOver: 'Hand complete.',
		readoutHintPick: 'Hint suggests {combo}.',
		readoutHintPass: 'Hint recommends passing.',
		leadPromptYou: 'You lead next.',
		leadPromptRival: '{name} leads next.',
		resultYouWin: 'You win the hand!',
		resultRivalWin: '{name} wins the hand.',
		resultCountEntry: '{name}: {count}',
		rankJack: 'Jack',
		rankQueen: 'Queen',
		rankKing: 'King',
		rankAce: 'Ace',
		suitHearts: 'Hearts',
		suitDiamonds: 'Diamonds',
		suitClubs: 'Clubs',
		suitSpades: 'Spades',
		cardName: '{rank} of {suit}',
		retrySettlement: 'Retry settlement',
		resetRound: 'Reset round',
		settlementFailed: 'Settlement failed. Retry or reset before starting another round.',
		retryingSettlement: 'Retrying settlement...',
		settlementRetryFailed: 'Settlement failed again. Retry or reset before starting another round.',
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
		you: '你',
		readoutYourTurn: '輪到你了——選牌出牌，或過牌。',
		readoutYourTurnLead: '輪到你領出——選牌出牌。',
		readoutRivalTurn: '等待{name}……',
		readoutBeats: '{pick}蓋過{lead}。',
		readoutHandOver: '本局結束。',
		readoutHintPick: '提示建議：{combo}。',
		readoutHintPass: '提示建議過牌。',
		leadPromptYou: '由你領出。',
		leadPromptRival: '由{name}領出。',
		resultYouWin: '你贏了這局！',
		resultRivalWin: '{name}贏了這局。',
		resultCountEntry: '{name}：{count}',
		rankJack: '傑克',
		rankQueen: '皇后',
		rankKing: '國王',
		rankAce: 'A',
		suitHearts: '紅心',
		suitDiamonds: '方塊',
		suitClubs: '梅花',
		suitSpades: '黑桃',
		cardName: '{suit}{rank}',
		retrySettlement: '重試結算',
		resetRound: '重設本局',
		settlementFailed: '結算失敗。請重試或重設後再開始新一局。',
		retryingSettlement: '正在重試結算…',
		settlementRetryFailed: '結算再次失敗。請重試或重設後再開始新一局。',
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
		you: '你',
		readoutYourTurn: '轮到你了——选牌出牌，或过牌。',
		readoutYourTurnLead: '轮到你领出——选牌出牌。',
		readoutRivalTurn: '等待{name}……',
		readoutBeats: '{pick}压过{lead}。',
		readoutHandOver: '本局结束。',
		readoutHintPick: '提示建议：{combo}。',
		readoutHintPass: '提示建议过牌。',
		leadPromptYou: '由你领出。',
		leadPromptRival: '由{name}领出。',
		resultYouWin: '你赢了这局！',
		resultRivalWin: '{name}赢了这局。',
		resultCountEntry: '{name}：{count}',
		rankJack: '杰克',
		rankQueen: '皇后',
		rankKing: '国王',
		rankAce: 'A',
		suitHearts: '红心',
		suitDiamonds: '方块',
		suitClubs: '梅花',
		suitSpades: '黑桃',
		cardName: '{suit}{rank}',
		retrySettlement: '重试结算',
		resetRound: '重置本局',
		settlementFailed: '结算失败。请重试或重置后再开始新一局。',
		retryingSettlement: '正在重试结算…',
		settlementRetryFailed: '结算再次失败。请重试或重置后再开始新一局。',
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
		you: 'あなた',
		readoutYourTurn: 'あなたの番です——カードを選んで出すか、パスしてください。',
		readoutYourTurnLead: 'あなたのリードです——カードを選んで出してください。',
		readoutRivalTurn: '{name}の番です…',
		readoutBeats: '{pick}は{lead}を超えます。',
		readoutHandOver: '局が終了しました。',
		readoutHintPick: 'ヒントの提案：{combo}。',
		readoutHintPass: 'ヒントはパスを推奨しています。',
		leadPromptYou: '次はあなたがリードします。',
		leadPromptRival: '次は{name}がリードします。',
		resultYouWin: 'あなたの勝ち！',
		resultRivalWin: '{name}の勝ち。',
		resultCountEntry: '{name}：{count}',
		rankJack: 'ジャック',
		rankQueen: 'クイーン',
		rankKing: 'キング',
		rankAce: 'エース',
		suitHearts: 'ハート',
		suitDiamonds: 'ダイヤ',
		suitClubs: 'クラブ',
		suitSpades: 'スペード',
		cardName: '{suit}の{rank}',
		retrySettlement: '決済を再試行',
		resetRound: 'ラウンドをリセット',
		settlementFailed:
			'決済に失敗しました。再試行するか、リセットしてから次のラウンドを始めてください。',
		retryingSettlement: '決済を再試行中…',
		settlementRetryFailed:
			'決済の再試行に失敗しました。再試行するか、リセットしてから次のラウンドを始めてください。',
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

const RANK_NAME_KEYS: Partial<Record<Card['rank'], MessageKey<typeof BIG_TWO_MESSAGES>>> = {
	11: 'rankJack',
	12: 'rankQueen',
	13: 'rankKing',
	14: 'rankAce',
};

const SUIT_NAME_KEYS: Record<Card['suit'], MessageKey<typeof BIG_TWO_MESSAGES>> = {
	hearts: 'suitHearts',
	diamonds: 'suitDiamonds',
	clubs: 'suitClubs',
	spades: 'suitSpades',
};

/** Localized accessible card name; rank glyphs stay invariant, mirrors pai-gow. */
export function getBigTwoCardName(locale: Locale, card: Card): string {
	const t = bigTwoTranslator(locale);
	const rankKey = RANK_NAME_KEYS[card.rank];
	const rank = rankKey ? t(rankKey) : String(card.rank);
	return t('cardName', { rank, suit: t(SUIT_NAME_KEYS[card.suit]) });
}

/** Signed net chip result ("+145 chips", "−39 chips", "0 chips"). */
export function formatBigTwoNet(locale: Locale, value: number): string {
	if (value === 0) return formatChips(0, locale);
	return `${value > 0 ? '+' : '−'}${formatChips(Math.abs(value), locale)}`;
}
