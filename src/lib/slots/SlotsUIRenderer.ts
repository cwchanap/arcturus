import { getDocumentLocale } from '../i18n/locale';
import { formatChips } from '../i18n/messages/common';
import { slotsTranslator, getSlotsSymbolLabel, formatSlotsNet } from '../i18n/messages/slots';
import { formatWholeNumber } from '../formatting';
import {
	MAX_HISTORY,
	NUM_REELS,
	NUM_ROWS,
	PAYLINES,
	SYMBOLS,
	getSpinDurationMs,
	getSymbolArtSrc,
} from './constants';
import type { LineWin, ReelGrid, SpinResult, SlotSettings } from './types';

export class SlotsUIRenderer {
	private readonly locale = getDocumentLocale();
	private readonly t = slotsTranslator(this.locale);
	setSpinEnabled(enabled: boolean): void {
		const btn = document.getElementById('btn-spin') as HTMLButtonElement | null;
		if (btn) btn.disabled = !enabled;
	}

	renderBalance(balance: number): void {
		const el = document.getElementById('chip-balance');
		if (el) el.textContent = formatChips(balance, this.locale);
	}

	renderBet(bet: number): void {
		const el = document.getElementById('current-bet');
		if (el) el.textContent = formatChips(bet, this.locale);
		document.querySelectorAll<HTMLButtonElement>('.bet-chip').forEach((chip) => {
			const active = Number(chip.dataset.bet) === bet;
			chip.classList.toggle('selected', active);
			chip.setAttribute('aria-pressed', active ? 'true' : 'false');
		});
	}

	renderGrid(grid: ReelGrid): void {
		for (let reel = 0; reel < NUM_REELS; reel++) {
			for (let row = 0; row < NUM_ROWS; row++) {
				const cell = document.querySelector<HTMLElement>(
					`.symbol-cell[data-reel="${reel}"][data-row="${row}"]`,
				);
				if (!cell) continue;
				const id = grid[reel][row];
				const glyph = cell.querySelector<HTMLElement>('.symbol-glyph');
				if (glyph) glyph.textContent = getSlotsSymbolLabel(this.locale, id);
				const fallback = cell.querySelector<HTMLElement>('.symbol-fallback');
				if (fallback) fallback.textContent = SYMBOLS[id].glyph;
				const art = cell.querySelector<HTMLImageElement>('.symbol-art');
				if (art) this.setSymbolArt(cell, art, getSymbolArtSrc(id));
			}
		}
	}

	/**
	 * An `<img>` keeps painting its old picture while a new `src` loads, which
	 * would show a stale symbol as the settled result. Until the new art is
	 * ready, the cell shows its compact symbol glyph instead; if the art never
	 * loads, the glyph stays.
	 */
	private setSymbolArt(cell: HTMLElement, art: HTMLImageElement, src: string) {
		const showArt = (ready: boolean) => cell.classList.toggle('art-pending', !ready);
		// A load event queued by the previous src must not reveal a still-loading image.
		art.onload = () =>
			showArt(art.getAttribute('src') === src && art.complete && art.naturalWidth > 0);
		art.setAttribute('src', src);
		showArt(art.complete && art.naturalWidth > 0);
	}

	/** If the starting cherry art fails before the first spin, show its glyph instead of a blank cell. */
	watchInitialArt(): void {
		document.querySelectorAll<HTMLElement>('.symbol-cell').forEach((cell) => {
			const art = cell.querySelector<HTMLImageElement>('.symbol-art');
			if (!art) return;
			const fail = () => cell.classList.add('art-pending');
			art.onerror = fail;
			if (art.complete && art.naturalWidth === 0) fail();
		});
	}

	clearHighlight(): void {
		document.querySelectorAll('.symbol-cell.win').forEach((c) => c.classList.remove('win'));
		document.querySelectorAll('.slots-line.win').forEach((c) => c.classList.remove('win'));
	}

	highlightWins(lineWins: LineWin[]): void {
		this.clearHighlight();
		for (const win of lineWins) {
			document
				.querySelector(`.slots-line[data-payline="${win.paylineIndex}"]`)
				?.classList.add('win');
			const payline = PAYLINES[win.paylineIndex];
			for (let reel = 0; reel < win.count; reel++) {
				const row = payline[reel];
				const cell = document.querySelector<HTMLElement>(
					`.symbol-cell[data-reel="${reel}"][data-row="${row}"]`,
				);
				cell?.classList.add('win');
			}
		}
	}

	setSpinning(isSpinning: boolean): void {
		document
			.querySelectorAll<HTMLElement>('.reel')
			.forEach((r) => r.classList.toggle('spinning', isSpinning));
	}

	showStatus(message: string | null): void {
		const el = document.getElementById('game-status');
		if (!el) return;
		if (message) {
			el.textContent = message;
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	}

	renderResult(result: SpinResult): void {
		const lastResult = document.getElementById('last-result');
		const lastWin = document.getElementById('last-win');
		const resultStatus = document.getElementById('result-status');
		const amount = document.getElementById('win-amount');
		if (amount) {
			amount.textContent = formatWholeNumber(result.payout, this.locale);
			amount.style.setProperty('--slots-digits', String(amount.textContent.length));
		}
		if (result.lineWins.length > 0) {
			const top = result.lineWins.reduce((a, b) => (a.multiplier > b.multiplier ? a : b));
			if (resultStatus) {
				resultStatus.textContent = this.t('linePays', {
					line: formatWholeNumber(top.paylineIndex + 1, this.locale),
				});
			}
			if (lastResult) lastResult.textContent = this.formatLineWin(top);
			if (lastWin) {
				lastWin.textContent = this.t('winAmount', {
					amount: formatChips(result.payout, this.locale),
				});
				lastWin.style.color = 'var(--deco-jade)';
			}
		} else {
			if (resultStatus) resultStatus.textContent = this.t('noWin');
			if (lastResult) lastResult.textContent = this.t('noWin');
			if (lastWin) {
				lastWin.textContent = '';
			}
		}
	}

	private formatLineWin(win: LineWin): string {
		return this.t('lineResult', {
			symbol: getSlotsSymbolLabel(this.locale, win.symbol),
			count: formatWholeNumber(win.count, this.locale),
			line: formatWholeNumber(win.paylineIndex + 1, this.locale),
		});
	}

	renderRecent(history: SpinResult[]): void {
		const el = document.getElementById('recent-spins');
		if (!el) return;
		const recent = history.slice(0, MAX_HISTORY);
		el.replaceChildren();
		for (const h of recent) {
			const row = document.createElement('li');
			row.className = 'slots-history-row';
			row.classList.toggle('win', h.lineWins.length > 0);
			const marker = document.createElement('span');
			marker.className = 'slots-history-marker';
			marker.setAttribute('aria-hidden', 'true');
			const description = document.createElement('span');
			description.className = 'slots-history-description';
			description.textContent = h.lineWins.length
				? h.lineWins.map((win) => this.formatLineWin(win)).join(' · ')
				: this.t('noWin');
			const net = document.createElement('span');
			net.className = 'slots-history-net';
			net.textContent = formatSlotsNet(this.locale, h.netDelta);
			if (h.netDelta > 0) {
				net.style.color = 'var(--deco-brass-bright)';
			} else if (h.netDelta < 0) {
				net.style.color = '#d7a29c';
			} else {
				net.style.color = 'var(--deco-muted)';
			}
			row.appendChild(marker);
			row.appendChild(description);
			row.appendChild(net);
			el.appendChild(row);
		}
	}

	getSpinDurationMs(settings: SlotSettings): number {
		return getSpinDurationMs(settings.spinSpeed);
	}
}
