/**
 * Poker table sound effects, synthesized with Web Audio — the poker table
 * itself ships no audio files (the clips under `public/audio/fx/` belong to
 * the site-wide big-win celebration). Each effect is a short recipe of tones
 * and noise bursts; the shared playback machinery lives in `../sound/synth`.
 */

import { createSynth, noise, tone, type AudioContextLike, type Voice } from '../sound/synth';

export type PokerSfx =
	| 'deal'
	| 'flip'
	| 'check'
	| 'chips'
	| 'raise'
	| 'allIn'
	| 'fold'
	| 'turn'
	| 'tick'
	| 'win'
	| 'bigWin'
	| 'lose'
	| 'callout'
	| 'missionReady'
	| 'claim';

/** A card snapping onto felt: a short bright noise flick. */
const flick = (at: number, gain = 0.5) => noise(3200, at, 0.06, gain, 0.8, 1800);
/** One clay chip landing on another. */
const clack = (at: number, gain = 0.35) => [
	tone(2350, at, 0.05, gain, 'triangle', 1900),
	noise(5200, at, 0.03, gain * 0.6, 2),
];

// Notes for the melodic cues (C major around C5).
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.5;

export const SFX_RECIPES: Record<PokerSfx, Voice[]> = {
	deal: [flick(0), flick(0.09), flick(0.18, 0.4)],
	flip: [flick(0, 0.45), noise(1400, 0.02, 0.08, 0.2, 0.7)],
	check: [tone(180, 0, 0.07, 0.6, 'sine', 120), tone(180, 0.11, 0.07, 0.5, 'sine', 120)],
	chips: [...clack(0), ...clack(0.07, 0.28), ...clack(0.13, 0.22)],
	raise: [...clack(0), ...clack(0.05, 0.3), ...clack(0.1, 0.3), ...clack(0.16, 0.25)],
	allIn: [
		...clack(0),
		...clack(0.04, 0.3),
		...clack(0.08, 0.3),
		...clack(0.12, 0.3),
		...clack(0.17, 0.28),
		tone(98, 0.05, 0.4, 0.35, 'triangle', 82),
	],
	fold: [noise(900, 0, 0.22, 0.35, 0.6, 2600)],
	turn: [tone(E6, 0, 0.35, 0.18), tone(C6, 0.12, 0.45, 0.16)],
	tick: [tone(1600, 0, 0.04, 0.22, 'square')],
	win: [
		tone(C5, 0, 0.16, 0.22, 'triangle'),
		tone(E5, 0.1, 0.16, 0.22, 'triangle'),
		tone(G5, 0.2, 0.16, 0.22, 'triangle'),
		tone(C6, 0.3, 0.5, 0.26, 'triangle'),
		...clack(0.32, 0.25),
		...clack(0.4, 0.2),
	],
	bigWin: [
		tone(C5, 0, 0.14, 0.22, 'triangle'),
		tone(E5, 0.08, 0.14, 0.22, 'triangle'),
		tone(G5, 0.16, 0.14, 0.22, 'triangle'),
		tone(C6, 0.24, 0.14, 0.24, 'triangle'),
		tone(E6, 0.32, 0.7, 0.24, 'triangle'),
		tone(G5, 0.32, 0.7, 0.16, 'sine'),
		...clack(0.36, 0.3),
		...clack(0.42, 0.25),
		...clack(0.48, 0.25),
		...clack(0.55, 0.2),
	],
	lose: [tone(G5 / 2, 0, 0.25, 0.2, 'triangle'), tone(E5 / 2, 0.18, 0.45, 0.18, 'triangle', 300)],
	callout: [tone(G5, 0, 0.12, 0.16), tone(C6, 0.07, 0.12, 0.16), tone(E6, 0.14, 0.4, 0.18)],
	missionReady: [
		tone(E6, 0, 0.18, 0.14),
		tone(G5 * 2, 0.08, 0.18, 0.12),
		tone(C6 * 2, 0.16, 0.4, 0.12),
	],
	claim: [tone(1975, 0, 0.08, 0.2, 'square'), tone(2637, 0.07, 0.35, 0.2, 'square')],
};

export interface PokerSoundOptions {
	createContext?: () => AudioContextLike | null;
	/** Master level, 0–1. */
	volume?: number;
	/** Overrides the shared mute preference (tests). */
	isMuted?: () => boolean;
}

export interface PokerSound {
	play(sfx: PokerSfx): void;
	/** Create or resume the audio context from inside a user gesture. */
	unlock(): void;
}

export function createPokerSound(options: PokerSoundOptions = {}): PokerSound {
	const synth = createSynth(options);
	return {
		play(sfx) {
			synth.playRecipe(SFX_RECIPES[sfx]);
		},
		unlock() {
			synth.unlock();
		},
	};
}

/** The table's shared sound player. */
export const pokerSound = createPokerSound();
