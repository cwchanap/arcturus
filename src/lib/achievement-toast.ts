import type { AchievementId } from './achievements/types';
import { getDocumentLocale } from './i18n/locale';
import { getAchievementName } from './i18n/messages/achievements';

export type AchievementToastEntry = {
	id: AchievementId;
	icon: string;
};

export type AchievementToastElements = {
	toast: HTMLElement | null;
	icon: HTMLElement | null;
	name: HTMLElement | null;
	announcer: HTMLElement | null;
};

export type AchievementToastOptions = {
	showDurationMs?: number;
	transitionDurationMs?: number;
};

export type AchievementToastController = {
	enqueue: (achievements: AchievementToastEntry[]) => void;
	dispose: () => void;
};

export function initAchievementToast(
	getElements: () => AchievementToastElements,
	options: AchievementToastOptions = {},
): AchievementToastController {
	const { showDurationMs = 4000, transitionDurationMs = 300 } = options;
	const queue: AchievementToastEntry[] = [];
	let isShowing = false;
	let isDisposed = false;
	const timeoutIds: number[] = [];

	const clearPendingTimeouts = () => {
		timeoutIds.forEach((id) => clearTimeout(id as unknown as number));
		timeoutIds.length = 0;
	};

	const safeGetElements = (): {
		toast: HTMLElement;
		icon: HTMLElement;
		name: HTMLElement;
		announcer: HTMLElement;
	} | null => {
		const { toast, icon, name, announcer } = getElements();
		if (toast === null || icon === null || name === null || announcer === null) return null;
		if (!toast.isConnected || !icon.isConnected || !name.isConnected || !announcer.isConnected)
			return null;
		return { toast, icon, name, announcer };
	};

	const showNextToast = () => {
		if (isDisposed || isShowing || queue.length === 0) return;

		const elements = safeGetElements();
		if (!elements) {
			queue.length = 0;
			isShowing = false;
			return;
		}

		const { toast, icon, name, announcer } = elements;
		const achievement = queue.shift();
		if (!achievement) return;
		isShowing = true;

		const displayName = getAchievementName(getDocumentLocale(), achievement.id);
		icon.textContent = achievement.icon;
		name.textContent = displayName;
		// Announce through the always-mounted live region: the visual toast is
		// [hidden] at this moment, so it cannot relay the announcement itself.
		announcer.textContent = `${achievement.icon} ${displayName}`;

		// A named grant is on screen: reveal the initially-hidden markup.
		toast.hidden = false;
		toast.classList.remove('opacity-0', 'pointer-events-none', 'translate-y-4');
		toast.classList.add('opacity-100', 'translate-y-0');

		const hideTimeoutId = setTimeout(() => {
			if (isDisposed) return;

			const currentElements = safeGetElements();
			if (!currentElements) {
				isShowing = false;
				queue.length = 0;
				return;
			}

			const { toast: currentToast, icon: _currentIcon, name: _currentName } = currentElements;

			currentToast.classList.add('opacity-0', 'pointer-events-none', 'translate-y-4');
			currentToast.classList.remove('opacity-100', 'translate-y-0');

			const nextTimeoutId = setTimeout(() => {
				if (isDisposed) return;

				isShowing = false;
				if (queue.length === 0) {
					const finalElements = safeGetElements();
					if (finalElements) {
						finalElements.icon.textContent = '';
						finalElements.name.textContent = '';
						// Empty the announcer so the next grant re-announces.
						finalElements.announcer.textContent = '';
						finalElements.toast.classList.add('opacity-0', 'pointer-events-none', 'translate-y-4');
						finalElements.toast.classList.remove('opacity-100', 'translate-y-0');
						// Fade finished: return to the [hidden] idle state.
						finalElements.toast.hidden = true;
					}
				}
				showNextToast();
			}, transitionDurationMs);
			timeoutIds.push(nextTimeoutId as unknown as number);
		}, showDurationMs);
		timeoutIds.push(hideTimeoutId as unknown as number);
	};

	return {
		enqueue: (achievements: AchievementToastEntry[]) => {
			if (isDisposed) return;
			queue.push(...achievements);
			showNextToast();
		},
		dispose: () => {
			isDisposed = true;
			clearPendingTimeouts();
			queue.length = 0;
			isShowing = false;
			// No timeout survives to hide the toast, so reset it here: idle
			// classes, [hidden], and an empty announcer.
			const elements = safeGetElements();
			if (elements) {
				elements.icon.textContent = '';
				elements.name.textContent = '';
				elements.announcer.textContent = '';
				elements.toast.classList.add('opacity-0', 'pointer-events-none', 'translate-y-4');
				elements.toast.classList.remove('opacity-100', 'translate-y-0');
				elements.toast.hidden = true;
			}
		},
	};
}

/**
 * Wire the shared AchievementToast markup (mounted once by CasinoLayout) to
 * the 'achievement-earned' window event that settlement layers dispatch.
 * Returns null when the markup is absent so non-casino hosts stay silent.
 */
export function bindAchievementToast(
	root: Pick<Document, 'getElementById'> = document,
): AchievementToastController | null {
	const toast = root.getElementById('achievement-toast');
	const icon = root.getElementById('achievement-icon');
	const name = root.getElementById('achievement-name');
	const announcer = root.getElementById('achievement-announcer');
	if (!toast || !icon || !name || !announcer) return null;

	const controller = initAchievementToast(() => ({ toast, icon, name, announcer }));
	window.addEventListener('achievement-earned', (event: Event) => {
		const { achievements } = (event as CustomEvent<{ achievements: AchievementToastEntry[] }>)
			.detail;
		if (Array.isArray(achievements)) controller.enqueue(achievements);
	});
	return controller;
}
