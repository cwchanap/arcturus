/**
 * Fight the Landlord domain public surface (rules engine; deterministic bots
 * and Hint arrive with the next task). Views and states are immutable
 * snapshots; no mutable authoritative internals are exposed.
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
	shuffleLandlordDeck,
	toLandlordCard,
} from './rules';
export { analyzeTurn, applyAction, checkAction, createLandlordHand, viewFor } from './game';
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
