import Papa from "papaparse";

import type { Company } from "../domain/company";

const CSV_FIELDS = [
  "company_number",
  "name",
  "old_name",
  "state",
  "incorporated",
  "status",
  "paid_up_capital_inr",
] as const;

type CsvRow = Record<(typeof CSV_FIELDS)[number], string>;

function parseCapital(value: string, rowNumber: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid paid-up capital at CSV row ${rowNumber}`);
  }
  return parsed;
}

export function parseCompaniesCsv(csvText: string): Company[] {
  const parsed = Papa.parse<CsvRow>(csvText, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
  });

  if (parsed.errors.length > 0) {
    throw new Error(`CSV parsing failed: ${parsed.errors[0].message}`);
  }

  const fields = parsed.meta.fields ?? [];
  const missingFields = CSV_FIELDS.filter((field) => !fields.includes(field));
  if (missingFields.length > 0) {
    throw new Error(`CSV is missing required fields: ${missingFields.join(", ")}`);
  }

  const companies = parsed.data.map((row, index) => {
    const rowNumber = index + 2;
    for (const field of CSV_FIELDS) {
      if (typeof row[field] !== "string") {
        throw new Error(`Missing ${field} at CSV row ${rowNumber}`);
      }
    }

    const companyNumber = row.company_number.trim();
    const name = row.name.trim();
    if (!companyNumber || !name) {
      throw new Error(`Missing company number or name at CSV row ${rowNumber}`);
    }

    return {
      companyNumber,
      name,
      oldName: row.old_name.trim(),
      state: row.state.trim(),
      incorporated: row.incorporated.trim(),
      status: row.status.trim(),
      paidUpCapitalInr: parseCapital(row.paid_up_capital_inr.trim(), rowNumber),
    } satisfies Company;
  });

  const ids = new Set<string>();
  for (const company of companies) {
    if (ids.has(company.companyNumber)) {
      throw new Error(`Duplicate CIN: ${company.companyNumber}`);
    }
    ids.add(company.companyNumber);
  }

  return companies;
}

export async function loadCompanies(
  url = "/data/companies.csv",
  fetchImpl: typeof fetch = fetch,
): Promise<Company[]> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Unable to load ${url}: ${response.status}`);
  }
  return parseCompaniesCsv(await response.text());
}
