// The "own wallet" setup path, from a terminal. Give it the key the payer
// app shows under "Use an account from my own wallet":
//
//   npm run setup -- --signer G...
//
// It creates a 20 XLM testnet spending account, installs that key as a
// weight-1 signer with thresholds 1/1/2, and prints the account and its
// master key. The master key is yours; the app never sees it.
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { ceilingProblems, setupProblems } from '../src/core/setup';
import { protectedCustomer, server } from './lib';

const i = process.argv.indexOf('--signer');
const signer = i > 0 ? process.argv[i + 1] : undefined;
if (!signer || !StrKey.isValidEd25519PublicKey(signer)) {
  console.error('usage: npm run setup -- --signer <the G… key shown by the payer app>');
  process.exit(1);
}

const { account } = await protectedCustomer(Keypair.fromPublicKey(signer));
const acct = await server.loadAccount(account.publicKey());
const problems = [...setupProblems(acct, signer), ...ceilingProblems(acct)];
if (problems.length) {
  console.error('setup did not land as expected:', problems);
  process.exit(1);
}
console.log(`spending account  ${account.publicKey()}`);
console.log(`master key        ${account.secret()}   (weight 2; keep it, it is the only key that can change this account)`);
console.log(`device signer     ${signer}   (weight 1; can pay, cannot add signers or merge)`);
console.log('Paste the spending account into the payer app and press Check.');
