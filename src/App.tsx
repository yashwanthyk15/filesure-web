import { useEffect, useMemo, useState } from "react";

import { loadCompanies } from "./data/loadCompanies";
import type { Company } from "./domain/company";
import { PAGE_SIZE, paginate } from "./domain/pagination";
import {
  createSearchIndex,
  searchCompanies,
  type SearchResult,
} from "./domain/search";

const INDIAN_CURRENCY = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function Highlight({ value, query }: { value: string; query: string }) {
  const term = query.trim();
  if (!term) return <>{value}</>;
  const normalizedTerm = term.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const normalizedValue = value.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const compactIndex = normalizedValue.indexOf(normalizedTerm);
  const parts: { text: string; highlighted: boolean }[] = [];

  if (compactIndex >= 0) {
    let rawIndex = 0;
    let compactCursor = 0;
    while (rawIndex < value.length && compactCursor < compactIndex) {
      if (/[a-z0-9]/i.test(value[rawIndex])) compactCursor += 1;
      rawIndex += 1;
    }
    let highlightedLength = 0;
    let endIndex = rawIndex;
    while (endIndex < value.length && highlightedLength < normalizedTerm.length) {
      if (/[a-z0-9]/i.test(value[endIndex])) highlightedLength += 1;
      endIndex += 1;
    }
    parts.push(
      { text: value.slice(0, rawIndex), highlighted: false },
      { text: value.slice(rawIndex, endIndex), highlighted: true },
      { text: value.slice(endIndex), highlighted: false },
    );
  } else {
    const words = term.split(/\s+/).filter(Boolean);
    const pattern = words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const pieces = value.split(new RegExp(`(${pattern})`, "gi"));
    for (const piece of pieces) {
      parts.push({
        text: piece,
        highlighted: words.some((word) => piece.toLowerCase() === word.toLowerCase()),
      });
    }
  }

  return (
    <>
      {parts.map((part, index) =>
        part.highlighted ? (
          <mark
            key={`${part.text}-${index}`}
            className="rounded bg-violet-100 px-0.5 text-violet-950"
          >
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

function CopyCin({ cin }: { cin: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(cin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="font-mono text-sm font-semibold tracking-tight text-slate-700">{cin}</code>
      <button
        type="button"
        onClick={copy}
        className="rounded-md p-1.5 text-slate-500 hover:bg-violet-50 hover:text-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-500"
        aria-label={`Copy CIN ${cin}`}
        title={copied ? "Copied" : "Copy CIN"}
      >
        {copied ? (
          <span aria-hidden="true" className="text-xs font-bold">✓</span>
        ) : (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5 fill-current">
            <path d="M6 2.75A2.75 2.75 0 0 0 3.25 5.5v8A2.75 2.75 0 0 0 6 16.25h7A2.75 2.75 0 0 0 15.75 13.5v-8A2.75 2.75 0 0 0 13 2.75H6Zm0 1.5h7c.69 0 1.25.56 1.25 1.25v8c0 .69-.56 1.25-1.25 1.25H6c-.69 0-1.25-.56-1.25-1.25v-8C4.75 4.81 5.31 4.25 6 4.25Z" />
            <path d="M7.5 6.25h4v1.5h-4zM7.5 9h4v1.5h-4z" />
          </svg>
        )}
      </button>
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    Active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    Amalgamated: "bg-blue-50 text-blue-700 ring-blue-200",
    "Strike Off": "bg-rose-50 text-rose-700 ring-rose-200",
    "Under Liquidation": "bg-amber-50 text-amber-700 ring-amber-200",
  };
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
        styles[status] ?? "bg-slate-50 text-slate-700 ring-slate-200"
      }`}
    >
      {status}
    </span>
  );
}

function MatchBadges({ result }: { result: SearchResult }) {
  const approximateCin = result.matchReasons.includes("cin-typo");
  const previousName = result.matchedPreviousName;
  if (!approximateCin && !previousName) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {previousName && (
        <span className="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
          Previous name match
        </span>
      )}
      {approximateCin && (
        <span className="rounded bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800">
          Approximate CIN match
        </span>
      )}
    </div>
  );
}

function CompanyDetails({ result, query }: { result: SearchResult; query: string }) {
  const { company } = result;
  return (
    <div className="min-w-0 space-y-3">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-start gap-2">
          <h2 className="min-w-0 flex-1 break-words font-semibold leading-snug text-slate-900">
            <Highlight value={company.name} query={query} />
          </h2>
          <StatusBadge status={company.status} />
        </div>
        {company.oldName && (
          <p className="mt-1 text-sm text-slate-500">
            Previously: <Highlight value={company.oldName} query={query} />
          </p>
        )}
      </div>
      <MatchBadges result={result} />
      <div className="grid grid-cols-1 gap-y-2 text-sm">
        <div className="min-w-0">
          <span className="mb-0.5 block text-xs text-slate-500">CIN</span>
          <div className="flex min-w-0 items-center">
            <CopyCin cin={company.companyNumber} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4">
          <div className="min-w-0">
            <span className="block text-xs text-slate-500">State</span>
            <span className="text-slate-700">{company.state}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-xs text-slate-500">Incorporated</span>
            <span className="text-slate-700">{formatDate(company.incorporated)}</span>
          </div>
        </div>
      </div>
      <p className="text-sm text-slate-700">
        <span className="text-xs text-slate-500">Paid-up capital: </span>
        {INDIAN_CURRENCY.format(company.paidUpCapitalInr)}
      </p>
    </div>
  );
}

function ResultTable({ results, query }: { results: SearchResult[]; query: string }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:block">
      <div>
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="sticky top-0 z-10 bg-slate-50">
            <tr>
              {["Company", "CIN", "State", "Incorporated", "Status", "Paid-up capital"].map(
                (heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {results.map((result) => (
              <tr key={result.company.companyNumber} className="transition-colors hover:bg-violet-50/60">
                <td className="min-w-[22rem] px-5 py-3.5">
                  <div className="text-sm font-semibold leading-6 text-slate-900">
                    <Highlight value={result.company.name} query={query} />
                  </div>
                  {result.company.oldName && (
                    <div className="mt-1 text-sm leading-5 text-slate-500">
                      Previously: <Highlight value={result.company.oldName} query={query} />
                    </div>
                  )}
                  <div className="mt-2">
                    <MatchBadges result={result} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 align-middle"><CopyCin cin={result.company.companyNumber} /></td>
                <td className="px-5 py-3.5 align-middle text-sm text-slate-700">{result.company.state}</td>
                <td className="whitespace-nowrap px-5 py-3.5 align-middle text-sm text-slate-700">
                  {formatDate(result.company.incorporated)}
                </td>
                <td className="px-5 py-3.5 align-middle"><StatusBadge status={result.company.status} /></td>
                <td className="whitespace-nowrap px-5 py-3.5 align-middle text-sm font-medium text-slate-700">
                  {INDIAN_CURRENCY.format(result.company.paidUpCapitalInr)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultCards({ results, query }: { results: SearchResult[]; query: string }) {
  return (
    <div className="grid gap-3 lg:hidden">
      {results.map((result) => (
        <article
          key={result.company.companyNumber}
          className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
        >
          <CompanyDetails result={result} query={query} />
        </article>
      ))}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Search result pagination" className="flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page === 1}
        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        Previous
      </button>
      <span className="px-2 text-sm text-slate-600">
        Page {page} of {totalPages}
      </span>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page === totalPages}
        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        Next
      </button>
    </nav>
  );
}

export default function App() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    loadCompanies()
      .then((loaded) => {
        if (active) setCompanies(loaded);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Unable to load companies.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const index = useMemo(() => createSearchIndex(companies), [companies]);
  const results = useMemo(
    () => searchCompanies(index, query, { state, status }),
    [index, query, state, status],
  );
  const pageData = useMemo(() => paginate(results, page, PAGE_SIZE), [results, page]);

  useEffect(() => {
    setPage(1);
  }, [query, state, status]);

  const states = useMemo(
    () => [...new Set(companies.map((company) => company.state))].sort(),
    [companies],
  );
  const statuses = useMemo(
    () => [...new Set(companies.map((company) => company.status))].sort(),
    [companies],
  );

  function resetFilters() {
    setState("");
    setStatus("");
  }

  function clearSearch() {
    setQuery("");
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f8f7fb] text-slate-900">
      <header className="relative isolate overflow-hidden bg-[#35103f] text-white">
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 hidden w-[46%] opacity-40 md:block"
        >
          <svg viewBox="0 0 620 270" preserveAspectRatio="xMaxYMax slice" className="h-full w-full">
            <g fill="none" stroke="#bca9c4" strokeWidth="1">
              <path d="M250 270V110l55-25 55 25v160" />
              <path d="M265 270V120l40-18 40 18v150M275 270V128l30-14 30 14v142" />
              <path d="M365 270V72l62-28 62 28v198M385 270V82l42-19 42 19v188" />
              <path d="M500 270V135l48-22 48 22v135M515 270V145l33-15 33 15v125" />
              <path d="M110 270V165l48-22 48 22v105M125 270v-94l33-15 33 15v94" />
            </g>
            <g stroke="#bca9c4" strokeWidth="1" opacity=".5">
              <path d="M250 110l55-25 55 25M365 72l62-28 62 28M500 135l48-22 48 22M110 165l48-22 48 22" />
              <path d="M305 85v185M427 44v226M548 113v157M158 143v127" />
            </g>
          </svg>
        </div>
        <div className="relative mx-auto max-w-7xl px-4 pb-24 pt-4 sm:px-6 sm:pb-28 sm:pt-5 lg:px-8 lg:pb-32">
          <div className="flex items-center justify-between gap-3">
            <img
              src="/filesure-logo.png"
              alt="FileSure"
              className="h-5 w-auto brightness-0 invert sm:h-7"
            />
            <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-white/90">
              Sample data
            </span>
          </div>
          <div className="mt-7 max-w-2xl sm:mt-10">
            <h1 id="search-heading" className="text-3xl font-bold tracking-tight sm:text-4xl">
              Company search
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-violet-100 sm:text-base">
              Find a company by its current name, previous name or CIN.
            </p>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto -mt-16 max-w-7xl px-3 pb-10 sm:px-6 sm:-mt-20 lg:px-8">
        <div className="sr-only">Company search</div>

        <section
          aria-label="Company search filters"
          className="rounded-2xl border border-white/80 bg-white p-3 shadow-[0_18px_45px_rgba(53,16,63,0.14)] sm:p-5"
        >
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(18rem,1fr)_11rem_12rem_auto] lg:items-end">
            <div className="col-span-2 lg:col-span-1">
              <label htmlFor="company-query" className="mb-1.5 block text-sm font-medium text-slate-700">
                Search
              </label>
              <div className="relative">
                <input
                  id="company-query"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Company name, previous name or CIN"
                  className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-10 text-sm outline-none placeholder:text-slate-400 focus:border-violet-600 focus:ring-4 focus:ring-violet-100"
                />
                <svg aria-hidden="true" viewBox="0 0 20 20" className="absolute left-3 top-3 h-5 w-5 fill-slate-400">
                  <path d="M8.5 3a5.5 5.5 0 1 0 3.42 9.83l4.13 4.12 1.06-1.06-4.12-4.13A5.5 5.5 0 0 0 8.5 3Zm0 1.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" />
                </svg>
                {query && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="absolute right-2 top-2 rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    Clear
                  </button>
                )}
              </div>
              {query.trim().length > 200 && (
                <p className="mt-1 text-xs font-medium text-rose-700" role="alert">
                  Search is limited to 200 characters. Shorten your input to continue.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="state-filter" className="mb-1.5 block text-sm font-medium text-slate-700">State</label>
              <select
                id="state-filter"
                value={state}
                onChange={(event) => setState(event.target.value)}
                className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-violet-600 focus:ring-4 focus:ring-violet-100"
              >
                <option value="">All states</option>
                {states.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="status-filter" className="mb-1.5 block text-sm font-medium text-slate-700">Status</label>
              <select
                id="status-filter"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-violet-600 focus:ring-4 focus:ring-violet-100"
              >
                <option value="">All statuses</option>
                {statuses.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>

            {(state || status) && (
              <div className="col-span-2 -mt-1 flex justify-end lg:col-span-1 lg:mt-0">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-9 rounded-lg px-2 text-xs font-semibold text-violet-700 hover:bg-violet-50 focus:outline-none focus:ring-2 focus:ring-violet-500"
                >
                  Reset filters
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="mt-7 sm:mt-8" aria-labelledby="results-heading">
          <h2 id="results-heading" className="sr-only">Company results</h2>

        {loading && (
          <div role="status" className="rounded-xl border border-slate-200 bg-white p-10 text-center">
            <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-violet-200 border-t-violet-700" />
            <p className="mt-3 text-sm text-slate-600">Loading company records…</p>
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
            <p className="font-semibold text-rose-800">We couldn’t load the company data.</p>
            <p className="mt-1 text-sm text-rose-700">{error}</p>
          </div>
        )}

        {!loading && !error && (
          <>
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <p aria-live="polite" className="text-sm text-slate-600">
                <span className="font-semibold text-slate-900">{results.length}</span>{" "}
                {results.length === 1 ? "company" : "companies"} found
              </p>
              {results.length > 0 && (
                <p className="text-xs text-slate-500">
                  Showing {pageData.start + 1}–{pageData.end} of {results.length}
                </p>
              )}
            </div>

            {results.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-violet-50 text-violet-700">
                  <svg aria-hidden="true" viewBox="0 0 20 20" className="h-6 w-6 fill-current">
                    <path d="M8.5 3a5.5 5.5 0 1 0 3.42 9.83l4.13 4.12 1.06-1.06-4.12-4.13A5.5 5.5 0 0 0 8.5 3Zm0 1.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" />
                  </svg>
                </div>
                <h2 className="mt-4 font-semibold text-slate-900">No matching companies</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Check the spelling, try fewer words or the CIN, or reset filters.
                </p>
                {(state || status) && (
                  <button type="button" onClick={resetFilters} className="mt-4 text-sm font-semibold text-violet-700 hover:text-violet-900">
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <>
                <ResultTable results={pageData.items} query={query} />
                <ResultCards results={pageData.items} query={query} />
                <div className="mt-5">
                  <Pagination page={pageData.page} totalPages={pageData.totalPages} onPageChange={setPage} />
                </div>
              </>
            )}
          </>
        )}
        </section>
      </main>
    </div>
  );
}
