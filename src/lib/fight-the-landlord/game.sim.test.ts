/**
 * Full-hand end-to-end simulation through the public Fight the Landlord API
 * (design §6). 300 seeded games are driven deal-by-deal: every decision comes
 * from suggestAction on the acting seat's fresh viewFor snapshot, every move
 * is validated by checkAction and applied through applyAction, and card
 * conservation plus the final score are re-derived independently in this file
 * from the accepted action trace. The seeded RNG stream is consumed only by
 * createLandlordHand (deals and explicit redeals); bots and Hint are fully
 * deterministic.
 */

import { describe, expect, test } from 'bun:test';
import {
	applyAction,
	checkAction,
	createLandlordHand,
	evaluateCombo,
	suggestAction,
	viewFor,
	type LandlordAction,
	type LandlordAllPassedState,
	type LandlordApplyResult,
	type LandlordBidRecord,
	type LandlordCard,
	type LandlordCheckResult,
	type LandlordHandState,
	type LandlordHands,
	type LandlordPlayingState,
	type LandlordProfileId,
	type LandlordResult,
	type LandlordResultState,
	type LandlordSeat,
	type LandlordTurnView,
} from './index';

/** Test-local seeded PRNG copied verbatim from src/lib/big-two/game.sim.test.ts. */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Shark, Maniac and Hint plus Rock and Station; seating rotates by seed. */
const ROSTER: readonly LandlordProfileId[] = [
	'tight-aggressive',
	'loose-aggressive',
	'hint',
	'tight-passive',
	'loose-passive',
];

const SEED_COUNT = 300;
/** Seeds per test block: six blocks keep each well under Bun's per-test timeout. */
const SEEDS_PER_TEST = 50;
/** Block wall time is well under 5s idle but can exceed Bun's default per-test
 * timeout on a loaded machine; an explicit generous timeout keeps 50-seed blocks. */
const BLOCK_TIMEOUT_MS = 120_000;
const MAX_BID_ACTIONS = 3;
const MAX_REDEALS = 20;
/** 54 plays with at most two passes between them per awarded deal. */
const MAX_TRICK_ACTIONS = 162;
const REPLAY_SEEDS = [1, 42, 77, 128, 300] as const;
const MULTIPLIER_CAP = 32;
const MAX_LANDLORD_DELTA = 64;
const MAX_FARMER_DELTA = 32;

/** Canonical card identity for the external ledger, formatted locally. */
const identityOf = (card: LandlordCard): string =>
	'joker' in card ? `joker:${card.joker}` : `${card.rank}:${card.suit}`;

/** Compact card label for traces: joker color initial or rank plus suit initial. */
const cardLabel = (card: LandlordCard): string =>
	'joker' in card
		? `${card.joker[0]!.toUpperCase()}J`
		: `${card.rank}${card.suit[0]!.toUpperCase()}`;

/**
 * The full 54-card identity set rebuilt in this file from first principles
 (13 ranks x 4 suits plus two jokers), never from an engine helper.
 */
const FULL_54: ReadonlySet<string> = new Set([
	...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].flatMap((rank) =>
		['hearts', 'diamonds', 'clubs', 'spades'].map((suit) => `${rank}:${suit}`),
	),
	'joker:black',
	'joker:red',
]);
if (FULL_54.size !== 54) throw new Error('test fixture: expected exactly 54 identities');

function profileForSeed(seed: number, seat: LandlordSeat): LandlordProfileId {
	return ROSTER[(seat + seed - 1) % ROSTER.length]!;
}

type TraceEntry =
	| { readonly kind: 'deal'; readonly dealNumber: number }
	| { readonly kind: 'all-passed'; readonly dealNumber: number }
	| {
			readonly kind: 'action';
			readonly dealNumber: number;
			readonly phase: string;
			readonly seat: LandlordSeat;
			readonly profile: LandlordProfileId;
			readonly action: LandlordAction;
	  };

function describeAction(action: LandlordAction): string {
	if (action.type === 'bid') return `bid ${action.value}`;
	if (action.type === 'pass') return 'pass';
	return `play ${action.cards.map(cardLabel).join(' ')}`;
}

