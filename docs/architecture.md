# Architecture

**Nothing is implemented in this repository yet.** What is settled is the shape: which
standards carry each hop, which single component is written, and what the five CI jobs
are named. This file records that.

## What is consumed, and what is written

| Concern | Component | Written here |
| --- | --- | --- |
| Payment request format | SEP-7 `Operation tx` | none |
| Return hop encoding | BC-UR, `@keystonehq/bc-ur-registry-stellar` | none |
| Fee sponsorship | CAP-15 fee bump | none |
| Authority model | classic per operation source accounts and multisig thresholds | none |
| Key derivation and transactions | `@stellar/stellar-sdk`, WebCrypto, `stellar-hd-wallet` | none |
| Wallet integration seam | the kit's own `ModuleInterface` | the module |

One component is written: the module behind that interface. There is no new wire
encoding, no Soroban contract in this phase or any later one, no server, and nothing
running after day 30.

## The exchange

Two devices that never talk over the air. Every hop between them is a camera reading a
screen.

```
merchant app  --[ SEP-7 request, as a QR ]-->  customer handset
                                                    |
                                        airplane mode stays on
                                                    |
                                       render what it authorises
                                       and when it expires
                                                    |
                                    operation allowlist, or refuse
                                                    |
                                    weight 1 second signer,
                                    generated on the device
                                                    |
customer handset --[ signature, animated BC-UR QR ]--> merchant app
                                                    |
                                        submit, merchant pays
                                        the fee under CAP-15
                                                    |
                                                 Stellar
```

The customer's device never touches the network at the counter and pays no fee. An
amount edited after signing comes back as `tx_bad_auth`.

The signer generated on the device carries weight 1 and is a second signer. The master
key never enters this software, which is one of the things the CI jobs below are there
to keep true.

## The submission window

The merchant submits inside a window measured in minutes, 300 seconds by default with a
600 second ceiling.

## Enforcement surface

Five CI jobs, named so they can be found by name in a run.

| Job | Fails the build on |
| --- | --- |
| `no-blind-signing` | the signer authorising an operation it did not display |
| `no-network-in-signer` | any network reachability in the offline path |
| `no-key-egress` | an import rule breach under `dependency-cruiser`, plus single export confinement to `sign(hash)`, because static taint analysis is a research problem rather than a job |
| `no-master-key-input` | a fixture matching `^S[A-Z2-7]{55}$` reaching the software at all |
| `no-unbounded-window` | a signature authorised outside a rendered validity window |

## Custody

The module holds no funds. The master key is never entered, and the key it does generate
is a weight 1 second signer on the customer's own account.
