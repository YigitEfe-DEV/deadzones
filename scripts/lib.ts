// Shared by the testnet scripts. Everything here is testnet-only.
import { Horizon, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { FRIENDBOT_URL, HORIZON_URL, NETWORK_PASSPHRASE } from '../src/core/network';
import { resultCodes } from '../src/core/merchant';
import { setupOperations } from '../src/core/setup';

export const server = new Horizon.Server(HORIZON_URL);

export async function fund(kp: Keypair): Promise<void> {
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status} for ${kp.publicKey()}`);
}

/**
 * A protected customer: a 20 XLM spending account whose master key has
 * weight 2 and whose device key has weight 1 (thresholds 1/1/2).
 */
export async function protectedCustomer(device: Keypair): Promise<{ account: Keypair; funder: Keypair }> {
  const funder = Keypair.random();
  const account = Keypair.random();
  await fund(funder);
  const tx = new TransactionBuilder(await server.loadAccount(funder.publicKey()), { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.createAccount({ destination: account.publicKey(), startingBalance: '20' }))
    .addOperation(setupOperations(account.publicKey(), device.publicKey())[0])
    .addOperation(setupOperations(account.publicKey(), device.publicKey())[1])
    .setTimeout(120)
    .build();
  tx.sign(funder, account);
  await server.submitTransaction(tx);
  return { account, funder };
}

/** Submit and return either the hash or Horizon's result codes, never a stack trace. */
export async function trySubmit(tx: Parameters<Horizon.Server['submitTransaction']>[0]): Promise<{ ok: true; hash: string } | { ok: false; codes: string }> {
  try {
    const res = await server.submitTransaction(tx);
    return { ok: true, hash: res.hash };
  } catch (e) {
    const codes = resultCodes(e);
    if (!codes) throw e;
    return { ok: false, codes };
  }
}

export const explorer = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
