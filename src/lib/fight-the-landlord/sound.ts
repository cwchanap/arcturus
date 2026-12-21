/**
 * Fight the Landlord table sound effects, synthesized with Web Audio — no
 * audio files. The recipes are the table's own (card fan, slaps, passes,
 * bomb and rocket bursts and the chip stakes' win/lose cues); the shared
 * playback machinery lives in `../sound/synth`.
 */

import { createSynth, noise, tone, type AudioContextLike, type Voice } from '../sound/synth';

export type LandlordSfx = 'deal' | 'play' | 'pass' | 'bomb' | 'rocket' | 'win' | 'lose';

// Melodic anchors: the win climbs a bright C major; the lose sinks from E4
// through the low-A anchor down to E3.
const C5 = 523.25;
const E5 = 659.26;
const G5 = 783.99;
const C6 = 1046.5;
const E4 = 329.63;
const A3 = 220;
const E3 = 164.81;

export const SFX_RECIPES: Record<LandlordSfx, Voice[]> = {
	// Twenty cards flying out at once: four quick swishes rising in pitch.
	deal: [
		noise(1400, 0, 0.07, 0.34, 0.9, 900),
		noise(1650, 0.08, 0.07, 0.32, 0.9, 1050),
		noise(1900, 0.16, 0.08, 0.3, 0.9, 1200),
		noise(2150, 0.24, 0.1, 0.28, 0.9, 1400),
	],
	// A card slapped onto the felt: a deep thump under a crisp snap.
	play: [tone(120, 0, 0.1, 0.5, 'sine', 70), noise(2100, 0.015, 0.05, 0.3, 1.2, 1000)],
	// "Pass": one airy sweep falling away from the table.
	pass: [noise(1500, 0, 0.2, 0.3, 0.7, 500)],
	// A bomb: a sub boom with a dirty crack on top.
	bomb: [
		tone(180, 0, 0.35, 0.5, 'sine', 55),
		noise(400, 0, 0.18, 0.4, 0.6, 120),
		noise(2600, 0.02, 0.06, 0.25, 1.5, 800),
	],
	// The rocket: a whoosh climbing into a high shimmer.
	rocket: [
		noise(500, 0, 0.4, 0.3, 0.8, 3200),
		tone(E4, 0.05, 0.42, 0.2, 'sawtooth', 880),
		tone(C6, 0.36, 0.18, 0.16, 'triangle'),
	],
	// Chips raked in: a rising C-major ping with bite.
	win: [
		tone(C5, 0, 0.13, 0.2, 'square'),
		tone(E5, 0.09, 0.13, 0.17, 'square'),
		tone(G5, 0.18, 0.13, 0.17, 'square'),
		tone(C6, 0.27, 0.45, 0.22, 'triangle'),
	],
	// Chips surrendered: two sine tones sinking from E4 through the low A
	// down to E3.
	lose: [tone(E4, 0, 0.22, 0.18, 'sine', A3), tone(A3, 0.2, 0.42, 0.16, 'sine', E3)],
};

export interface LandlordSoundOptions {
	createContext?: () => AudioContextLike | null;
	/** Master level, 0–1. */
	volume?: number;
	/** Overrides the shared mute preference (tests). */
	isMuted?: () => boolean;
}

export interface LandlordSound {
	play(sfx: LandlordSfx): void;
	/** Create or resume the audio context from inside a user gesture. */
	unlock(): void;
}

export function createLandlordSound(options: LandlordSoundOptions = {}): LandlordSound {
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
export const landlordSound = createLandlordSound();
