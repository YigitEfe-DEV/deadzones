<div align="center">

<p>
  <a href="https://efeyigit.me/deadzones/">
    <img src="assets/hero.gif" alt="Deadzone: No carrier. Paid anyway." width="760">
  </a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
  <img src="assets/logo-light.png" alt="Deadzone" height="44">
</picture>

### The shop's phone and the customer's phone never talk over the air. They talk by pointing a camera at a screen.

An **offline-payer settlement kit for Stellar**. The customer's phone stays in airplane mode at the counter, signs one payment it has checked itself, and pays no fee. The merchant's phone is online and settles on Stellar testnet.

[![ci](https://github.com/YigitEfe-DEV/deadzones/actions/workflows/ci.yml/badge.svg)](https://github.com/YigitEfe-DEV/deadzones/actions/workflows/ci.yml)
[![Stellar](https://img.shields.io/badge/Stellar-testnet-7B3FE4)](https://stellar.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**[Live demo](https://efeyigit.me/deadzones/)** · **[Watch the film](https://efeyigit.me/deadzones/#film)** · **[Try to cheat it](https://efeyigit.me/deadzones/#lab)** · **[Testnet evidence](#evidence-on-testnet)**

</div>

---

## The problem

A shop outside the city has a data connection. The customer in front of it does not: no signal, no SIM, or a battery too low to run the radio. USSD products already serve a phone that has a carrier but no data plan. Deadzone is for the phone with no carrier at all.

Air-gapped QR signing on Stellar already exists (xBull with a Keystone 3 Pro, AirGap). What is missing is a safe counterparty model on the phone the customer already owns, when the one asking for a signature is a shop the customer does not have to trust. The obvious version is an account takeover:

> A signature covers the whole transaction. A merchant can staple a `setOptions` behind the payment that adds the merchant as a signer. We ran it on testnet against an ordinary single-key account and it worked: the merchant became a weight-255 signer ([`109bb7fd…`](https://stellar.expert/explorer/testnet/tx/109bb7fd51b2dd7049172a53bacfc737b00e9c9ad750beee37561d095ec3c1d4)).

<p align="center">
  <a href="https://efeyigit.me/deadzones/#hidden">
    <img src="assets/hidden-operation.gif" alt="Pay 2 XLM card turning around to reveal a hidden Add signer (weight 255) operation" width="720">
  </a>
  <br>
  <em>What you see ("Pay 2 XLM") vs. what one signature approves when a hidden <code>setOptions</code> is stapled behind it.</em>
</p>

## How Deadzone stops it, twice

### 1. On the phone, before signing

A strict validator decodes the request and refuses anything but a single `payment` from the customer's own account, inside a validity window of at most ten minutes, on the network stored at setup. An operation whose source was left out is resolved to the transaction source before it is classified, so a hidden `setOptions` cannot slip through that way. Every refusal has a name (`OP_NOT_ALLOWED`, `WINDOW_TOO_LONG`, `NETWORK_MISMATCH`, …) and the screen shows which operation broke the rule. Nothing is signed.

<p align="center">
  <a href="https://efeyigit.me/deadzones/#lab">
    <img src="assets/try-to-cheat.jpg" alt="Interactive validator refusing a payment with a hidden signer operation (OP_NOT_ALLOWED)" width="760">
  </a>
  <br>
  <em>Try to cheat the validator in your browser on the <a href="https://efeyigit.me/deadzones/#lab">live site</a> — it runs the exact code used on the customer's phone.</em>
</p>

### 2. On the ledger, even if the app is bypassed

The key on the phone is not the account's master key. It is a second signer of weight 1, generated on the phone, on a small spending account whose thresholds are low 1, medium 1, high 2 and whose master key has weight 2. A weight-1 key can pay. It cannot add a signer, change a weight or merge the account; the network refuses with `op_bad_auth`. That is a consensus rule, so it holds even if this app is buggy or replaced.

<p align="center">
  <a href="https://efeyigit.me/deadzones/#keys">
    <img src="assets/keys.gif" alt="Device key unlocking the Pay door while being rejected at Add a signer and Close account" width="600">
  </a>
  <br>
  <em>The phone's weight-1 key can open <strong>Pay</strong>, and nothing else — Stellar rejects signer changes and account merges with <code>op_bad_auth</code>.</em>
</p>

## How a payment goes

<p align="center">
  <a href="https://efeyigit.me/deadzones/#how">
    <img src="assets/payment.gif" alt="Five-step QR payment exchange between an offline customer phone and an online shop phone" width="760">
  </a>
  <br>
  <em>Five steps, screen to camera — nothing leaves the customer's phone over the air.</em>
</p>

```mermaid
sequenceDiagram
    participant C as Customer phone (airplane mode)
    participant M as Merchant phone (online)
    participant N as Stellar testnet

    C->>M: account address as a QR code
    M->>N: pre-flight: account exists, limited signer installed, balance covers it
    M->>C: SEP-7 tx request as a QR code, maxTime = now + 300 s
    Note over C: validator: one payment, from this account,<br/>window at most 600 s, testnet
    C->>C: screen shows amount, payee, and countdown — customer approves
    C->>M: BC-UR stellar-signature QR, requestId = first 16 bytes of the tx hash
    M->>M: match the requestId, verify the signature against the open envelope
    M->>N: fee-bump (merchant pays the fee) and submit
```

The customer's phone makes no network call between the camera and the signature. A test scans that code path and fails the build if `fetch`, `XMLHttpRequest`, `WebSocket` or Horizon ever appears in it.

## Watch the film

<p align="center">
  <a href="https://efeyigit.me/deadzones/#film">
    <img src="assets/film.gif" alt="Highlights from the 96-second Deadzone 3D film" width="640">
  </a>
  <br>
  <em><a href="https://efeyigit.me/deadzones/#film">Watch the full 1:36 film with sound on the live site.</a></em>
</p>

## Try it

**On two phones.** Open the [live demo](https://efeyigit.me/deadzones/) on both.

1. Customer phone, online: *I'm the customer* → *Create a testnet spending account*. This creates a 20 XLM testnet account and installs the phone's own key on it as the weight-1 signer. Add the page to the home screen.
2. Switch the customer phone to airplane mode and reopen the app from its icon. It starts from its offline cache.
3. Merchant phone: *I'm the merchant* → *Create a testnet merchant account*, enter an amount, *Scan the customer's code*.
4. Customer phone: *Scan payment request*, check the screen, *Approve and sign*.
5. Merchant phone: *Scan the signature*. The payment settles and links to the explorer.
6. Tick *Malicious merchant mode* on the merchant phone and repeat. The customer phone refuses before signing and names the hidden operation.

**Locally.** Node 22.12 or newer (`.nvmrc` pins 24).

```bash
npm ci
npm test                 # 46 tests, no network; prints TAKEOVER FIXTURE: REFUSED (expected REFUSED) PASS
npm run dev              # HTTPS dev server on the LAN, so a phone's camera works
npm run e2e              # the whole exchange on testnet through the same modules, plus failure paths
npm run prove-takeover   # the three-beat takeover proof on testnet
npm run setup -- --signer G...   # set up a spending account from a terminal instead of the in-app quick start
```

## Evidence on testnet

From `npm run prove-takeover` ([evidence/takeover-proof.json](evidence/takeover-proof.json)):

| | What happened | Result |
|---|---|---|
| A | Takeover envelope signed by an ordinary single-key account | Settled; the merchant became a weight-255 signer · [`109bb7fd…`](https://stellar.expert/explorer/testnet/tx/109bb7fd51b2dd7049172a53bacfc737b00e9c9ad750beee37561d095ec3c1d4) |
| B | Deadzone's validator on the same envelope | `OP_NOT_ALLOWED`, nothing signed |
| C | Validator bypassed: the weight-1 device key signs the takeover anyway | `tx_fee_bump_inner_failed / tx_failed / op_success / op_bad_auth`; the merchant is not a signer |
| C | The same device key tries an `accountMerge` | `tx_failed / op_bad_auth` |
| | A plain 2 XLM payment from the same device key | Settled · [`eca04dd2…`](https://stellar.expert/explorer/testnet/tx/eca04dd25f1e2dbc0ca6f113ba45544a0301e5690b626265e9d7d514038fa416) |

From `npm run e2e` ([evidence/e2e.json](evidence/e2e.json)), expected result fixed before the run:

| Path | Expected | Actual |
|---|---|---|
| Payment settles | customer down exactly 2 XLM, fee paid by the merchant | as expected · [`9c009e7b…`](https://stellar.expert/explorer/testnet/tx/9c009e7b0c0dbb16cf32ad4dfc1be093c7c3d6f4fde8e3f2833836d5264238cf) |
| Tamper: amount edited after signing | `tx_bad_auth` | `tx_fee_bump_inner_failed / tx_bad_auth` |
| Replay: same envelope submitted twice | no double spend | balance unchanged |
| Expiry: submitted after `maxTime` | `tx_too_late` | `tx_fee_bump_inner_failed / tx_too_late` |
| Collision: two merchants, one sequence number | second gets `tx_bad_seq` | `tx_fee_bump_inner_failed / tx_bad_seq` |
| Takeover behind a payment, on the phone | `OP_NOT_ALLOWED` | `OP_NOT_ALLOWED` |
| Pre-flight, unfunded account | `UNFUNDED`, no QR drawn | `UNFUNDED` |
| Pre-flight, no USDC trustline | `NO_TRUSTLINE`, no QR drawn | `NO_DEVICE_SIGNER, NO_TRUSTLINE` |

Offline, from the committed XDR fixtures in [test/fixtures](test/fixtures) (`npm test`): the takeover with its source written out and with it left out, a `changeTrust` behind a payment, `setOptions` with `AUTH_IMMUTABLE`, `bumpSequence` to `INT64_MAX`, `accountMerge`, two payments, no expiry, a one-hour window, an expired request, a request spending from another account, a fee bid above 1,000 stroops, a request for the public network, and one that names no network. Each is refused with its named code. The session tests also refuse a signature from one request offered against another (`SESSION_MISMATCH`) and a signature from a key that is not a signer (`BAD_SIGNATURE`).

## Stellar building blocks

Nothing here invents a wire format or deploys a contract. Deadzone is a session layer and a validator over parts Stellar already has:

| Part | Used for |
|---|---|
| [SEP-7](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md) `tx` URI | the payment request, merchant to customer |
| BC-UR `stellar-signature` (registry type 8202) | the signature, customer to merchant. Encoded in [`src/core/stellar-signature.ts`](src/core/stellar-signature.ts); a test checks it is byte-identical to `@keystonehq/bc-ur-registry-stellar` |
| Signer weights and thresholds | the weight-1 device key that can pay and cannot take over |
| Time bounds (`maxTime`) | a signature that stops being valid within minutes |
| CAP-15 fee-bump | the merchant pays the fee; the customer pays nothing |
| Trustline limit | caps the USDC the spending account can ever hold at 2,500 (Circle's testnet USDC) |
| Horizon, Friendbot | merchant pre-flight and submission; testnet funding |
| `@stellar/stellar-sdk` 17 | building, hashing and signing transactions |

No Soroban contract, no server, no relayer, no indexer. Both apps are static files.

## Layout

```
src/core/validator.ts          inspect() and assertSafe(): the payer's strict validator, zero I/O
src/core/transport.ts          SEP-7 forward hop, BC-UR return hop, requestId
src/core/stellar-signature.ts  the BC-UR stellar-signature CBOR
src/core/payer.ts              scanned QR in, refusal or confirmation out; signature QR
src/core/merchant.ts           pre-flight, request building, signature matching, fee-bump settlement
src/core/setup.ts              the setup transaction and the checks on an account's signers and balances
src/payer/counter/             the customer's counter screens and device key (no network, checked by a test)
src/payer/setup.ts             the one online step on the customer side
src/merchant/main.ts           the merchant app
scripts/                       testnet setup, takeover proof, end-to-end run, fixture generator
test/                          validator, transport, session, setup and no-network tests
```

## Known limits

- **Testnet only.** No mainnet deployment and no security audit.
- **The device key is stored unwrapped** in the browser's local storage. Wrapping it under a PIN (PBKDF2 + AES-GCM) is the next step. The consensus rule above still stops a takeover if the phone is stolen, but a thief could spend the spending account's balance. That is why the account is small: the app will not use an account with more than 25 XLM above its reserves, any trustline other than USDC, or more than 2,500 USDC.
- **The in-app quick start generates the spending account's master key in the browser** for one setup transaction and then drops it. That is a testnet convenience. In real use the master key stays in the customer's own wallet, which signs the same setup transaction (`npm run setup` shows that path).
- **One merchant at a time.** Two outstanding envelopes share one sequence number, so only the first settles (path 4 above). Revoking an envelope early needs the customer back online; otherwise it expires on its own within five minutes.
- **The customer cannot see the balance offline.** The merchant's pre-flight checks it before any QR is drawn.
- **Tested** in Chromium with a virtual camera, with the customer window's network switched off. A two-phone test on physical handsets is still to be recorded.

## Related work

| | What it is | How Deadzone differs |
|---|---|---|
| xBull + Keystone 3 Pro, AirGap | air-gapped QR signing | dedicated hardware or the owner's second device, with no untrusted counterparty |
| Stax, Kotani Pay | payments over USSD | USSD needs a cellular carrier; Deadzone needs none |
| Payala | offline card-to-card payments over NFC, value stored on the card | nothing is stored on the payer's device; the sequence number stops a double spend |
| BravePay, Wirecash | QR payments for shops without a card terminal | the payer is online there |

## License

[MIT](LICENSE).
