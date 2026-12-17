/**
 * Big Two table sound effects, synthesized with Web Audio — no audio files.
 * The recipes are the table's own (card fan, slaps, passes and the chip
 * stakes' win/lose cues); the shared playback machinery lives in
 * `../sound/synth`.
 */

import { createSynth, noise, tone, type AudioContextLike, type Voice } from '../sound/synth';

export type BigTwoSfx = 'deal' | 'play' | 'pass' | 'win' | 'lose';

// Melodic anchors: the win climbs a bright G major, the lose sinks to a low G.
const G3 = 196;
const D4 = 293.66;
const G4 = 392;
const B4 = 493.88;
const D5 = 587.33;
const G5 = 783.99;

export const SFX_RECIPES: Record<BigTwoSfx, Voice[]> = {
	// Thirteen cards fanning out: three quick swishes, dimming as the fan lands.
	deal: [
		noise(2600, 0, 0.08, 0.4, 0.9, 1500),
		noise(2300, 0.09, 0.08, 0.34, 0.9, 1250),
		noise(2000, 0.18, 0.1, 0.28, 0.9, 1000),
	],
	// A card slapped onto the felt: a soft thump under a bright snap.
	play: [tone(160, 0, 0.09, 0.5, 'sine', 100), noise(1900, 0.015, 0.05, 0.3, 1.2, 850)],
	// Cards pushed aside: one airy sweep rising away from the table.
	pass: [noise(650, 0, 0.2, 0.3, 0.7, 2300)],
	// Chips raked in: a rising G-major ping with bite.
	win: [
		tone(G4, 0, 0.13, 0.2, 'square'),
		tone(B4, 0.09, 0.13, 0.17, 'square'),
		tone(D5, 0.18, 0.13, 0.17, 'square'),
		tone(G5, 0.27, 0.45, 0.22, 'triangle'),
	],
	// Chips surrendered: two sine tones sinking to that low G.
	lose: [tone(D4, 0, 0.22, 0.18, 'sine', 261.63), tone(G3, 0.2, 0.42, 0.16, 'sine', 110)],
};

export interface BigTwoSoundOptions {
	createContext?: () => AudioContextLike | null;
	/** Master level, 0–1. */
	volume?: number;
	/** Overrides the shared mute preference (tests). */
	isMuted?: () => boolean;
}

export interface BigTwoSound {
	play(sfx: BigTwoSfx): void;
	/** Create or resume the audio context from inside a user gesture. */
	unlock(): void;
}

export function createBigTwoSound(options: BigTwoSoundOptions = {}): BigTwoSound {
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
export const bigTwoSound = createBigTwoSound();
