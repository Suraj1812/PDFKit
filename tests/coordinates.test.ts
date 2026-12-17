import { describe, expect, it } from "vitest";
import {
  inverse,
  objectTransform,
  transformBox,
  transformPoint,
} from "../lib/pdf/coordinates";
import type { Matrix } from "../lib/pdf/model";
import {
  parsePageRanges,
  safeLink,
  validatePdfSignature,
} from "../lib/pdf/security";

describe("PDF coordinate transforms", () => {
  it.each<Matrix>([
    [2, 0, 0, -2, -40, 1600],
    [0, 2, 2, 0, -60, -40],
    [-2, 0, 0, 2, 1200, -60],
    [0, -2, -2, 0, 1500, 1200],
    [0.91, 0.2, -0.32, -0.93, 31, 15],
  ])(
    "round-trips zoom, crop offsets, rotation and affine text matrices (%j)",
    (...values) => {
      const matrix = values as Matrix;
      const point = { x: 41.25, y: 573.625 };
      const display = transformPoint(matrix, point);
      const pdf = transformPoint(inverse(matrix), display);
      expect(pdf.x).toBeCloseTo(point.x, 9);
      expect(pdf.y).toBeCloseTo(point.y, 9);
    },
  );

  it("preserves box bounds through a 90 degree 200% viewport", () => {
    const box = { x: 35, y: 80, width: 110, height: 14 };
    const view: Matrix = [0, 2, 2, 0, -60, -40];
    expect(transformBox(inverse(view), transformBox(view, box))).toEqual(box);
  });

  it("moves, scales and rotates an object about its PDF-space center", () => {
    const matrix = objectTransform(
      [1, 0, 0, 1, 16, -5],
      { x: 10, y: -5 },
      { x: 3, y: 2 },
      2,
      90,
    );
    const origin = transformPoint(matrix, { x: 0, y: 0 });
    expect(origin.x).toBeCloseTo(13);
    expect(origin.y).toBeCloseTo(9);
  });

  it("rejects singular matrices", () => {
    expect(() => inverse([1, 0, 1, 0, 0, 0])).toThrow("singular");
  });
});

describe("input handling", () => {
  it("keeps range order, deduplicates pages and checks bounds", () => {
    expect(parsePageRanges("4, 2-5, 1", 8)).toEqual([3, 1, 2, 4, 0]);
    expect(() => parsePageRanges("2-7", 5)).toThrow();
    expect(() => parsePageRanges("1, x", 5)).toThrow();
  });

  it("allows explicit web/mail links and rejects active schemes", () => {
    expect(safeLink("https://example.org/a")).toBe("https://example.org/a");
    expect(safeLink("mailto:contact@example.org")).toBeTruthy();
    expect(safeLink("javascript:alert(1)")).toBeUndefined();
    expect(safeLink("https://user@example.org")).toBeUndefined();
    expect(safeLink("data:text/html,hello")).toBeUndefined();
  });

  it("rejects a renamed non-PDF", () => {
    expect(() =>
      validatePdfSignature(new TextEncoder().encode("hello")),
    ).toThrow("header");
    expect(() =>
      validatePdfSignature(new TextEncoder().encode("%PDF-1.7\n")),
    ).not.toThrow();
  });
});
