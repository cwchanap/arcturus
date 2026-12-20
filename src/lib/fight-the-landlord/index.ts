/**
 * Fight the Landlord domain public surface (rules engine plus deterministic
 * bots and Hint). Views and states are immutable snapshots; no mutable
 * authoritative internals are exposed.
 */

export {
	LANDLORD_DECK,
	beats,
	cardId,
	cardStrength,
	evaluateCombo,
	listCombos,
	normalizeCards,
	normalizeOwnedSelection,
	rankCountKey,
	rankCountsOf,
	removeCardsByIds,
	scoreRound,
	toLandlordCard,
} from './rules';
export { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
export { TUNING, suggestAction } from './bots';
export { createLandlordClient, initLandlordClient, landlordCardId, toSlotCard } from './client';
export type { LandlordProfileId, LandlordTuning } from './bots';
export type {
	LandlordAction,
	LandlordAllPassedState,
	LandlordAllPassedView,
	LandlordApplyResult,
	LandlordBidRecord,
	LandlordBiddingState,
	LandlordBiddingView,
	LandlordCard,
	LandlordCheckResult,
	LandlordCombo,
	LandlordComboCategory,
	LandlordComboEntry,
	LandlordHandState,
	LandlordHands,
	LandlordJoker,
	LandlordPlay,
	LandlordPlayingState,
	LandlordPlayingView,
	LandlordRejection,
	LandlordResult,
	LandlordResultState,
	LandlordResultView,
	LandlordSeat,
	LandlordSpringKind,
	LandlordTrickLead,
	LandlordTrickView,
	LandlordTurnAnalysis,
	LandlordTurnView,
	LandlordWinningSide,
} from './types';
