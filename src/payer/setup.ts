// The one-time setup, the only online step on the customer's phone. Kept
// out of src/payer/counter so the counter surface stays free of network code.
import { Horizon, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { FRIENDBOT_URL, HORIZON_URL, NETWORK_PASSPHRASE } from '../core/network';
import { ceilingProblems, setupOperations, setupProblems } from '../core/setup';

const server = new Horizon.Server(HORIZON_URL);

async function friendbot(address: string): Promise<void> {
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(address)}`);
  if (!res.ok) throw new Error(`Friendbot could not fund the account (HTTP ${res.status}).`);
}

/**
 * Testnet quick start. A throwaway funder and a throwaway master key are
 * made in this browser, used for exactly one transaction, and dropped. In
 * real use the master key stays in the customer's own wallet, which signs
 * the same setup transaction (`npm run setup` shows that path).
 */
export async function quickSetup(devicePublicKey: string, log: (line: string) => void): Promise<string> {
  const funder = Keypair.random();
  const spending = Keypair.random();
  log('Funding a testnet account with Friendbot…');
  await friendbot(funder.publicKey());
  log('Creating a 20 XLM spending account and installing this phone as a weight-1 signer…');
  const source = await server.loadAccount(funder.publicKey());
  const tx = new TransactionBuilder(source, { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.createAccount({ destination: spending.publicKey(), startingBalance: '20' }))
    .addOperation(setupOperations(spending.publicKey(), devicePublicKey)[0])
    .addOperation(setupOperations(spending.publicKey(), devicePublicKey)[1])
    .setTimeout(120)
    .build();
  tx.sign(funder, spending);
  await server.submitTransaction(tx);
  log('Checking the account on the ledger…');
  const problems = await checkAccount(spending.publicKey(), devicePublicKey);
  if (problems.length) throw new Error(problems.join(' '));
  log('Done. The master key used for setup has been discarded.');
  return spending.publicKey();
}

/** For an account set up from the customer's own wallet: confirm it matches what the counter assumes. */
export async function checkAccount(account: string, devicePublicKey: string): Promise<string[]> {
  const acct = await server.loadAccount(account);
  return [...setupProblems(acct, devicePublicKey), ...ceilingProblems(acct)];
}
