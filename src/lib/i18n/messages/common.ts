/**
 * Shared i18n presentation messages: the app-wide localized chip phrase,
 * shell copy used by the global layout/navigation, and the settlement copy
 * reused across game surfaces. Feature dictionaries live in sibling modules.
 */

import { formatWholeNumber } from '../../formatting';
import { DEFAULT_GUEST_GAME_BALANCE } from '../../public-game-session';
import type { Locale } from '../locale';
import { createTranslator, defineMessages } from '../translate';

const CHIP_PHRASES = defineMessages({
	en: { one: '{count} chip', other: '{count} chips' },
	'zh-Hant': { one: '{count} 籌碼', other: '{count} 籌碼' },
	'zh-Hans': { one: '{count} 筹码', other: '{count} 筹码' },
	ja: { one: '{count} チップ', other: '{count} チップ' },
});

/**
 * Format a chip amount as a localized phrase ("1 chip", "10,000 chips",
 * or the CJK invariant noun form). This is the one chip-amount convention:
 * chips, never currency.
 */
export function formatChips(value: number, locale: Locale): string {
	const key = locale === 'en' && value === 1 ? 'one' : 'other';
	return createTranslator(CHIP_PHRASES, locale)(key, {
		count: formatWholeNumber(value, locale),
	});
}

const BALANCE_LABELS = defineMessages({
	en: { guest: 'Guest Balance', user: 'Your Balance' },
	'zh-Hant': { guest: '訪客餘額', user: '你的餘額' },
	'zh-Hans': { guest: '访客余额', user: '你的余额' },
	ja: { guest: 'ゲスト残高', user: 'あなたの残高' },
});

/**
 * Localized balance-label heading for game pages, distinguishing guest vs
 * authenticated sessions. Replaces the hardcoded English `balanceLabel`
 * on `PublicGameSession`.
 */
export function getBalanceLabel(locale: Locale, isGuest: boolean): string {
	return createTranslator(BALANCE_LABELS, locale)(isGuest ? 'guest' : 'user');
}

const GUEST_RESET_MESSAGES = defineMessages({
	en: {
		label: 'Reset practice chips',
		explanation:
			"Restore this game's practice balance to {amount}. Practice chips live in this browser, are per game, and never affect your account.",
		confirmation: 'Practice balance restored to {amount}.',
	},
	'zh-Hant': {
		label: '重設練習籌碼',
		explanation:
			'將本遊戲的練習餘額恢復為 {amount}。練習籌碼僅存於此瀏覽器、每個遊戲各自保存，絕不影響你的帳戶。',
		confirmation: '練習餘額已恢復為 {amount}。',
	},
	'zh-Hans': {
		label: '重置练习筹码',
		explanation:
			'将本游戏的练习余额恢复为 {amount}。练习筹码仅保存在此浏览器、每个游戏各自保存，绝不影响你的账户。',
		confirmation: '练习余额已恢复为 {amount}。',
	},
	ja: {
		label: '練習チップをリセット',
		explanation:
			'このゲームの練習残高を {amount} に戻します。練習チップはこのブラウザ内にゲームごとに保存され、アカウントには一切影響しません。',
		confirmation: '練習残高を {amount} に戻しました。',
	},
});

/** Localized "Reset practice chips" button label shared by every casual game. */
export function getGuestResetLabel(locale: Locale): string {
	return createTranslator(GUEST_RESET_MESSAGES, locale)('label');
}

/**
 * Localized explanation for the practice-chip reset, interpolating the
 * restored amount as a localized chip phrase.
 */
export function getGuestResetExplanation(
	locale: Locale,
	amount: number = DEFAULT_GUEST_GAME_BALANCE,
): string {
	return createTranslator(GUEST_RESET_MESSAGES, locale)('explanation', {
		amount: formatChips(amount, locale),
	});
}

export function getGuestResetConfirmation(
	locale: Locale,
	amount: number = DEFAULT_GUEST_GAME_BALANCE,
): string {
	return createTranslator(GUEST_RESET_MESSAGES, locale)('confirmation', {
		amount: formatChips(amount, locale),
	});
}

const SETTLEMENT_ACCOUNT_MISMATCH_MESSAGES = defineMessages({
	en: {
		message:
			'You signed in as a different account in another tab. Reload this page before playing again.',
	},
	'zh-Hant': {
		message: '你在另一個分頁登入了其他帳戶。請重新載入此頁後再繼續遊玩。',
	},
	'zh-Hans': {
		message: '你在另一个标签页登录了其他账户。请重新加载此页后再继续游玩。',
	},
	ja: {
		message:
			'別のタブで別のアカウントにサインインしました。プレイを再開する前にこのページを再読み込みしてください。',
	},
});

/** Localized terminal settlement copy shown when the page belongs to another account. */
export function getSettlementAccountMismatchMessage(locale: Locale): string {
	return createTranslator(SETTLEMENT_ACCOUNT_MISMATCH_MESSAGES, locale)('message');
}

/** Copy for the global shell: header, footer, and user navigation. */
export const SHELL_MESSAGES = defineMessages({
	en: {
		premiumCasino: 'Premium Casino',
		language: 'Language',
		soundOn: 'Sound on',
		soundOff: 'Sound off',
		missions: 'Missions',
		leaderboard: 'Leaderboard',
		profile: 'Profile',
		shop: 'Shop',
		signIn: 'Sign In',
		joinFree: 'Join Free',
		games: 'Games',
		allGames: 'All Games',
		legal: 'Legal',
		responsibleGaming: 'Responsible Gaming',
		adultsOnly: '18+ Only',
		copyright: '© {year} Arcturus Casino. All rights reserved. Play responsibly.',
	},
	'zh-Hant': {
		premiumCasino: '頂級賭場',
		language: '語言',
		soundOn: '音效開',
		soundOff: '音效關',
		missions: '任務',
		leaderboard: '排行榜',
		profile: '個人檔案',
		shop: '商店',
		signIn: '登入',
		joinFree: '免費加入',
		games: '遊戲',
		allGames: '所有遊戲',
		legal: '法律資訊',
		responsibleGaming: '負責任博彩',
		adultsOnly: '僅限 18 歲以上',
		copyright: '© {year} Arcturus Casino。版權所有。請理性遊玩。',
	},
	'zh-Hans': {
		premiumCasino: '顶级赌场',
		language: '语言',
		soundOn: '音效开',
		soundOff: '音效关',
		missions: '任务',
		leaderboard: '排行榜',
		profile: '个人档案',
		shop: '商店',
		signIn: '登录',
		joinFree: '免费加入',
		games: '游戏',
		allGames: '所有游戏',
		legal: '法律信息',
		responsibleGaming: '负责任博彩',
		adultsOnly: '仅限 18 岁以上',
		copyright: '© {year} Arcturus Casino。版权所有。请理性游玩。',
	},
	ja: {
		premiumCasino: 'プレミアムカジノ',
		language: '言語',
		soundOn: '効果音オン',
		soundOff: '効果音オフ',
		missions: 'ミッション',
		leaderboard: 'ランキング',
		profile: 'プロフィール',
		shop: 'ショップ',
		signIn: 'ログイン',
		joinFree: '無料登録',
		games: 'ゲーム',
		allGames: 'すべてのゲーム',
		legal: '法的情報',
		responsibleGaming: '責任あるギャンブル',
		adultsOnly: '18歳以上限定',
		copyright: '© {year} Arcturus Casino。全著作権所有。責任あるプレイを心がけてください。',
	},
});
