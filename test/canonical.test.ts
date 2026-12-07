import { describe, expect, it } from "vitest";
import { canonicalKey, escapeHtml, truncate } from "../src/lib/text";

describe("canonicalKey", () => {
  it("normalizes case, articles and whitespace", () => {
    expect(canonicalKey("The Ocean")).toBe("ocean");
    expect(canonicalKey("  my   childhood home ")).toBe("childhood_home");
    expect(canonicalKey("A Train Station")).toBe("train_station");
  });

  it("strips diacritics and punctuation, keeps unicode letters", () => {
    expect(canonicalKey("café!")).toBe("cafe");
    expect(canonicalKey("being chased...")).toBe("being_chased");
  });

  it("never returns an empty key", () => {
    expect(canonicalKey("!!!")).toBe("unknown");
    expect(canonicalKey("")).toBe("unknown");
  });

  it("caps length at 64", () => {
    expect(canonicalKey("x".repeat(200)).length).toBeLessThanOrEqual(64);
  });
});

describe("text helpers", () => {
  it("truncate adds ellipsis only when needed", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("a very long sentence", 10)).toBe("a very lo…");
  });

  it("escapeHtml covers Telegram HTML mode", () => {
    expect(escapeHtml("<b>&</b>")).toBe("&lt;b&gt;&amp;&lt;/b&gt;");
  });
});
