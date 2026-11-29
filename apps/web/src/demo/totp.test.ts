import { describe, expect, it } from "vitest";
import { currentCode, secondsRemaining, verifyCode } from "./totp";

// Cross-checked against pyotp (same library `services/api` uses): for secret
// "JBSWY3DPEHPK3PXP" (a well-known TOTP test secret), `pyotp.TOTP(secret, interval=30).at(t)`
// gives these codes at these Unix timestamps.
const SECRET = "JBSWY3DPEHPK3PXP";
const VECTORS: readonly [number, string][] = [
  [59, "996554"],
  [1111111109, "071271"],
  [1111111111, "358462"],
  [1234567890, "742275"],
  [2000000000, "890699"],
];

describe("currentCode", () => {
  it.each(VECTORS)("matches pyotp at t=%d", async (unixSeconds, expected) => {
    expect(await currentCode(SECRET, unixSeconds * 1000)).toBe(expected);
  });
});

describe("verifyCode", () => {
  it("accepts the code for the current step", async () => {
    const code = await currentCode(SECRET, Date.now());
    expect(await verifyCode(SECRET, code)).toBe(true);
  });

  it("rejects a wrong code", async () => {
    expect(await verifyCode(SECRET, "000000")).toBe(false);
  });

  it("rejects malformed input", async () => {
    expect(await verifyCode(SECRET, "12345")).toBe(false);
    expect(await verifyCode(SECRET, "abcdef")).toBe(false);
  });
});

describe("secondsRemaining", () => {
  it("counts down within a 30s window", () => {
    expect(secondsRemaining(0)).toBe(30);
    expect(secondsRemaining(29_000)).toBe(1);
    expect(secondsRemaining(30_000)).toBe(30);
  });
});
