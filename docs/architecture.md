# Architecture

Two static web apps and one shared core. The customer app runs the core's
validator and signs offline; the merchant app runs the core's pre-flight,
session matching and settlement online. Nothing runs on a server.

## What is consumed, and what is written

| Concern | Component | Written here |
| --- | --- | --- |
| Payment request format | SEP-7 `tx` URI | the encoder and a strict parser (`src/core/transport.ts`) |
| Return hop encoding | BC-UR `stellar-signature`, registry type 8202 | the CBOR for that one type (`src/core/stellar-signature.ts`), byte-identical to `@keystonehq/bc-ur-registry-stellar` and tested against it; UR framing from `@ngraveio/bc-ur` |
| Fee sponsorship | CAP-15 fee-bump | none |
| Authority model | signer weights and thresholds, per-operation source accounts | the setup transaction and the checks on it (`src/core/setup.ts`) |
| What may be signed | | the validator (`src/core/validator.ts`) |
| Transactions and keys | `@stellar/stellar-sdk` 17 | none |
| QR codes | `qrcode`, `qr-scanner` | thin wrappers (`src/shared/qr.ts`) |

There is no Soroban contract, no server, no relayer and no indexer.

## The exchange

```
customer phone --[ account address, QR ]--> merchant phone
                                                 |
                                   pre-flight on Horizon: account exists,
                                   weight-1 signer installed, balance covers it
                                                 |
merchant phone --[ SEP-7 tx request, QR ]--> customer phone (airplane mode)
                                                 |
                                   validator: one payment, from this account,
                                   maxTime within 600 s, testnet, fee bid <= 1000 stroops
                                                 |
                                   screen: amount, payee, countdown; approve
                                                 |
customer phone --[ BC-UR stellar-signature, QR ]--> merchant phone
                                                 |
                                   requestId must equal the first 16 bytes of the
                                   open envelope's hash; the signature must verify
                                   against one of the customer's signers
                                                 |
                                   fee-bump paid by the merchant, submit
                                                 |
                                              Stellar
```

The merchant stamps a 300 s window; the customer's phone refuses anything over 600 s.

## Two layers against a takeover

1. **The validator.** Every operation is resolved to its effective source
   (an omitted source becomes the transaction source) before it is
   classified. Only a single `payment` from the customer's account passes.
   Everything else is refused with a named code before any signature exists.
2. **The thresholds.** The device key is a weight-1 second signer. Thresholds
   are low 1, medium 1, high 2 and the master key has weight 2. Adding a
   signer, changing a weight or merging the account needs weight 2, so the
   device key alone gets `op_bad_auth` from the network, whatever the app does.

## What the tests hold

| Test file | Fails the build if |
| --- | --- |
| `test/validator.test.ts` | any committed fixture gets a verdict other than its expected one, including both takeover envelopes (no-blind-signing) |
| `test/no-network-in-signer.test.ts` | the counter code path mentions `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, Horizon or Friendbot |
| `test/transport.test.ts` | SEP-7 or BC-UR round trips break, or a signature is accepted for the wrong request or from a non-signer |
| `test/setup.test.ts` | the setup transaction is anything but the changeTrust capped at 2,500 and the setOptions with weight 1 and thresholds 1/1/2, or the account checks miss a bad signer, threshold or balance |
| `test/stellar-signature.test.ts` | the CBOR stops matching the published registry package byte for byte |

## Offline start

`vite.config.ts` writes `sw.js` after each build with every emitted file. The
customer app registers it during the online setup; from then on it starts from
its home-screen icon with no network.
