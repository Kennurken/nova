/**
 * A stable, real-shaped (version 4) UUID derived from `seed` — not cryptographically
 * random, but not a visibly fake placeholder either: FNV-1a seeds a 32-bit xorshift,
 * which (unlike a plain LCG's low bits) gives each output byte a good spread. Shared by
 * every demo fixture module so the same seed always names the same id.
 */
export function uuidFor(seed: string): string {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  state >>>= 0;
  if (state === 0) state = 0x9e3779b9;

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    bytes[i] = state & 0xff;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40; // version 4
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The id `/auth/me` and every other fixture use for a demo account, from its login. */
export function accountId(login: string): string {
  return uuidFor(`account:${login}`);
}
