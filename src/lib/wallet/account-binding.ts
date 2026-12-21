import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const WALLET_ACCOUNT_BINDING_META = 'arcturus-wallet-account';
export const WALLET_ACCOUNT_BINDING_HEADER = 'x-arcturus-wallet-account';

/**
 * Opaque per-account settlement binding. The browser carries this static value
 * from the page that started a hand; the route compares it with the account
 * authenticated when the request arrives. It is not a credential and does not
 * expose the raw user id.
 */
export function createWalletAccountBinding(userId: string, secret: string): string {
	return bytesToHex(
		hmac(sha256, utf8ToBytes(secret), utf8ToBytes(`arcturus:wallet-account:${userId}`)),
	);
}

export function readWalletAccountBindingMeta(doc: Document): string | null {
	const content = doc
		.querySelector<HTMLMetaElement>(`meta[name="${WALLET_ACCOUNT_BINDING_META}"]`)
		?.getAttribute('content');
	return content ? content : null;
}
