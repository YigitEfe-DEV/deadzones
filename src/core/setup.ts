// The one-time setup, the only online step on the customer's side. It
// installs the device key as a weight-1 signer on a small spending account.
// With these thresholds the device key can pay but cannot add a signer,
// change a weight or merge the account: a consensus rule, so it holds even
// if this app is buggy or replaced.
import { Operation, type Horizon, type xdr } from '@stellar/stellar-sdk';
import { toStroops } from './amount';
import { spendableNative } from './merchant';
import { USDC, USDC_TRUST_LIMIT } from './network';

export const THRESHOLDS = { masterWeight: 2, lowThreshold: 1, medThreshold: 1, highThreshold: 2 } as const;
export const DEVICE_WEIGHT = 1;
export const XLM_CEILING = '25'; // spendable XLM above reserves
export const USDC_CEILING = USDC_TRUST_LIMIT;

/** The two operations of the setup transaction, both sourced at the spending account. */
export function setupOperations(spendingAccount: string, devicePublicKey: string): xdr.Operation[] {
  return [
    Operation.changeTrust({ asset: USDC, limit: USDC_TRUST_LIMIT, source: spendingAccount }),
    Operation.setOptions({
      source: spendingAccount,
      signer: { ed25519PublicKey: devicePublicKey, weight: DEVICE_WEIGHT },
      ...THRESHOLDS,
    }),
  ];
}

/** Refuse to put a device key on an account that holds more than a counter float. */
export function ceilingProblems(acct: Horizon.AccountResponse): string[] {
  const problems: string[] = [];
  if (spendableNative(acct) > toStroops(XLM_CEILING)) {
    problems.push(`The account holds more than ${XLM_CEILING} XLM above its reserves. Use a small spending account.`);
  }
  for (const b of acct.balances) {
    if (b.asset_type === 'native') continue;
    const isUsdc = 'asset_code' in b && b.asset_code === USDC.getCode() && 'asset_issuer' in b && b.asset_issuer === USDC.getIssuer();
    if (!isUsdc) problems.push('The account holds a trustline other than USDC.');
    else if (toStroops(b.balance) > toStroops(USDC_CEILING)) problems.push(`The account holds more than ${USDC_CEILING} USDC.`);
  }
  return problems;
}

/** Check, from the ledger, that an account is set up the way the counter assumes. */
export function setupProblems(acct: Horizon.AccountResponse, devicePublicKey: string): string[] {
  const problems: string[] = [];
  const device = acct.signers.find((s) => s.key === devicePublicKey);
  const master = acct.signers.find((s) => s.key === acct.account_id);
  if (!device) problems.push('This phone\'s key is not a signer on the account.');
  else if (device.weight !== DEVICE_WEIGHT) problems.push(`This phone's key has weight ${device.weight}, expected ${DEVICE_WEIGHT}.`);
  if (!master || master.weight !== THRESHOLDS.masterWeight) problems.push(`The master key must have weight ${THRESHOLDS.masterWeight}.`);
  const t = acct.thresholds;
  if (t.low_threshold !== THRESHOLDS.lowThreshold || t.med_threshold !== THRESHOLDS.medThreshold || t.high_threshold !== THRESHOLDS.highThreshold) {
    problems.push(`Thresholds must be low ${THRESHOLDS.lowThreshold}, medium ${THRESHOLDS.medThreshold}, high ${THRESHOLDS.highThreshold}.`);
  }
  const others = acct.signers.filter((s) => s.key !== devicePublicKey && s.key !== acct.account_id);
  if (others.some((s) => s.weight >= THRESHOLDS.highThreshold)) problems.push('Another signer could take over the account.');
  return problems;
}
