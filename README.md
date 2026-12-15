<div align="center">

<img src="assets/banner.png" alt="Deadzone" width="100%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
  <img src="assets/logo-light.png" alt="Deadzone" height="44">
</picture>

### The shop's phone and the customer's phone never talk over the air. They talk by pointing a camera at a screen.

An **offline-payer settlement kit for Stellar**: the customer's device never touches the network at the counter, signs once in person, and pays zero fee.

[![Airplane mode](https://img.shields.io/badge/customer%20device-airplane%20mode-0B1437)](#the-completion-condition-we-nominate)
[![Stellar](https://img.shields.io/badge/Stellar-testnet-7B3FE4)](https://stellar.org)
[![Custody](https://img.shields.io/badge/master%20key-never%20enters%20our%20software-3FB950)](#non-custodial-and-what-that-does-not-cover)
[![Guards](https://img.shields.io/badge/CI-5%20named%20jobs-3FB950)](#five-named-ci-jobs)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

</div>

---

## The completion condition we nominate

Rather than leave an assessor to pick one out of a long document:

> *Hold us to this: an unedited single take in which a handset with **airplane mode visible in the status bar for the entire signing sequence** completes a payment on testnet, plus `npm ci && npm test` printing `TAKEOVER FIXTURE: REFUSED (expected REFUSED) PASS` with no network.*

---

## The concession first

**Air-gapped Stellar QR signing ships today**, xBull with a Keystone 3 Pro, end to end. **We do not claim the transport is missing.**

The claim is narrowed to the case that is actually ours: **a dead zone with no cellular carrier.** A handset with a bearer but no data plan is already served by Stax, because **USSD needs a carrier and a camera needs nothing.**

What is missing is a **counterparty model on the phone the customer already owns**, and it is four things:

1. **SEP-7 standardises only the forward hop.** Its one return channel is an HTTP callback, which needs the signer online, so the return hop has to come from outside Stellar (BC-UR).
2. **The obvious implementation is an account-takeover vector.** A signature covers the whole transaction, so an operation stapled behind the payment hands the merchant the account. **We ran it on testnet and it succeeded.**
3. **The kit's air-gap seam is occupied by a hot wallet**, not a camera path.
4. **The signing surface is incomplete in two measured ways:** *what* a signature authorises, and *when* it stops being valid: a window **none of the five software signing surfaces whose source we read renders.**

---

## The empty slot

`@creit.tech/stellar-wallets-kit` declares `ModuleType.AIR_GAPED_WALLET`.

**Seventeen published modules. None of them implements it.**

Verified against the published tarball: 14 declare `HOT_WALLET`, ledger and trezor declare `HW_WALLET`, wallet-connect declares `BRIDGE_WALLET`. Not one file under `src/sdk/modules/` contains an air-gap, QR or camera path.

---

## What we don't build

| Concern | What we use | Lines we write |
|---|---|---|
| Payment request format | SEP-7 `Operation tx` | none |
| Return-hop encoding | BC-UR (`@keystonehq/bc-ur-registry-stellar`) | none |
| Fee sponsorship | CAP-15 fee-bump | none |
| Authority model | classic per-operation source accounts and multisig thresholds | none |
| Key derivation, transactions | `@stellar/stellar-sdk`, WebCrypto, `stellar-hd-wallet` | none |
| Wallet integration seam | the kit's own `ModuleInterface` | the module |

**No new wire encoding. No Soroban contract, in this phase or any later one. No server. Nothing running after day 30.**

---

## Non-custodial, and what that does not cover

The key carried to the counter is a **weight-1 second signer generated on the device and never leaving it.** The account's **master key never enters our software at any point.**

Generation is `crypto.getRandomValues()` → BIP-39/SEP-5 → AES-GCM with PBKDF2 at 600k iterations → IndexedDB. On the device. Always.

That signer **can spend the balance**, **cannot change who controls the account**, and **is deleted by the master key in one operation**,

> **unless that signer has first bricked the account's sequence number.**

That is the residual risk, and it sits in the objective sentence rather than in an appendix. The floor stops *takeover*; it does not stop *every permanent effect*. The two the consensus threshold model cannot close are named in full, closed by an operation allowlist with a committed fixture and a build-breaking CI job, and the remaining adversary is one who has **stolen the device and broken the PIN**, which is not in the threat model of any Stellar wallet.

---

## Five named CI jobs

| Job | What it fails the build on |
|---|---|
| `no-blind-signing` | the signer authorising an operation it did not display |
| `no-network-in-signer` | any network reachability in the offline path |
| `no-key-egress` | an import rule via `dependency-cruiser` plus single-export (`sign(hash)`) confinement, **because static taint analysis is a research project, not a CI step**, and we say so instead of claiming one |
| `no-master-key-input` | an `^S[A-Z2-7]{55}$` fixture reaching the software at all |
| `no-unbounded-window` | a signature authorised outside a rendered validity window |

---

## The exchange

```mermaid
sequenceDiagram
    participant M as Merchant app
    participant Q as Screen and camera
    participant C as Customer handset
    participant A as Air-gap module
    participant N as Stellar

    M->>Q: SEP-7 payment request as a QR
    Q->>C: the camera reads it, no radio
    Note over C: airplane mode stays on the whole time
    C->>A: render what it authorises and when it expires
    A-->>C: operation allowlist, or refuse
    A-->>C: weight-1 second signer, generated on the device
    Note over A,C: the master key never enters our software
    C->>Q: signature as an animated BC-UR QR
    Q->>M: the merchant camera reads it back
    M->>N: submit and pay the fee (CAP-15)
    Note over M,N: the customer pays zero fee
    N--xM: amount edited after signing returns tx_bad_auth
```

The customer **pays zero fee**. The merchant submits **inside a window measured in minutes**, 300 s default, 600 s ceiling, bound to a CI job rather than to an adjective.

---

## What is documented

| Doc | What's inside |
| --- | --- |
| [Architecture](docs/architecture.md) | The standards each hop rides on, the one component written, the exchange, and the five CI job names. |

---

## What this proves, and what it doesn't

| | Status |
|---|---|
| Offline signing, air-gap maintained end to end | **the deliverable**, one unedited take |
| Amount edited after signing | **returns `tx_bad_auth`**, failure path 1, proven |
| The setup flow | **online, once.** Not offline, and listed as a known limit |
| Scanning throughput | **N=200 per direction**, two distances × two lighting conditions, success = decoding within 3 s. **We publish whatever the numbers are** |
| The 2,500-unit ceiling | **a starting figure this project picked.** Not an economic claim |
| National statistics | **we claim none** |

**SECURITY is a flag, not a clean bill.** The floor stops takeover; the `bumpSequence` brick and `AUTH_IMMUTABLE` remain, closed by allowlist rather than at consensus level, **and the only configuration that would have closed them at consensus level is the one we cut.** That is stated against our own argument rather than omitted.

---

## Adjacent work, named including what it costs us

| | What it is | Why it is not this |
|---|---|---|
| **Stax** | SDF Matching Fund, **$500,000**. USSD as transport, *"works without mobile data"*, **non-custodial**, USDC on Stellar, 100+ services across 10 African countries | **USSD needs a cellular carrier.** And the signature is not produced on the payer's device |
| **Kotani Pay** | SCF, USSD short code, stablecoin payments without an internet connection | same carrier requirement; a **gateway** signs |
| **Payala** | US10885519B1 | patented, different shape |
| **Kura** | SDF spotlight, Haiti last-mile | *"where Starlink can be, it is a better answer than this one"* |
| xBull + Keystone 3 Pro | shipped, firmware 1.5.6+ | a dedicated hardware signer, not the phone in the customer's pocket |

**Air-gapped Stellar signing by camera is a solved problem and we do not claim otherwise.**

## Status

Testnet only. The A05 handset is bought at the developer's own expense and is not funded by this award. No server, no scanner, no indexer, no API, day 31 leaves a published module, a repository, and testnet entries that decay unaided.

---

## License

[MIT](LICENSE).