/** One line per recorded deal, all-passed marker or accepted action. */
function formatTrace(trace: readonly TraceEntry[]): string {
	return trace.length === 0
		? '(empty)'
		: trace
				.map((entry, index) => {
					const step = index + 1;
					if (entry.kind === 'deal') return `${step} deal ${entry.dealNumber} created`;
					if (entry.kind === 'all-passed') return `${step} all-passed (deal ${entry.dealNumber})`;
					return `${step} deal${entry.dealNumber} ${entry.phase} ${entry.profile}@${entry.seat} ${describeAction(entry.action)}`;
				})
				.join('\n');
}

/** Worst observed suggestAction latency with full decision context. */
interface LatencyContext {
	ms: number;
	seed: number;
	phase: string;
	handSize: number;
	profile: LandlordProfileId;
}
let maxLatency: LatencyContext = { ms: 0, seed: 0, phase: '', handSize: 0, profile: 'hint' };

/** Summary counts for the console.warn report; fed only by the 300 primary runs. */
const totals = {
	seeds: 0,
	driveMs: 0,
	deals: 0,
	redeals: 0,
	landlordWins: 0,
	farmerWins: 0,
	springs: 0,
	antiSprings: 0,
	bombs: 0,
};

/** One accepted non-pass play, recorded externally by this file. */
interface AcceptedPlay {
	readonly seat: LandlordSeat;
	readonly cards: readonly LandlordCard[];
}

/**
 * Independent terminal score rebuilt from the accepted trace with local
 * arithmetic: winning bid and landlord from the bid history, raw standalone
 * bomb/rocket count (four-two-* and joker wings never double), per-side
 * non-pass play counts including the final play, spring conditions, the 32
 * multiplier cap and signed zero-sum deltas (+2m/-m/-m or -2m/+m/+m).
 */
function recomputeResult(
	bidHistory: readonly LandlordBidRecord[],
	plays: readonly AcceptedPlay[],
	hands: LandlordHands,
): LandlordResult {
	let winningBid = 0;
	let landlordSeat = -1;
	for (const record of bidHistory) {
		if (record.value > winningBid) {
			winningBid = record.value;
			landlordSeat = record.seat;
		}
	}
	if (landlordSeat < 0) throw new Error('recompute: no positive bid in the awarded auction');
	let bombCount = 0;
	let landlordPlays = 0;
	let farmerPlays = 0;
	for (const accepted of plays) {
		const evaluated = evaluateCombo(accepted.cards);
		if (!evaluated) throw new Error('recompute: an accepted play no longer evaluates');
		const category = evaluated.combo.category;
		if (category === 'bomb' || category === 'rocket') bombCount += 1;
		if (accepted.seat === landlordSeat) landlordPlays += 1;
		else farmerPlays += 1;
	}
	const remaining = hands.map((hand) => hand.length);
	const outSeat = remaining.indexOf(0);
	if (outSeat < 0 || remaining.filter((count) => count === 0).length !== 1) {
		throw new Error('recompute: expected exactly one empty hand');
	}
	const landlordWins = outSeat === landlordSeat;
	const winningSide = landlordWins ? ('landlord' as const) : ('farmers' as const);
	const springKind = landlordWins
		? farmerPlays === 0
			? ('spring' as const)
			: ('none' as const)
		: landlordPlays === 1
			? ('anti-spring' as const)
			: ('none' as const);
	let finalMultiplier = winningBid;
	for (let i = 0; i < bombCount; i += 1)
		finalMultiplier = Math.min(MULTIPLIER_CAP, finalMultiplier * 2);
	if (springKind !== 'none') finalMultiplier = Math.min(MULTIPLIER_CAP, finalMultiplier * 2);
	const deltas = [0, 0, 0];
	for (let seat = 0; seat < 3; seat += 1) {
		if (seat === landlordSeat)
			deltas[seat] = landlordWins ? 2 * finalMultiplier : -2 * finalMultiplier;
		else deltas[seat] = landlordWins ? -finalMultiplier : finalMultiplier;
	}
	return {
		landlordSeat: landlordSeat as LandlordSeat,
		outSeat,
		winningSide,
		remaining,
		winningBid,
		bombCount,
		springKind,
		finalMultiplier,
		deltas,
	};
}

