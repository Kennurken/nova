/**
 * TOTP (RFC 6238) for demo mode only: lets the mock backend (`mockApi.ts`) accept the
 * same code an authenticator app would show for a demo account's secret, and lets
 * `DemoHint` display that code so a presenter doesn't need a phone.
 *
 * Matches `services/api/app/security/totp.py`: HMAC-SHA1, 6 digits, 30-second step.
 */

const PERIOD_SECONDS = 30;
const DIGITS = 6;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(secret: string): Uint8Array {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function counterBytes(counter: number): ArrayBuffer {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setBigUint64(0, BigInt(counter), false);
  return buffer;
}

async function hotp(secret: string, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    base32Decode(secret).buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, counterBytes(counter));
  const view = new DataView(mac);
  const offset = view.getUint8(view.byteLength - 1) & 0x0f;
  // RFC 4226 dynamic truncation: 4 bytes at `offset`, top bit cleared.
  const truncated = view.getUint32(offset, false) & 0x7fffffff;
  return String(truncated % 10 ** DIGITS).padStart(DIGITS, "0");
}

function counterAt(epochSeconds: number): number {
  return Math.floor(epochSeconds / PERIOD_SECONDS);
}

/** The code for the step containing `at` (default: now). */
export function currentCode(secret: string, at: number = Date.now()): Promise<string> {
  return hotp(secret, counterAt(at / 1000));
}

/** Seconds until the current step ends, for a countdown next to the code. */
export function secondsRemaining(at: number = Date.now()): number {
  return PERIOD_SECONDS - (Math.floor(at / 1000) % PERIOD_SECONDS);
}

/** Accepts the current step and one step of drift either way, same as the real server. */
export async function verifyCode(secret: string, code: string): Promise<boolean> {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) return false;
  const counter = counterAt(Date.now() / 1000);
  for (const drift of [0, -1, 1]) {
    if ((await hotp(secret, counter + drift)) === trimmed) return true;
  }
  return false;
}
