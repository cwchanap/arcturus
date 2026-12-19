import { describe, expect, test } from 'bun:test';
import { SFX_RECIPES as BIG_TWO_RECIPES } from '../big-two/sound';
import { SFX_RECIPES, createLandlordSound, type LandlordSfx } from './sound';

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

describe('fight the landlord sound', () => {
	test('every effect has a recipe', () => {
		for (const [name, voices] of Object.entries(SFX_RECIPES)) {
			expect(voices.length, name).toBeGreaterThan(0);
			for (const voice of voices) expect(voice.dur, name).toBeGreaterThan(0);
		}
	});

	test('recipes are the table\u2019s own, not Big Two\u2019s', () => {
		for (const name of ['deal', 'play', 'pass', 'win', 'lose'] as const) {
			expect(JSON.stringify(SFX_RECIPES[name]), name).not.toEqual(
				JSON.stringify(BIG_TWO_RECIPES[name]),
			);
		}
	});

	test('plays an effect through one shared context', () => {
		const ctx = fakeContext();
		const sound = createLandlordSound({ createContext: ctx.make });
		sound.play('win');
		sound.play('bomb');
		expect(ctx.created.contexts).toBe(1);
		expect(ctx.created.oscillators).toBeGreaterThan(0);
		expect(ctx.created.noises).toBeGreaterThan(0);
	});

	test('gates playback and unlock on the shared mute preference', () => {
		const ctx = fakeContext();
		let muted = true;
		const sound = createLandlordSound({ createContext: ctx.make, isMuted: () => muted });
		sound.play('play');
		sound.unlock();
		expect(ctx.created.contexts).toBe(0);
		expect(ctx.created.resumes).toBe(0);

		muted = false;
		sound.unlock();
		expect(ctx.created.contexts).toBe(1);
		sound.play('deal');
		expect(ctx.created.contexts).toBe(1);
	});

	test('resumes a suspended context from a gesture', () => {
		const ctx = fakeContext('suspended');
		const sound = createLandlordSound({ createContext: ctx.make });
		sound.unlock();
		expect(ctx.created.resumes).toBe(1);
	});

	test('stays silent without Web Audio', () => {
		const sound = createLandlordSound({ createContext: () => null });
		const all = Object.keys(SFX_RECIPES) as LandlordSfx[];
		expect(() => all.forEach((name) => sound.play(name))).not.toThrow();
	});
});
