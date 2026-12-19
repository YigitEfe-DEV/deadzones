// The device signer. Generated on this phone, never sent anywhere. The rest
// of the app reaches it only through sign(hash).
// Known limit of this prototype: the secret sits in localStorage unwrapped.
// Wrapping it under a PIN (PBKDF2 + AES-GCM) is the next step.
import { Keypair } from '@stellar/stellar-sdk';

const KEY = 'deadzone.device-signer.v1';

function load(): Keypair | null {
  const secret = localStorage.getItem(KEY);
  return secret ? Keypair.fromSecret(secret) : null;
}

export function devicePublicKey(): string | null {
  return load()?.publicKey() ?? null;
}

export function createDeviceSigner(): string {
  const kp = Keypair.random();
  localStorage.setItem(KEY, kp.secret());
  return kp.publicKey();
}

export function forgetDeviceSigner(): void {
  localStorage.removeItem(KEY);
}

export function sign(hash: Uint8Array): Uint8Array {
  const kp = load();
  if (!kp) throw new Error('This phone has no signer yet. Run the one-time setup.');
  return kp.sign(hash);
}
