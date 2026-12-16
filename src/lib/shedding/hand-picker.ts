/**
 * Game-agnostic selection bookkeeping for shedding-type hands: it tracks
 * which cards the player lifted by caller-supplied ids, independent of any
 * game's rules. Big Two ids are `${rank}:${suit}`; Landlord supplies its own
 * card identity without changing `Card`. The picker never sorts — it holds a
 * `Set<string>` of picked ids and projects whatever ordered card list the
 * caller passes in (current display order), so sorts preserve picks. Callers
 * clear after successful human actions and new deals, and reconcile after
 * cards leave the hand.
 */

/** Caller-owned card identity: unique, stable id per card. */
export type CardId<Card> = (card: Card) => string;

/** Selection operations over an opaque card type. */
export interface HandPicker<Card> {
	/** Flip the given card's id in the selection. */
	toggle(card: Card): void;
	/** Replace the whole selection with the hint's cards' ids. */
	replaceFromHint(cards: readonly Card[]): void;
	/** Drop every picked id. */
	clear(): void;
	/** Forget picked ids no longer present in the given ordered hand. */
	reconcile(cards: readonly Card[]): void;
	/** The picked cards, in the given list's display order. */
	selected(cards: readonly Card[]): Card[];
}

export function createHandPicker<Card>(id: CardId<Card>): HandPicker<Card> {
	const picked = new Set<string>();
	return {
		toggle(card) {
			const key = id(card);
			if (picked.has(key)) picked.delete(key);
			else picked.add(key);
		},
		replaceFromHint(cards) {
			picked.clear();
			for (const card of cards) picked.add(id(card));
		},
		clear() {
			picked.clear();
		},
		reconcile(cards) {
			const present = new Set(cards.map((card) => id(card)));
			for (const key of picked) if (!present.has(key)) picked.delete(key);
		},
		selected(cards) {
			return cards.filter((card) => picked.has(id(card)));
		},
	};
}
