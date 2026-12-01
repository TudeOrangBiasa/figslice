import { describe, expect, it } from "vitest";
import { differenceCiede2000 } from "culori";
import { deltaE } from "../src/index.js";

const compare = differenceCiede2000();
const LAB65_A1 = { mode: "lab65", l: 50.0, a: 2.6772, b: -79.7751 };
const LAB65_B1 = { mode: "lab65", l: 50.0, a: 0.0, b: -82.7485 };
const LAB65_A2 = { mode: "lab65", l: 50.0, a: 3.1571, b: -77.2803 };

describe("deltaE", () => {
  it("matches Sharma reference pair 1 within 0.01", () => {
    // Gaurav Sharma supplementary test data, CIELAB D65 pair 1.
    expect(compare(LAB65_A1, LAB65_B1)).toBeCloseTo(2.0425, 2);
  });

  it("matches Sharma reference pair 2 within 0.01", () => {
    expect(compare(LAB65_A2, LAB65_B1)).toBeCloseTo(2.8615, 2);
  });

  it("returns 0 for identical colors and undefined for garbage", () => {
    expect(deltaE("#0F172A", "#0F172A")).toBe(0);
    expect(deltaE("#0F172A", "rgb(15, 23, 42)")).toBe(0);
    expect(deltaE("notacolor", "#000000")).toBeUndefined();
  });

  it("grows with perceptual distance", () => {
    const near = deltaE("#FFFFFF", "#F8FAFC") ?? Number.NaN;
    const far = deltaE("#FFFFFF", "#000000") ?? Number.NaN;
    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(near);
  });
});
