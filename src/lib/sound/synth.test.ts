import { describe, expect, test } from 'bun:test';
import { createSynth, noise, tone } from './synth';

function fakeContext(state: AudioContextState = 'running') {
	const param = () => ({
		value: 0,
		setValueAtTime: () => {},
		exponentialRampToValueAtTime: () => {},
	});
	const node = () => ({ connect: () => {}, start: () => {}, stop: () => {} });
	const created = { oscillators: 0, noises: 0, resumes: 0, contexts: 0 };
	const make = () => {
		created.contexts++;
		return {
			currentTime: 0,
			state,
			sampleRate: 8000,
			destination: {},
			resume: async () => {
				created.resumes++;
			},
			createGain: () => ({ ...node(), gain: param() }),
			createOscillator: () => {
				created.oscillators++;
				return { ...node(), type: 'sine', frequency: param() };
			},
			createBufferSource: () => {
				created.noises++;
				return { ...node(), buffer: null };
			},
			createBiquadFilter: () => ({ ...node(), type: 'bandpass', Q: param(), frequency: param() }),
			createBuffer: (_channels: number, length: number) => {
				const data = new Float32Array(length);
				return { getChannelData: () => data };
			},
		};
	};
	return { created, make: make as unknown as () => AudioContext };
}

describe('synth', () => {
	test('plays a recipe through one lazily created shared context', () => {
		const ctx = fakeContext();
		const synth = createSynth({ createContext: ctx.make });
		synth.playRecipe([tone(440, 0, 0.1, 0.2), noise(2000, 0.05, 0.05, 0.3)]);
		synth.playRecipe([tone(880, 0, 0.1, 0.2)]);
		expect(ctx.created.contexts).toBe(1);
		expect(ctx.created.oscillators).toBe(2);
		expect(ctx.created.noises).toBe(1);
	});

	test('gates playback and unlock on the live mute check', () => {
		const ctx = fakeContext('suspended');
		let muted = true;
		const synth = createSynth({ createContext: ctx.make, isMuted: () => muted });
		synth.playRecipe([tone(440, 0, 0.1, 0.2)]);
		synth.unlock();
		expect(ctx.created.contexts).toBe(0);

		muted = false;
		synth.unlock();
		expect(ctx.created.resumes).toBe(1);
	});

	test('stays silent when Web Audio is unavailable', () => {
		const synth = createSynth({ createContext: () => null });
		expect(() => synth.playRecipe([tone(440, 0, 0.1, 0.2)])).not.toThrow();
		expect(() => synth.unlock()).not.toThrow();
	});
});
