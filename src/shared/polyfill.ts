// bc-ur reaches for Node's global Buffer. Import this first in every page entry.
import { Buffer } from 'buffer';

const g = globalThis as unknown as { Buffer?: typeof Buffer };
g.Buffer ??= Buffer;
