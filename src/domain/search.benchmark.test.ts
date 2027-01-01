import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { parseCompaniesCsv } from "../data/loadCompanies";
import { createSearchIndex, searchCompanies } from "./search";

const csvText = readFileSync(resolve(process.cwd(), "public/data/companies.csv"), "utf8");
const companies = parseCompaniesCsv(csvText);
const index = createSearchIndex(companies);

function percentile(values: number[], percentage: number) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil((sorted.length * percentage) / 100) - 1];
}

function measure(queries: string[], samples = 20) {
  for (let warmup = 0; warmup < 3; warmup += 1) {
    for (const query of queries) searchCompanies(index, query);
  }

  const durations: number[] = [];
  for (let sample = 0; sample < samples; sample += 1) {
    for (const query of queries) {
      const started = performance.now();
      searchCompanies(index, query);
      durations.push(performance.now() - started);
    }
  }
  return {
    average: durations.reduce((sum, duration) => sum + duration, 0) / durations.length,
    p95: percentile(durations, 95),
    maximum: Math.max(...durations),
  };
}

describe("search benchmarks", () => {
  it("reports warm latency across search categories", () => {
    const exactNames = companies.map((company) => company.name);
    const previousNames = companies
      .filter((company) => company.oldName)
      .map((company) => company.oldName);
    const cinQueries = companies.map((company) => company.companyNumber);
    const misspellings = exactNames.slice(0, 25).map((name) =>
      name.length > 5 ? `${name.slice(0, 4)}${name[5]}${name[4]}${name.slice(6)}` : name,
    );

    const report = {
      exactNames: measure(exactNames),
      misspellings: measure(misspellings),
      previousNames: measure(previousNames),
      cinQueries: measure(cinQueries),
      irrelevantQueries: measure(["zxqvplm no-such-enterprise"]),
      overLongInput: measure(["a".repeat(10_000)]),
    };
    console.info("Search benchmark:", JSON.stringify(report, null, 2));
    expect(report.exactNames.average).toBeGreaterThanOrEqual(0);
  }, 120_000);

  it("reports typo recall and the exact failures", () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let seed = 731_991;
    const random = () => {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      return seed / 0x1_0000_0000;
    };

    function mutate(value: string, operation: "insertion" | "deletion" | "substitution" | "swap") {
      const characters = [...value];
      const candidates = characters
        .map((character, index) => ({ character, index }))
        .filter(({ character }) => /[a-z]/i.test(character));
      const selected = candidates[Math.floor(random() * candidates.length)];
      if (!selected) return value;
      const index = selected.index;
      if (operation === "insertion") {
        characters.splice(index + 1, 0, alphabet[Math.floor(random() * alphabet.length)]);
      } else if (operation === "deletion") {
        characters.splice(index, 1);
      } else if (operation === "substitution") {
        characters[index] = alphabet[Math.floor(random() * alphabet.length)];
      } else if (index + 1 < characters.length && /[a-z]/i.test(characters[index + 1])) {
        [characters[index], characters[index + 1]] = [characters[index + 1], characters[index]];
      }
      return characters.join("");
    }

    const operations = ["insertion", "deletion", "substitution", "swap"] as const;
    const uniqueNames = [...new Set(companies.map((company) => company.name))];
    const failures: Array<{
      query: string;
      expected: string;
      returned: string[];
      operation: string;
    }> = [];
    let topFive = 0;

    for (const name of uniqueNames) {
      for (const operation of operations) {
        const query = mutate(name, operation);
        const results = searchCompanies(index, query).slice(0, 5);
        const intended = companies.filter((company) => company.name === name);
        if (results.some((result) =>
          intended.some((company) => company.companyNumber === result.company.companyNumber),
        )) {
          topFive += 1;
        } else {
          failures.push({
            query,
            expected: name,
            returned: results.map((result) => result.company.name),
            operation,
          });
        }
      }
    }

    const attempted = uniqueNames.length * operations.length;
    console.info("Typo benchmark:", JSON.stringify({
      attempted,
      topFive,
      recall: topFive / attempted,
      failures,
    }, null, 2));
    expect(failures.length).toBeGreaterThanOrEqual(0);
  }, 120_000);
});
