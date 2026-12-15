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

