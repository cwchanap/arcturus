import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { bindAchievementToast, initAchievementToast } from './achievement-toast';

type MockElement = {
	textContent: string;
	isConnected: boolean;
	hidden: boolean;
	classList: {
		add: (...classes: string[]) => void;
		remove: (...classes: string[]) => void;
		has: (cls: string) => boolean;
	};
};

const createMockElement = (): MockElement => {
	const classes = new Set<string>();
	return {
		textContent: '',
		isConnected: true,
		// Mirrors the shipped markup: the idle toast starts [hidden].
		hidden: true,
		classList: {
			add: (...newClasses: string[]) => {
				for (const cls of newClasses) classes.add(cls);
			},
			remove: (...removeClasses: string[]) => {
				for (const cls of removeClasses) classes.delete(cls);
			},
			has: (cls: string) => classes.has(cls),
		},
	};
};

type ToastMocks = {
	toast: MockElement;
	icon: MockElement;
	name: MockElement;
	announcer: MockElement;
};

// Mirrors the shipped markup: toast idle [hidden], the always-mounted live
// region never hidden.
const createToastMocks = (): ToastMocks => {
	const announcer = createMockElement();
	announcer.hidden = false;
	return {
		toast: createMockElement(),
		icon: createMockElement(),
		name: createMockElement(),
		announcer,
	};
};

const bindMocks = (mocks: ToastMocks) => ({
	toast: mocks.toast as unknown as HTMLElement,
	icon: mocks.icon as unknown as HTMLElement,
	name: mocks.name as unknown as HTMLElement,
	announcer: mocks.announcer as unknown as HTMLElement,
});

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const happyWindow = new Window();

beforeAll(() => {
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: happyWindow,
	});
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: happyWindow.document,
	});
});

afterAll(() => {
	happyWindow.close();
	if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
	else Reflect.deleteProperty(globalThis, 'window');
	if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
	else Reflect.deleteProperty(globalThis, 'document');
});

