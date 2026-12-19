// Stellar amounts have seven decimals. Work in stroops so no float ever rounds a balance.
const SCALE = 10_000_000n;

export function toStroops(amount: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) throw new Error(`"${amount}" is not an amount with at most seven decimals.`);
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(7, '0'));
}

export function fromStroops(stroops: bigint): string {
  const neg = stroops < 0n;
  const abs = neg ? -stroops : stroops;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(7, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`;
}
