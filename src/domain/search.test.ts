import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { parseCompaniesCsv } from "../data/loadCompanies";
import type { Company } from "./company";
import {
  createSearchIndex,
  DEFAULT_SEARCH_CONFIG,
  normalizeText,
  searchCompanies,
} from "./search";

const csvText = readFileSync(
  resolve(process.cwd(), "public/data/companies.csv"),
  "utf8",
);
const companies = parseCompaniesCsv(csvText);
const index = createSearchIndex(companies);

function ids(query: string, filters = {}) {
  return searchCompanies(index, query, filters).map((result) => result.company.companyNumber);
}

describe("company dataset", () => {
  it("loads the actual CSV with one unique CIN per company", () => {
    expect(companies).toHaveLength(600);
    expect(new Set(companies.map((company) => company.companyNumber)).size).toBe(600);
  });

  it("returns all 600 companies for an empty search with no filters", () => {
    const results = searchCompanies(index, "");
    expect(results).toHaveLength(600);
  });

  it("returns every record for every exact CIN", () => {
    for (const company of companies) {
      expect(ids(company.companyNumber)).toContain(company.companyNumber);
      const exact = searchCompanies(index, company.companyNumber).filter(
        (result) => result.matchReasons.includes("exact-cin"),
      );
      expect(exact.map((result) => result.company.companyNumber)).toEqual([
        company.companyNumber,
      ]);
    }
  });

  it("returns every record for every exact registered name", () => {
    const expected = new Map<string, string[]>();
    for (const company of companies) {
      expected.set(company.name, [
        ...(expected.get(company.name) ?? []),
        company.companyNumber,
      ]);
    }

    for (const [name, expectedIds] of expected) {
      const exact = searchCompanies(index, name).filter((result) =>
        result.matchReasons.includes("exact-current-name"),
      );
      expect(exact.map((result) => result.company.companyNumber).sort()).toEqual(
        expect.arrayContaining(expectedIds.sort()),
      );
    }
  });

  it("returns every record for every exact previous name", () => {
    const previousNames = new Map<string, string[]>();
    for (const company of companies.filter((entry) => entry.oldName)) {
      previousNames.set(company.oldName, [
        ...(previousNames.get(company.oldName) ?? []),
        company.companyNumber,
      ]);
    }

    for (const [oldName, expectedIds] of previousNames) {
      const exact = searchCompanies(index, oldName).filter((result) =>
        result.matchReasons.includes("exact-previous-name"),
      );
      expect(exact.map((result) => result.company.companyNumber).sort()).toEqual(
        expect.arrayContaining(expectedIds.sort()),
      );

      const normalized = normalizeText(oldName);
      const normalizedMatches = searchCompanies(index, normalized).filter((result) =>
        result.matchReasons.includes("exact-previous-name"),
      );
      expect(normalizedMatches.length).toBeGreaterThanOrEqual(expectedIds.length);
    }
  });
});

