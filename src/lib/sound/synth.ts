/**
 * The shared Web Audio synth behind the site's synthesized table sounds.
 * Games own their recipes (short lists of tones and noise bursts, authored
 * with the `tone`/`noise` helpers); this module owns the lazy audio context,
 * the master volume, the noise buffer, the per-voice envelope and playback,
 * the user-gesture unlock path and the mute check. Muting is governed by the
 * shared site-wide preference in `../sound-preference`, read live on every
 * play/unlock. Everything degrades to silence when Web Audio is unavailable
 * (tests, old browsers) or the browser blocks playback.
 */

import { isSoundMuted } from '../sound-preference';

export interface Tone {
	kind: 'tone';
	wave: OscillatorType;
	freq: number;
	/** Glide target; the pitch slides there over the note. */
	toFreq?: number;
	at: number;
	dur: number;
	gain: number;
}

export interface Noise {
	kind: 'noise';
	/** Band-pass centre; sweeps to `toFreq` when given. */
	freq: number;
	toFreq?: number;
	q: number;
	at: number;
	dur: number;
	gain: number;
}

export type Voice = Tone | Noise;

export const tone = (
	freq: number,
	at: number,
	dur: number,
	gain: number,
	wave: OscillatorType = 'sine',
	toFreq?: number,
): Tone => ({ kind: 'tone', wave, freq, toFreq, at, dur, gain });

export const noise = (
	freq: number,
	at: number,
	dur: number,
	gain: number,
	q = 1,
	toFreq?: number,
): Noise => ({ kind: 'noise', freq, toFreq, q, at, dur, gain });

export type AudioContextLike = Pick<
	AudioContext,
	| 'currentTime'
	| 'state'
	| 'resume'
	| 'destination'
	| 'sampleRate'
	| 'createGain'
	| 'createOscillator'
	| 'createBufferSource'
	| 'createBiquadFilter'
	| 'createBuffer'
>;

export interface SynthOptions {
	createContext?: () => AudioContextLike | null;
	/** Master level, 0–1. */
	volume?: number;
	/** Overrides the shared mute preference (tests). */
	isMuted?: () => boolean;
}

export interface Synth {
	/** Play one recipe: a list of voices timed from the call. */
	playRecipe(voices: Voice[]): void;
	/** Create or resume the audio context from inside a user gesture. */
	unlock(): void;
}

export function defaultContext(): AudioContextLike | null {
	const scope = globalThis as unknown as {
		AudioContext?: new () => AudioContext;
		webkitAudioContext?: new () => AudioContext;
	};
	const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
	return Ctor ? new Ctor() : null;
}

export function createSynth(options: SynthOptions = {}): Synth {
	const createContext = options.createContext ?? defaultContext;
	const isMuted = options.isMuted ?? isSoundMuted;
	const volume = options.volume ?? 0.6;
	let context: AudioContextLike | null = null;
	let contextFailed = false;
	let master: GainNode | null = null;
	let noiseBuffer: AudioBuffer | null = null;

	function ensureContext(): AudioContextLike | null {
		if (context || contextFailed) return context;
		try {
			const ctx = createContext();
			if (!ctx) throw new Error('audio unavailable');
			const masterGain = ctx.createGain();
			masterGain.gain.value = volume;
			masterGain.connect(ctx.destination);
			master = masterGain;
			context = ctx;
			return ctx;
		} catch {
			// Setup is best-effort like playback: drop the partial context, fail once,
			// never retry — a sound effect is never worth breaking the game for.
			master = null;
			contextFailed = true;
			return null;
		}
	}

	function getNoise(ctx: AudioContextLike): AudioBuffer {
		if (noiseBuffer) return noiseBuffer;
		const length = Math.floor(ctx.sampleRate * 0.5);
		noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
		const data = noiseBuffer.getChannelData(0);
		for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
		return noiseBuffer;
	}

	function envelope(ctx: AudioContextLike, start: number, voice: Voice): GainNode {
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(0.0001, start);
		gain.gain.exponentialRampToValueAtTime(voice.gain, start + Math.min(0.01, voice.dur / 4));
		gain.gain.exponentialRampToValueAtTime(0.0001, start + voice.dur);
		gain.connect(master!);
		return gain;
	}

	function playVoice(ctx: AudioContextLike, base: number, voice: Voice): void {
		const start = base + voice.at;
		const end = start + voice.dur + 0.02;
		const gain = envelope(ctx, start, voice);
		if (voice.kind === 'tone') {
			const osc = ctx.createOscillator();
			osc.type = voice.wave;
			osc.frequency.setValueAtTime(voice.freq, start);
			if (voice.toFreq) osc.frequency.exponentialRampToValueAtTime(voice.toFreq, start + voice.dur);
			osc.connect(gain);
			osc.start(start);
			osc.stop(end);
			return;
		}
		const source = ctx.createBufferSource();
		source.buffer = getNoise(ctx);
		const filter = ctx.createBiquadFilter();
		filter.type = 'bandpass';
		filter.Q.value = voice.q;
		filter.frequency.setValueAtTime(voice.freq, start);
		if (voice.toFreq)
			filter.frequency.exponentialRampToValueAtTime(voice.toFreq, start + voice.dur);
		source.connect(filter);
		filter.connect(gain);
		source.start(start);
		source.stop(end);
	}

	return {
		playRecipe(voices) {
			if (isMuted() || voices.length === 0) return;
			const ctx = ensureContext();
			if (!ctx) return;
			try {
				if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
				const base = ctx.currentTime + 0.01;
				for (const voice of voices) playVoice(ctx, base, voice);
			} catch {
				// A sound effect is never worth breaking the game for.
			}
		},
		unlock() {
			if (isMuted()) return;
			const ctx = ensureContext();
			if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
		},
	};
}
