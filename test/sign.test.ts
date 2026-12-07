import { describe, expect, it } from "vitest";
import { signMediaUrl, verifyMediaSig } from "../src/lib/sign";

const SECRET = "test-secret";

describe("signed media URLs", () => {
  it("round-trips a valid signature", async () => {
    const url = new URL(await signMediaUrl("https://x.dev", SECRET, "u/1/d/2/image.png", 60));
    const key = decodeURIComponent(url.pathname.slice("/media/".length));
    const ok = await verifyMediaSig(SECRET, key, url.searchParams.get("exp"), url.searchParams.get("sig"));
    expect(ok).toBe(true);
  });

  it("rejects an expired URL", async () => {
    const url = new URL(await signMediaUrl("https://x.dev", SECRET, "k.png", -10));
    const ok = await verifyMediaSig(SECRET, "k.png", url.searchParams.get("exp"), url.searchParams.get("sig"));
    expect(ok).toBe(false);
  });

  it("rejects a tampered key", async () => {
    const url = new URL(await signMediaUrl("https://x.dev", SECRET, "u/1/mine.png", 60));
    const ok = await verifyMediaSig(SECRET, "u/2/other.png", url.searchParams.get("exp"), url.searchParams.get("sig"));
    expect(ok).toBe(false);
  });

  it("rejects missing params", async () => {
    expect(await verifyMediaSig(SECRET, "k.png", null, null)).toBe(false);
  });
});
