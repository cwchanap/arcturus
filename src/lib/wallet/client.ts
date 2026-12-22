import { fetchJsonWithTimeout } from '../fetch-with-timeout';
import { readWalletAccountBindingMeta, WALLET_ACCOUNT_BINDING_HEADER } from './account-binding';
import type { SettleRoundCommand, SettleRoundResult } from './types';

export const WALLET_SETTLEMENT_TIMEOUT_MS = 15_000;
const WALLET_SETTLEMENT_ACCOUNT_MISMATCH = 'SETTLEMENT_ACCOUNT_MISMATCH';

export class WalletSettlementAccountMismatchError extends Error {
	readonly code = WALLET_SETTLEMENT_ACCOUNT_MISMATCH;

	constructor() {
		super(WALLET_SETTLEMENT_ACCOUNT_MISMATCH);
		this.name = 'WalletSettlementAccountMismatchError';
	}
}

export async function submitWalletSettlement(
	command: SettleRoundCommand,
): Promise<SettleRoundResult> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (typeof document !== 'undefined') {
		const binding = readWalletAccountBindingMeta(document);
		if (binding) headers[WALLET_ACCOUNT_BINDING_HEADER] = binding;
	}

	const { response, data } = await fetchJsonWithTimeout<
		SettleRoundResult | { error?: string; message?: string }
	>(
		'/api/wallet/settle',
		{
			method: 'POST',
			headers,
			body: JSON.stringify(command),
		},
		WALLET_SETTLEMENT_TIMEOUT_MS,
	);

	if (!response.ok) {
		const message =
			typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
				? data.error
				: typeof data === 'object' &&
					  data !== null &&
					  'message' in data &&
					  typeof data.message === 'string'
					? data.message
					: `Wallet settlement failed (${response.status})`;
		if (message === WALLET_SETTLEMENT_ACCOUNT_MISMATCH) {
			throw new WalletSettlementAccountMismatchError();
		}
		throw new Error(message);
	}

	return data as SettleRoundResult;
}