interface SeedOutcome {
	readonly result: LandlordResult;
	readonly trace: readonly TraceEntry[];
	readonly deals: number;
	readonly redeals: number;
	readonly trickActions: number;
	readonly ms: number;
}

/**
 * Drive one seed from its first deal to a terminal result through the public
 * API only, chasing explicit redeals through all-passed phases. Any violated
 * invariant — rejected suggestion, unconserved 54-card ledger, stuck phase,
 * missing/wrong result — throws with the seed, phase, actor and full trace.
 */
function runSeed(seed: number, trace: TraceEntry[] = []): SeedOutcome {
	const started = performance.now();
	const random = mulberry32(seed);
	const profileOf = (seat: LandlordSeat) => profileForSeed(seed, seat);
	let state: LandlordHandState = createLandlordHand(random, 1);
	trace.push({ kind: 'deal', dealNumber: state.dealNumber });
	let redeals = 0;
	let currentDeal = 1;
	let bidActions = 0;
	let trickActions = 0;
	const played: LandlordCard[] = [];
	const dealPlays: AcceptedPlay[] = [];
	let actor = 'startup';
	const phase = () => state.phase;

	function fail(message: string): never {
		throw new Error(
			`seed ${seed} phase ${phase()} actor ${actor}: ${message}\n` +
				`trace (${trace.length} entries):\n${formatTrace(trace)}`,
		);
	}
	function guard<T>(label: string, thunk: () => T): T {
		try {
			return thunk();
		} catch (error) {
			fail(`${label} threw: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	/** External 54-card conservation ledger, rebuilt after every accepted action. */
	function checkLedger(context: string): void {
		const cards =
			state.phase === 'bidding' || state.phase === 'all-passed'
				? [...state.hands.flat(), ...state.kitty]
				: [...state.hands.flat(), ...played];
		const ids = cards.map(identityOf);
		if (ids.length !== 54) fail(`${context}: ledger holds ${ids.length} cards, expected 54`);
		if (new Set(ids).size !== 54) fail(`${context}: ledger contains duplicate card identities`);
		if (ids.some((id) => !FULL_54.has(id))) fail(`${context}: ledger contains a non-deck identity`);
	}

	/** Every decision is timed; the running maximum keeps its full context. */
	function timedSuggestion(view: ReturnType<typeof viewFor>): LandlordAction {
		actor = `${profileOf(view.seat)}@${view.seat}`;
		const t0 = performance.now();
		const action = guard('suggestAction', () => suggestAction(view, profileOf(view.seat)));
		const elapsed = performance.now() - t0;
		if (elapsed > maxLatency.ms) {
			maxLatency = {
				ms: elapsed,
				seed,
				phase: view.phase,
				handSize: view.hand.length,
				profile: profileOf(view.seat),
			};
		}
		if (action === null) fail(`active seat ${view.seat} received no suggestion`);
		return action;
	}

	/** Nonterminal phases seat exactly one actor; terminal phases seat none. */
	function assertSeatStructure(): void {
		const terminal = state.phase === 'all-passed' || state.phase === 'result';
		let active = 0;
		for (const seat of [0, 1, 2] as LandlordSeat[]) {
			const view = guard<LandlordTurnView>(`viewFor(${seat})`, () => viewFor(state, seat));
			if (terminal) {
				if (view.turn !== null) fail(`terminal phase exposes turn ${view.turn} to seat ${seat}`);
				actor = `${profileOf(seat)}@${seat}`;
				if (suggestAction(view, profileOf(seat)) !== null) {
					fail(`terminal phase offered a suggestion to seat ${seat}`);
				}
				continue;
			}
			const isTurn = view.turn === seat;
			if (isTurn) {
				active += 1;
				const action = guard<LandlordAction | null>(`suggestAction(${seat})`, () =>
					suggestAction(view, profileOf(seat)),
				);
				if (action === null) fail(`active seat ${seat} received no suggestion`);
			} else if (suggestAction(view, profileOf(seat)) !== null) {
				fail(`inactive seat ${seat} received a suggestion`);
			}
		}
		if (!terminal && active !== 1) fail(`expected exactly one active seat, found ${active}`);
	}

	for (;;) {
		while (state.phase === 'bidding') {
			if (bidActions >= MAX_BID_ACTIONS) {
				fail(`exceeded ${MAX_BID_ACTIONS} bidding actions in one deal`);
			}
			bidActions += 1;
			const seat: LandlordSeat = state.turn;
			assertSeatStructure();
			const view = guard<LandlordTurnView>(`viewFor(${seat})`, () => viewFor(state, seat));
			const action = timedSuggestion(view);
			if (action.type !== 'bid') fail(`bidding suggestion was a ${action.type}, not a bid`);
			const check = guard<LandlordCheckResult>('checkAction', () => checkAction(view, action));
			if (!check.ok) fail(`bid ${action.value} rejected by checkAction: ${check.reason}`);
			const applied: LandlordApplyResult = guard<LandlordApplyResult>('applyAction', () =>
				applyAction(state, seat, action),
			);
			if (!applied.ok) fail(`bid ${action.value} rejected by applyAction: ${applied.reason}`);
			state = applied.state;
			trace.push({
				kind: 'action',
				dealNumber: state.dealNumber,
				phase: 'bidding',
				seat,
				profile: profileOf(seat),
				action,
			});
			if (played.length > 0 || dealPlays.length > 0) fail('a card was played during bidding');
			checkLedger('bidding');
		}
		if (state.phase === 'all-passed') {
			trace.push({ kind: 'all-passed', dealNumber: state.dealNumber });
			assertSeatStructure();
			if (state.dealNumber !== currentDeal) fail('all-passed changed the deal number');
			const values = state.bidHistory.map((record) => record.value);
			if (values.length !== 3 || values.some((value) => value !== 0)) {
				fail(`all-passed without three zero bids: [${values.join(', ')}]`);
			}
			if ('result' in state) fail('all-passed state exposes a result');
			for (const seat of [0, 1, 2] as LandlordSeat[]) {
				const view = guard<LandlordTurnView>(`viewFor(${seat})`, () => viewFor(state, seat));
				if ('kitty' in view || 'revealedKitty' in view) {
					fail(`all-passed view for seat ${seat} exposes the hidden kitty`);
				}
				if ('result' in view) fail(`all-passed view for seat ${seat} exposes a result`);
			}
			const dealNumber: number = state.dealNumber;
			redeals += 1;
			if (redeals > MAX_REDEALS) fail(`exceeded ${MAX_REDEALS} redeals for this seed`);
			state = guard<LandlordHandState>('createLandlordHand redeal', () =>
				createLandlordHand(random, dealNumber + 1),
			);
			currentDeal = state.dealNumber;
			trace.push({ kind: 'deal', dealNumber: state.dealNumber });
			if (state.phase !== 'bidding' || 'result' in state)
				fail('redeal did not start a fresh bidding deal');
			if (state.dealNumber !== dealNumber + 1) fail('redeal changed the deal number unexpectedly');
			if (state.bidHistory.length !== 0) fail('redeal retained the previous bid history');
			// Fresh deal: action counters and the card ledger reset.
			bidActions = 0;
			trickActions = 0;
			played.length = 0;
			dealPlays.length = 0;
			checkLedger('redeal');
			continue;
		}
		break;
	}

	if (state.phase !== 'playing')
		fail(`expected the auction to award a landlord, got ${state.phase}`);
	const awarded = state as LandlordPlayingState;
	// Fresh award: landlord owns 20 cards, farmers 17 each, kitty publicly revealed.
	{
		const sizes = awarded.hands.map((hand) => hand.length);
		const expected = [17, 17, 17];
		expected[awarded.landlordSeat] = 20;
		if (
			sizes[0] + sizes[1] + sizes[2] !== 54 ||
			sizes.some((size, seat) => size !== expected[seat])
		) {
			fail(`award produced hand sizes [${sizes.join(', ')}], expected [${expected.join(', ')}]`);
		}
		if (awarded.revealedKitty.length !== 3)
			fail(`award revealed ${awarded.revealedKitty.length} kitty cards`);
		if (awarded.multiplier !== awarded.winningBid)
			fail(`multiplier ${awarded.multiplier} does not start at the winning bid`);
	}

	while (state.phase === 'playing') {
		if (trickActions >= MAX_TRICK_ACTIONS) {
			fail(`exceeded ${MAX_TRICK_ACTIONS} play-phase actions in one deal`);
		}
		trickActions += 1;
		const seat = state.trick.turn as LandlordSeat;
		assertSeatStructure();
		const view = guard<LandlordTurnView>(`viewFor(${seat})`, () => viewFor(state, seat));
		const action = timedSuggestion(view);
		if (action.type === 'bid') fail('a bid was suggested during trick play');
		const check = guard<LandlordCheckResult>('checkAction', () => checkAction(view, action));
		if (!check.ok) fail(`${describeAction(action)} rejected by checkAction: ${check.reason}`);
		const applied: LandlordApplyResult = guard<LandlordApplyResult>('applyAction', () =>
			applyAction(state, seat, action),
		);
		if (!applied.ok) fail(`${describeAction(action)} rejected by applyAction: ${applied.reason}`);
		state = applied.state;
		trace.push({
			kind: 'action',
			dealNumber: state.dealNumber,
			phase: 'playing',
			seat,
			profile: profileOf(seat),
			action,
		});
		if (action.type === 'play') {
			played.push(...action.cards);
			dealPlays.push({ seat, cards: action.cards });
			// The revealed kitty lives inside the landlord's hand now; never add it twice.
			checkLedger('trick play');
		}
	}

	if (state.phase !== 'result') fail(`play ended in phase ${state.phase} instead of result`);
	const finished = state as LandlordResultState;
	assertSeatStructure();
	const result = finished.result;

	// Independent recomputation from the accepted action trace.
	const expected = guard<LandlordResult>('recomputeResult', () =>
		recomputeResult(finished.bidHistory, dealPlays, finished.hands),
	);
	const mismatch = (
		[
			'landlordSeat',
			'outSeat',
			'winningSide',
			'remaining',
			'winningBid',
			'bombCount',
			'springKind',
			'finalMultiplier',
			'deltas',
		] as const
	).filter((key) => JSON.stringify(expected[key]) !== JSON.stringify(result[key]));
	if (mismatch.length > 0) {
		fail(
			`recomputed result mismatches on ${mismatch.join(', ')}: ` +
				`expected ${JSON.stringify(expected)} vs state ${JSON.stringify(result)}`,
		);
	}
	if (result.outSeat !== finished.hands.findIndex((hand) => hand.length === 0)) {
		fail('result out seat is not the sole empty hand');
	}
	const landlordDelta = Math.abs(result.deltas[result.landlordSeat]);
	if (landlordDelta > MAX_LANDLORD_DELTA)
		fail(`landlord delta ${landlordDelta} exceeds ${MAX_LANDLORD_DELTA}`);
	const farmerDeltas = result.deltas.filter((_, seat) => seat !== result.landlordSeat);
	for (const delta of farmerDeltas) {
		if (Math.abs(delta) > MAX_FARMER_DELTA)
			fail(`farmer delta ${delta} exceeds ${MAX_FARMER_DELTA}`);
	}
	if (farmerDeltas[0] !== farmerDeltas[1]) fail('the two farmers did not share an identical delta');
	if (result.deltas.reduce((sum, delta) => sum + delta, 0) !== 0) {
		fail(`deltas are not zero-sum: [${result.deltas.join(', ')}]`);
	}

	return {
		result,
		trace,
		deals: 1 + redeals,
		redeals,
		trickActions,
		ms: performance.now() - started,
	};
}

describe('fight-the-landlord full-hand simulation', () => {
	for (let group = 0; group < SEED_COUNT / SEEDS_PER_TEST; group += 1) {
		const first = group * SEEDS_PER_TEST + 1;
		const last = first + SEEDS_PER_TEST - 1;
		test(
			`drives seeds ${first}–${last} to one zero-sum result with accepted moves and conserved cards`,
			() => {
				for (let seed = first; seed <= last; seed += 1) {
					const outcome = runSeed(seed);
					totals.seeds += 1;
					totals.driveMs += outcome.ms;
					totals.deals += outcome.deals;
					totals.redeals += outcome.redeals;
					totals.bombs += outcome.result.bombCount;
					if (outcome.result.winningSide === 'landlord') totals.landlordWins += 1;
					else totals.farmerWins += 1;
					if (outcome.result.springKind === 'spring') totals.springs += 1;
					if (outcome.result.springKind === 'anti-spring') totals.antiSprings += 1;
				}
			},
			BLOCK_TIMEOUT_MS,
		);
	}

	for (const seed of REPLAY_SEEDS) {
		test(`replaying seed ${seed} with fresh streams reproduces the exact trace and result`, () => {
			const first = runSeed(seed);
			const second = runSeed(seed);
			let diffAt = -1;
			const common = Math.min(first.trace.length, second.trace.length);
			for (let i = 0; i < common; i += 1) {
				if (JSON.stringify(first.trace[i]) !== JSON.stringify(second.trace[i])) {
					diffAt = i;
					break;
				}
			}
			const divergence =
				diffAt === -1
					? `no differing entry within the common prefix (${common} entries)`
					: `first differing entry ${diffAt + 1}`;
			const context =
				`seed ${seed} replay: ${divergence}\n` +
				`results: first ${JSON.stringify(first.result)} vs second ${JSON.stringify(second.result)}\n` +
				`first trace:\n${formatTrace(first.trace)}\n` +
				`second trace:\n${formatTrace(second.trace)}`;
			expect(
				second.trace,
				`${context}\ntrace mismatch (deals, all-passed markers, actions)`,
			).toEqual(first.trace);
			expect(second.result, `${context}\nresult mismatch`).toEqual(first.result);
		});
	}

	test('scripted all three passes reach all-passed; an explicit same-stream redeal completes', () => {
		const seed = 7;
		const random = mulberry32(seed);
		const trace: TraceEntry[] = [];
		let state: LandlordHandState = createLandlordHand(random, 1);
		trace.push({ kind: 'deal', dealNumber: state.dealNumber });
		const firstDeal = state.dealNumber;
		// Force three zero bids through the full validation path.
		for (let step = 0; step < 3; step += 1) {
			if (state.phase !== 'bidding')
				throw new Error(`step ${step}: phase ${state.phase}, expected bidding`);
			const seat: LandlordSeat = state.turn;
			const view = viewFor(state, seat);
			const action: LandlordAction = { type: 'bid', value: 0 };
			const check = checkAction(view, action);
			if (!check.ok)
				throw new Error(`scripted pass ${step + 1} rejected by checkAction: ${check.reason}`);
			const applied = applyAction(state, seat, action);
			if (!applied.ok)
				throw new Error(`scripted pass ${step + 1} rejected by applyAction: ${applied.reason}`);
			state = applied.state;
			trace.push({
				kind: 'action',
				dealNumber: firstDeal,
				phase: 'bidding',
				seat,
				profile: 'hint',
				action,
			});
		}
		expect(state.phase).toBe('all-passed');
		const passed = state as LandlordAllPassedState;
		expect(passed.bidHistory.map((record) => record.value)).toEqual([0, 0, 0]);
		expect(passed.turn).toBeNull();
		expect('result' in passed).toBe(false);
		for (const seat of [0, 1, 2] as LandlordSeat[]) {
			const view = viewFor(passed, seat);
			expect('kitty' in view || 'revealedKitty' in view).toBe(false);
			expect(view.turn).toBeNull();
			expect(suggestAction(view, 'hint')).toBeNull();
		}
		// driveToResult inside runSeed is unavailable mid-stream; drive the
		// redeal through the public API with fresh bots instead.
		const redealTrace: TraceEntry[] = [{ kind: 'deal', dealNumber: firstDeal + 1 }];
		let redeal: LandlordHandState = createLandlordHand(random, state.dealNumber + 1);
		expect(redeal.phase).toBe('bidding');
		expect(redeal.dealNumber).toBe(firstDeal + 1);
		expect('result' in redeal).toBe(false);
		expect(redeal.bidHistory.length).toBe(0);
		while (redeal.phase === 'bidding') {
			const seat = redeal.turn;
			const view = viewFor(redeal, seat);
			const action = suggestAction(view, profileForSeed(seed, seat));
			if (action === null || action.type !== 'bid') throw new Error('redeal auction stalled');
			const applied = applyAction(redeal, seat, action);
			if (!applied.ok) throw new Error(`redeal bid rejected: ${applied.reason}`);
			redeal = applied.state;
			redealTrace.push({
				kind: 'action',
				dealNumber: redeal.dealNumber,
				phase: 'bidding',
				seat,
				profile: profileForSeed(seed, seat),
				action,
			});
		}
		while (redeal.phase === 'playing') {
			const seat = redeal.trick.turn as LandlordSeat;
			const view = viewFor(redeal, seat);
			const action = suggestAction(view, profileForSeed(seed, seat));
			if (action === null || action.type === 'bid') throw new Error('redeal play stalled');
			const applied = applyAction(redeal, seat, action);
			if (!applied.ok) throw new Error(`redeal move rejected: ${applied.reason}`);
			redeal = applied.state;
			redealTrace.push({
				kind: 'action',
				dealNumber: redeal.dealNumber,
				phase: 'playing',
				seat,
				profile: profileForSeed(seed, seat),
				action,
			});
		}
		expect(redeal.phase).toBe('result');
		const redealResult = redeal as LandlordResultState;
		expect(redealTrace.length).toBeGreaterThan(1);
		expect(redealResult.result.winningSide === 'landlord').toBe(
			redealResult.result.outSeat === redealResult.result.landlordSeat,
		);
	});

	test('scripted forced bid of three awards seat 0 and bots finish with a consistent result', () => {
		const seed = 3;
		const random = mulberry32(seed);
		let state: LandlordHandState = createLandlordHand(random, 1);
		const seat = state.turn;
		const view = viewFor(state, seat);
		const action: LandlordAction = { type: 'bid', value: 3 };
		const check = checkAction(view, action);
		if (!check.ok) throw new Error(`scripted bid 3 rejected by checkAction: ${check.reason}`);
		const applied = applyAction(state, seat, action);
		if (!applied.ok) throw new Error(`scripted bid 3 rejected by applyAction: ${applied.reason}`);
		state = applied.state;
		expect(state.phase).toBe('playing');
		const awarded = state as LandlordPlayingState;
		expect(awarded.landlordSeat).toBe(seat);
		expect(awarded.winningBid).toBe(3);
		const sizes = awarded.hands.map((hand) => hand.length);
		const expected = [17, 17, 17];
		expected[seat] = 20;
		expect(sizes).toEqual(expected);
		expect(awarded.revealedKitty.length).toBe(3);
		while (state.phase === 'playing') {
			const actor = state.trick.turn as LandlordSeat;
			const actorView = viewFor(state, actor);
			const move = suggestAction(actorView, profileForSeed(seed, actor));
			if (move === null) throw new Error('play stalled after forced bid of three');
			const next = applyAction(state, actor, move);
			if (!next.ok) throw new Error(`move rejected: ${next.reason}`);
			state = next.state;
		}
		expect(state.phase).toBe('result');
		const finished = state as LandlordResultState;
		const emptyHands = finished.hands.filter((hand) => hand.length === 0).length;
		expect(emptyHands).toBe(1);
		expect(finished.result.winningSide === 'landlord').toBe(
			finished.result.outSeat === finished.result.landlordSeat,
		);
	});
});

test('reports worst decision latency and simulation totals', () => {
	const latency = `${maxLatency.ms.toFixed(1)}ms at seed ${maxLatency.seed} phase ${maxLatency.phase} hand size ${maxLatency.handSize} profile ${maxLatency.profile}`;
	console.warn(
		`[fight-the-landlord sim] max suggestAction latency: ${latency}; ` +
			`total drive time ${totals.driveMs.toFixed(0)}ms for ${totals.seeds} seeds`,
	);
	console.warn(
		`[fight-the-landlord sim] totals: ${totals.deals} deals (${totals.redeals} redeals), ` +
			`${totals.landlordWins} landlord wins, ${totals.farmerWins} farmer wins, ` +
			`${totals.springs} springs, ${totals.antiSprings} anti-springs, ${totals.bombs} bombs/rockets`,
	);
	expect(totals.seeds).toBe(SEED_COUNT);
	expect(maxLatency.ms).toBeGreaterThanOrEqual(0);
});
