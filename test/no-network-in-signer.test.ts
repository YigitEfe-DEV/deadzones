// The counter surface must never reach the network. This scans every file
// that runs between the camera and the signature for anything that could.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('..', import.meta.url).pathname;
const COUNTER_SURFACE = ['src/core/validator.ts', 'src/core/transport.ts', 'src/core/payer.ts', 'src/core/amount.ts', 'src/shared/qr.ts', 'src/payer/counter'];
const FORBIDDEN = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\bHorizon\b/, /rpc\.Server/, /horizon-testnet/, /friendbot/i, /from ['"]\.\/network['"]/];

function files(path: string): string[] {
  const abs = join(root, path);
  if (statSync(abs).isFile()) return [path];
  return readdirSync(abs).flatMap((f) => files(join(path, f)));
}

describe('no-network-in-signer', () => {
  const scanned = COUNTER_SURFACE.flatMap(files);

  it('scans a non-empty counter surface', () => {
    expect(scanned.length).toBeGreaterThanOrEqual(4);
  });

  for (const file of scanned) {
    it(`${file} has no network path`, () => {
      const src = readFileSync(join(root, file), 'utf8');
      const hits = FORBIDDEN.filter((re) => re.test(src)).map(String);
      expect(hits).toEqual([]);
    });
  }
});
