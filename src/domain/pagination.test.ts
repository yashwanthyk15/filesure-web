import { describe, expect, it } from "vitest";

import { paginate } from "./pagination";

describe("paginate", () => {
  it("paginates 600 records into 20-result pages", () => {
    const items = Array.from({ length: 600 }, (_, index) => index);
    const first = paginate(items, 1);
    const last = paginate(items, 30);

    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toBe(0);
    expect(last.items).toHaveLength(20);
    expect(last.items[19]).toBe(599);
    expect(last.totalPages).toBe(30);
  });

  it("clamps page numbers and handles an empty result set", () => {
    expect(paginate([], 1).items).toEqual([]);
    expect(paginate([], 1).totalPages).toBe(1);
    expect(paginate([1, 2], 99).page).toBe(1);
  });

  it("slices only after the full filtered set is supplied", () => {
    const filtered = [1, 2, 3, 4, 5, 6];
    const page = paginate(filtered, 2, 4);
    expect(page.items).toEqual([5, 6]);
    expect(page.start).toBe(4);
  });
});