describe("search behavior", () => {
  it("allows one typo in a short distinctive token only when another word matches exactly", () => {
    const agro = companies.find(
      (company) => company.name === "Everline Agro Private Limited",
    ) as Company;
    const lotusfield = companies.find(
      (company) => company.name === "Lotusfield Agro Private Limited",
    ) as Company;
    const udayan = companies.find(
      (company) => company.name === "Udayan Agro (India) Limited",
    ) as Company;

    expect(ids("Everline Aro Private Limited")).toContain(agro.companyNumber);
    expect(ids("Lotusfield gro Private Limited")).toContain(lotusfield.companyNumber);
    expect(ids("Udayan gro (India) Limited")).toContain(udayan.companyNumber);
  });

  it("does not accept short-token typos without a distinctive exact word", () => {
    expect(ids("xyz gro Private Limited")).toEqual([]);
  });

  it("does not treat common legal words as distinctive exact matches", () => {
    expect(ids("Private Aro Limited")).toEqual([]);
  });

  it("matches compact current and previous names with missing spaces", () => {
    const current = companies.find(
      (company) => company.name === "Manthan Logistics Private Limited",
    ) as Company;
    const previous = companies.find(
      (company) => company.oldName === "Indrayani Healthcare Private Limited",
    ) as Company;

    expect(ids("ManthanLogisticsPrivateLimited")).toContain(current.companyNumber);
    expect(ids("IndrayaniHealthcarePrivateLimited")).toContain(previous.companyNumber);
  });

  it("supports exact six-digit CIN suffix matches as partial matches", () => {
    const target = companies.find(
      (company) => company.companyNumber === "U48131KA2018PTC181652",
    ) as Company;
    const result = searchCompanies(index, "181652").find(
      (entry) => entry.company.companyNumber === target.companyNumber,
    );

    expect(result?.matchReasons).toContain("cin-suffix");
    expect(result?.matchReasons).not.toContain("exact-cin");
    expect(result?.matchReasons).not.toContain("cin-typo");
  });

  it("does not fuzzy-match short numeric CIN queries", () => {
    expect(ids("181651")).not.toContain("U48131KA2018PTC181652");
  });

  it("combines Karnataka and Active filters before pagination", () => {
    const results = searchCompanies(index, "", {
      state: "Karnataka",
      status: "Active",
    });
    expect(results).toHaveLength(35);
  });

  it("prioritises exact registered-name matches over previous-name matches", () => {
    const query = "Indrayani Healthcare Private Limited";
    const results = searchCompanies(index, query);
    const currentMatches = results.filter((result) =>
      result.matchReasons.includes("exact-current-name"),
    );
    const previousMatches = results.filter((result) =>
      result.matchReasons.includes("exact-previous-name"),
    );

    expect(currentMatches).toHaveLength(2);
    expect(previousMatches).toHaveLength(2);
    expect(results.slice(0, currentMatches.length).every((result) =>
      result.matchReasons.includes("exact-current-name"),
    )).toBe(true);
  });

  it("does not lose duplicate registered names", () => {
    const duplicate = companies.find(
      (company) =>
        companies.filter((entry) => entry.name === company.name).length > 1,
    ) as Company;
    const matches = ids(duplicate.name);

    expect(matches.length).toBeGreaterThan(1);
    const exactMatches = searchCompanies(index, duplicate.name).filter((result) =>
      result.matchReasons.includes("exact-current-name"),
    );
    expect(exactMatches.map((result) => result.company.companyNumber).sort()).toEqual(
      companies
        .filter((company) => company.name === duplicate.name)
        .map((company) => company.companyNumber)
        .sort(),
    );
  });

  it("distinguishes exact current-name matches from previous-name matches", () => {
    const overlap = companies.find(
      (company) =>
        company.oldName &&
        companies.some((entry) => entry.name === company.oldName),
    ) as Company;
    const previousMatch = searchCompanies(index, overlap.oldName).find(
      (result) => result.company.companyNumber === overlap.companyNumber,
    );
    const currentMatch = searchCompanies(index, overlap.oldName).find(
      (result) =>
        result.company.name === overlap.oldName &&
        result.company.companyNumber !== overlap.companyNumber,
    );

    expect(previousMatch?.matchReasons).toContain("exact-previous-name");
    expect(previousMatch?.matchedPreviousName).toBe(true);
    expect(currentMatch?.matchReasons).toContain("exact-current-name");
  });

  it("handles spelling mistakes and adjacent character swaps", () => {
    const manthan = companies.find((company) =>
      company.name.startsWith("Manthan Logistics"),
    ) as Company;
    const typoMatches = ids("Manthan Logisitcs");
    expect(typoMatches).toContain(manthan.companyNumber);

    const another = companies.find((company) =>
      company.name.startsWith("Kaveriya Trading"),
    ) as Company;
    expect(ids("Kaveriya Tradign")).toContain(another.companyNumber);
  });

  it("handles missing spaces, abbreviations and different word orders", () => {
    const target = companies.find(
      (company) => company.name === "Kaveriya Trading Private Limited",
    ) as Company;

    expect(ids("KaveriyaTradingPrivateLimited")).toContain(target.companyNumber);
    expect(ids("Kaveriya Trading Pvt Ltd")).toContain(target.companyNumber);
    expect(ids("Private Kaveriya Trading Limited")).toContain(target.companyNumber);
  });

  it("keeps India and Limited meaningful instead of removing them", () => {
    const indiaName = companies.find((company) => company.name.includes("(India)"));
    expect(indiaName).toBeDefined();
    expect(ids(indiaName!.name)).toContain(indiaName!.companyNumber);
  });

  it("offers a one-typo CIN candidate without labeling it exact", () => {
    const target = companies[0];
    const typo =
      target.companyNumber.slice(0, -1) +
      (target.companyNumber.endsWith("0") ? "1" : "0");
    const result = searchCompanies(index, typo).find(
      (entry) => entry.company.companyNumber === target.companyNumber,
    );

    expect(result?.matchReasons).toContain("cin-typo");
    expect(result?.matchReasons).not.toContain("exact-cin");
  });

  it("supports one typo or missing character at the beginning of a CIN", () => {
    const target = companies[0];
    const beginningTypos = [
      `${target.companyNumber.slice(1)}`,
      `${target.companyNumber.slice(0, 1)}${target.companyNumber.slice(2)}`,
    ];

    for (const typo of beginningTypos) {
      const result = searchCompanies(index, typo).find(
        (entry) => entry.company.companyNumber === target.companyNumber,
      );
      expect(result?.matchReasons).toContain("cin-typo");
      expect(result?.matchReasons).not.toContain("exact-cin");
    }
  });

  it("supports partial CIN matches", () => {
    const target = companies[0];
    const result = searchCompanies(index, target.companyNumber.slice(0, 10));
    expect(result.some((entry) => entry.company.companyNumber === target.companyNumber)).toBe(
      true,
    );
  });

  it("returns no unrelated fuzzy matches", () => {
    expect(ids("zxqvplm no-such-enterprise")).toEqual([]);
  });

  it("handles empty, special-character and very long input safely", () => {
    expect(searchCompanies(index, "").length).toBeLessThanOrEqual(
      DEFAULT_SEARCH_CONFIG.maxResults,
    );
    expect(ids("!!!")).toEqual([]);
    expect(ids("a".repeat(10_000))).toEqual([]);
    expect(ids("a".repeat(201))).toEqual([]);
  });

  it("uses state and status filters independently and together", () => {
    const state = companies[0].state;
    const status = companies[0].status;
    const stateOnly = searchCompanies(index, "", { state });
    const statusOnly = searchCompanies(index, "", { status });
    const combined = searchCompanies(index, "", { state, status });

    expect(stateOnly.every((result) => result.company.state === state)).toBe(true);
    expect(statusOnly.every((result) => result.company.status === status)).toBe(true);
    expect(
      combined.every(
        (result) =>
          result.company.state === state && result.company.status === status,
      ),
    ).toBe(true);
  });

  it("combines filters with name and CIN searches", () => {
    const target = companies.find(
      (company) => company.name === "Kaveriya Trading Private Limited",
    ) as Company;
    const nameResults = searchCompanies(index, target.name, {
      state: target.state,
      status: target.status,
    });
    const cinResults = searchCompanies(index, target.companyNumber, {
      state: target.state,
      status: target.status,
    });

    expect(nameResults.some((result) => result.company.companyNumber === target.companyNumber)).toBe(
      true,
    );
    expect(cinResults[0]?.company.companyNumber).toBe(target.companyNumber);
  });

  it("allows ranking thresholds to be configured", () => {
    const target = companies.find((company) =>
      company.name.startsWith("Manthan Logistics"),
    ) as Company;
    const strictConfig = {
      ...DEFAULT_SEARCH_CONFIG,
      nameSimilarityThreshold: 1,
    };
    const strictResults = searchCompanies(index, "Manthan Logisitcs", {}, strictConfig);

    expect(strictResults.some((result) => result.company.companyNumber === target.companyNumber)).toBe(
      false,
    );
  });
});
