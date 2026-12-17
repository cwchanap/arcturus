/**
 * Big Two domain public surface (rules engine, deterministic bots and Hint).
 */

export { beats, compareCards, evaluateCombo, listCombos, scoreRound } from './rules';
export { analyzeTurn, applyAction, checkAction, createBigTwoHand, viewFor } from './game';
export { TUNING, suggestAction } from './bots';
export { createBigTwoClient, initBigTwoClient } from './client';
export type { BigTwoProfileId, BigTwoTuning } from './bots';
export type {
	BigTwoAction,
	BigTwoApplyResult,
	BigTwoCheckResult,
	BigTwoCombo,
	BigTwoComboCategory,
	BigTwoComboEntry,
	BigTwoHandState,
	BigTwoPlay,
	BigTwoRejection,
	BigTwoResult,
	BigTwoTrickLead,
	BigTwoTrickView,
	BigTwoTurnAnalysis,
	BigTwoTurnView,
	SeatIndex,
} from './types';