describe('initAchievementToast', () => {
	test('starts idle: empty announcer, nothing announced before a grant', () => {
		const mocks = createToastMocks();

		initAchievementToast(() => bindMocks(mocks));

		// No placeholder copy in the live region before any grant arrives.
		expect(mocks.announcer.textContent).toBe('');
		expect(mocks.toast.hidden).toBe(true);
	});

	test('shows toast, sets text, and announces the named grant', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		try {
			const mocks = createToastMocks();

			const { enqueue } = initAchievementToast(() => bindMocks(mocks));

			enqueue([{ id: 'high_roller', icon: '🏆' }]);

			expect(mocks.icon.textContent).toBe('🏆');
			expect(mocks.name.textContent).toBe('High Roller');
			expect(mocks.announcer.textContent).toBe('🏆 Achievement Unlocked: High Roller');
			expect(mocks.toast.classList.has('opacity-100')).toBe(true);
			expect(mocks.toast.classList.has('translate-y-0')).toBe(true);
			// Showing a named grant reveals the initially-hidden markup.
			expect(mocks.toast.hidden).toBe(false);
		} finally {
			global.setTimeout = originalSetTimeout;
		}
	});

	test('forces a reflow after revealing before applying the transition classes', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		try {
			const mocks = createToastMocks();
			const events: string[] = [];
			Object.defineProperty(mocks.toast, 'offsetWidth', {
				configurable: true,
				get: () => {
					events.push(
						`reflow:hidden=${mocks.toast.hidden}:opacity100=${mocks.toast.classList.has('opacity-100')}`,
					);
					return 0;
				},
			});
			const originalRemove = mocks.toast.classList.remove;
			mocks.toast.classList.remove = (...classes: string[]) => {
				events.push('remove-idle-classes');
				originalRemove(...classes);
			};

			const { enqueue } = initAchievementToast(() => bindMocks(mocks));
			enqueue([{ id: 'high_roller', icon: '🏆' }]);

			expect(events).toEqual(['reflow:hidden=false:opacity100=false', 'remove-idle-classes']);
		} finally {
			global.setTimeout = originalSetTimeout;
		}
	});

	test('resolves the displayed name from the document locale using id/icon-only entries', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;
		happyWindow.document.documentElement.dataset.locale = 'ja';

		try {
			const mocks = createToastMocks();

			const { enqueue } = initAchievementToast(() => bindMocks(mocks));

			enqueue([{ id: 'high_roller', icon: '🏆' }]);

			expect(mocks.icon.textContent).toBe('🏆');
			expect(mocks.name.textContent).toBe('ハイローラー');
			expect(mocks.announcer.textContent).toBe('🏆 実績アンロック: ハイローラー');
		} finally {
			delete happyWindow.document.documentElement.dataset.locale;
			global.setTimeout = originalSetTimeout;
		}
	});

	test('hides toast after timeout callbacks run and clears the announcer', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		try {
			const mocks = createToastMocks();

			const { enqueue } = initAchievementToast(() => bindMocks(mocks));

			enqueue([{ id: 'high_roller', icon: '🏆' }]);
			expect(mocks.announcer.textContent).not.toBe('');

			const calledTimers = new Set<number>();
			let hideToastIndex = -1;
			for (let i = 0; i < timers.length; i++) {
				const hadHidden = mocks.toast.classList.has('opacity-0');
				timers[i]();
				calledTimers.add(i);
				if (!hadHidden && mocks.toast.classList.has('opacity-0')) {
					hideToastIndex = i;
					break;
				}
			}

			expect(hideToastIndex).not.toBe(-1);
			expect(mocks.toast.classList.has('opacity-0')).toBe(true);
			expect(mocks.toast.classList.has('translate-y-4')).toBe(true);

			expect(timers.length).toBe(2);
			// Find a timer that hasn't been called yet
			let finishToastIndex = -1;
			for (let i = 0; i < timers.length; i++) {
				if (!calledTimers.has(i)) {
					finishToastIndex = i;
					break;
				}
			}
			// If all timers were called, there's nothing to finish
			if (finishToastIndex !== -1) {
				const finishToast = timers[finishToastIndex];
				expect(finishToast).toBeDefined();
				finishToast();
			}

			expect(mocks.icon.textContent).toBe('');
			expect(mocks.name.textContent).toBe('');
			// Back at idle the live region is empty again, so the next grant
			// re-announces.
			expect(mocks.announcer.textContent).toBe('');
			expect(mocks.toast.classList.has('opacity-100')).toBe(false);
			expect(mocks.toast.classList.has('translate-y-0')).toBe(false);
			// The toast returns to the [hidden] idle state once the queue clears.
			expect(mocks.toast.hidden).toBe(true);
		} finally {
			global.setTimeout = originalSetTimeout;
		}
	});

	test('clears the announcer on every fade so queued grants announce fresh', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		try {
			const mocks = createToastMocks();

			const { enqueue } = initAchievementToast(() => bindMocks(mocks));

			enqueue([
				{ id: 'high_roller', icon: '🏆' },
				{ id: 'big_score', icon: '💎' },
			]);
			expect(mocks.announcer.textContent).toBe('🏆 Achievement Unlocked: High Roller');

			// First hide: the fade starts and the live region empties even
			// though another grant is still queued.
			timers[0]();
			expect(mocks.toast.classList.has('opacity-0')).toBe(true);
			expect(mocks.announcer.textContent).toBe('');

			// Fade completes: the queued grant reveals and announces fresh.
			timers[1]();
			expect(mocks.name.textContent).toBe('Big Score');
			expect(mocks.announcer.textContent).toBe('💎 Achievement Unlocked: Big Score');

			// Second hide clears the announcer again.
			timers[2]();
			expect(mocks.announcer.textContent).toBe('');

			// Queue drained: full idle reset, including [hidden].
			timers[3]();
			expect(mocks.icon.textContent).toBe('');
			expect(mocks.name.textContent).toBe('');
			expect(mocks.announcer.textContent).toBe('');
			expect(mocks.toast.hidden).toBe(true);
		} finally {
			global.setTimeout = originalSetTimeout;
		}
	});

	test('dispose mid-show restores idle: hidden toast, idle classes, empty announcer', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		try {
			const mocks = createToastMocks();

			const { enqueue, dispose } = initAchievementToast(() => bindMocks(mocks));

			enqueue([{ id: 'high_roller', icon: '🏆' }]);
			expect(mocks.toast.hidden).toBe(false);
			expect(mocks.announcer.textContent).toBe('🏆 Achievement Unlocked: High Roller');

			// Dispose while the toast is on screen (no timer callbacks run).
			dispose();

			expect(mocks.toast.hidden).toBe(true);
			expect(mocks.toast.classList.has('opacity-0')).toBe(true);
			expect(mocks.toast.classList.has('pointer-events-none')).toBe(true);
			expect(mocks.toast.classList.has('translate-y-4')).toBe(true);
			expect(mocks.toast.classList.has('opacity-100')).toBe(false);
			expect(mocks.toast.classList.has('translate-y-0')).toBe(false);
			expect(mocks.icon.textContent).toBe('');
			expect(mocks.name.textContent).toBe('');
			expect(mocks.announcer.textContent).toBe('');

			// Pending timers were cancelled: running the captured callbacks must
			// not throw or resurrect state.
			for (const callback of timers) {
				expect(() => callback()).not.toThrow();
			}
			expect(mocks.toast.hidden).toBe(true);
		} finally {
			global.setTimeout = originalSetTimeout;
		}
	});
});

describe('bindAchievementToast', () => {
	test('binds without an announcer: visual toast still works, no throw', () => {
		const originalSetTimeout = global.setTimeout;
		const timers: Array<() => void> = [];
		global.setTimeout = ((callback: () => void) => {
			timers.push(callback);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;

		const doc = happyWindow.document;
		const toast = doc.createElement('div');
		toast.id = 'achievement-toast';
		toast.hidden = true;
		const icon = doc.createElement('span');
		icon.id = 'achievement-icon';
		const name = doc.createElement('span');
		name.id = 'achievement-name';
		const created = [toast, icon, name];
		let controller: ReturnType<typeof bindAchievementToast> = null;
		try {
			for (const element of created) doc.body.appendChild(element);

			// Visual markup mounted, but no #achievement-announcer live region.
			controller = bindAchievementToast(doc as unknown as Document);

			expect(controller).not.toBeNull();
			expect(() => controller!.enqueue([{ id: 'high_roller', icon: '🏆' }])).not.toThrow();
			// The visual toast still reveals with the localized grant name.
			expect(icon.textContent).toBe('🏆');
			expect(name.textContent).toBe('High Roller');
			expect(toast.classList.contains('opacity-100')).toBe(true);
			expect(toast.hidden).toBe(false);
		} finally {
			controller?.dispose();
			for (const element of created) element.remove();
			global.setTimeout = originalSetTimeout;
		}
	});
});
