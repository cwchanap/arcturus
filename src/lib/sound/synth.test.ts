import { describe, expect, test } from 'bun:test';
import { createSynth, noise, tone } from './synth';

function fakeContext(state: AudioContextState = 'running', failGain = false) {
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
			createGain: () => {
				if (failGain) throw new Error('createGain failed');
				return { ...node(), gain: param() };
			},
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

	test('playRecipe stays silent when master-gain setup throws', () => {
		const ctx = fakeContext('running', true);
		const synth = createSynth({ createContext: ctx.make });
		expect(() => synth.playRecipe([tone(440, 0, 0.1, 0.2)])).not.toThrow();
		expect(ctx.created.oscillators).toBe(0);
		expect(ctx.created.noises).toBe(0);
	});

	test('unlock stays silent when master-gain setup throws', () => {
		const ctx = fakeContext('running', true);
		const synth = createSynth({ createContext: ctx.make });
		expect(() => synth.unlock()).not.toThrow();
		expect(ctx.created.resumes).toBe(0);
	});

	test('a failed context is never retried and the healthy path keeps one context', () => {
		const failing = fakeContext('running', true);
		const failedSynth = createSynth({ createContext: failing.make });
		failedSynth.playRecipe([tone(440, 0, 0.1, 0.2)]);
		failedSynth.unlock();
		failedSynth.playRecipe([tone(880, 0, 0.1, 0.2)]);
		expect(failing.created.contexts).toBe(1);

		const healthy = fakeContext();
		const synth = createSynth({ createContext: healthy.make });
		synth.playRecipe([tone(440, 0, 0.1, 0.2)]);
		synth.unlock();
		synth.playRecipe([noise(2000, 0.05, 0.05, 0.3)]);
		expect(healthy.created.contexts).toBe(1);
		expect(healthy.created.oscillators).toBe(1);
		expect(healthy.created.noises).toBe(1);
	});
});
