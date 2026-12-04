import { createHash } from "node:crypto";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fromBase64, sha256Hex, toBase64, utf8ByteLength } from "../src/index.js";

const SIZES = [0, 1, 2, 3, 54, 55, 56, 57, 63, 64, 65, 127, 128, 4095, 4096, 4097, 10_000];

describe("toBase64", () => {
  it("matches Buffer for every remainder class and chunk boundary", () => {
    for (const size of SIZES) {
      const bytes = randomBytes(size);
      expect(toBase64(new Uint8Array(bytes))).toBe(bytes.toString("base64"));
    }
  });
});

describe("fromBase64", () => {
  it("round-trips toBase64 for every remainder class", () => {
    for (const size of SIZES) {
      const bytes = randomBytes(size);
      expect(fromBase64(toBase64(new Uint8Array(bytes)))).toEqual(new Uint8Array(bytes));
    }
  });

  it("rejects malformed input", () => {
    expect(() => fromBase64("abc")).toThrow(/length/);
    expect(() => fromBase64("!!!!")).toThrow(/character/);
  });
});

describe("utf8ByteLength", () => {
  it("counts bytes the way the WS frame cap does", () => {
    expect(utf8ByteLength("")).toBe(0);
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("日本語")).toBe(9);
    expect(utf8ByteLength("🦄")).toBe(4);
  });
});

describe("sha256Hex", () => {
  it("matches node:crypto for every remainder class and chunk boundary", () => {
    for (const size of SIZES) {
      const bytes = randomBytes(size);
      expect(sha256Hex(new Uint8Array(bytes))).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
  });

  it("matches the empty-input digest", () => {
    expect(sha256Hex(new Uint8Array())).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });
});
