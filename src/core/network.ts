import { Asset, Networks } from '@stellar/stellar-sdk';

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';
export const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
export const EXPLORER_ACCOUNT = 'https://stellar.expert/explorer/testnet/account/';

// Circle's testnet USDC. The setup caps its trustline at 2,500 so the
// device signer can never hold more than that much of it.
export const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
export const USDC_TRUST_LIMIT = '2500';

// The merchant stamps 300 s; the payer refuses anything longer than 600 s.
export const DEFAULT_WINDOW_SECONDS = 300;
