import type { Company, CompanyFilters } from "./company";

export type MatchReason =
  | "exact-cin"
  | "cin-prefix"
  | "cin-suffix"
  | "cin-typo"
  | "exact-current-name"
  | "exact-previous-name"
  | "normalized-current-name"
  | "normalized-previous-name"
  | "compact-name"
  | "token-name";

export interface SearchResult {
  company: Company;
  score: number;
  matchReasons: MatchReason[];
  matchedPreviousName: boolean;
}

export interface SearchConfig {
  maxQueryLength: number;
  minFuzzyTokenLength: number;
  tokenSimilarityThreshold: number;
  nameSimilarityThreshold: number;
  cinMaxDistance: number;
  maxResults: number;
}

export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
  maxQueryLength: 200,
  minFuzzyTokenLength: 4,
  tokenSimilarityThreshold: 0.72,
  nameSimilarityThreshold: 0.78,
  cinMaxDistance: 1,
  maxResults: Number.POSITIVE_INFINITY,
};

interface IndexedCompany {
  company: Company;
  cin: string;
  currentName: string;
  previousName: string;
  currentTokens: string[];
  previousTokens: string[];
  currentCompact: string;
  previousCompact: string;
}

export interface SearchIndex {
  companies: IndexedCompany[];
  byCin: Map<string, IndexedCompany>;
  byCinSuffix: Map<string, IndexedCompany[]>;
  byNormalizedCurrentName: Map<string, IndexedCompany[]>;
  byNormalizedPreviousName: Map<string, IndexedCompany[]>;
  byCompactCurrentName: Map<string, IndexedCompany[]>;
  byCompactPreviousName: Map<string, IndexedCompany[]>;
}

const ABBREVIATIONS: Record<string, string> = {
  PVT: "PRIVATE",
  LTD: "LIMITED",
};

const COMMON_NAME_TOKENS = new Set(["PRIVATE", "LIMITED", "INDIA"]);

export function normalizeText(value: string): string {
  const decomposed = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const tokens = decomposed
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => ABBREVIATIONS[token] ?? token);

  return tokens.join(" ");
}

function compact(value: string): string {
  return value.replace(/[^A-Z0-9]/g, "");
}

function damerauLevenshtein(left: string, right: string): number {
  const matrix = Array.from({ length: left.length + 1 }, () =>
    Array<number>(right.length + 1).fill(0),
  );

  for (let i = 0; i <= left.length; i += 1) matrix[i][0] = i;
  for (let j = 0; j <= right.length; j += 1) matrix[0][j] = j;

  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );

      if (
        i > 1 &&
        j > 1 &&
        left[i - 1] === right[j - 2] &&
        left[i - 2] === right[j - 1]
      ) {
        matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + cost);
      }
    }
  }

  return matrix[left.length][right.length];
}

export function similarity(left: string, right: string): number {
  if (left === right) return 1;
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 1;
  return 1 - damerauLevenshtein(left, right) / longest;
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(" ") : [];
}

function indexCompany(company: Company): IndexedCompany {
  const currentName = normalizeText(company.name);
  const previousName = normalizeText(company.oldName);
  return {
    company,
    cin: normalizeText(company.companyNumber).replace(/\s/g, ""),
    currentName,
    previousName,
    currentTokens: tokenize(currentName),
    previousTokens: tokenize(previousName),
    currentCompact: compact(currentName),
    previousCompact: compact(previousName),
  };
}

function tokenMatchScore(queryTokens: string[], candidateTokens: string[]): number {
  if (queryTokens.length === 0 || candidateTokens.length === 0) return 0;

  let matched = 0;
  let total = 0;
  for (const queryToken of queryTokens) {
    let best = 0;
    for (const candidateToken of candidateTokens) {
      if (candidateToken === queryToken) {
        best = 1;
        break;
      }
      if (queryToken.length >= 3 && candidateToken.startsWith(queryToken)) {
        best = Math.max(best, 0.9);
      }
      if (queryToken.length >= 4 && candidateToken.length >= 4) {
        best = Math.max(best, similarity(queryToken, candidateToken));
      }
    }
    matched += best;
    total += 1;
  }

  const coverage = matched / total;
  const extraPenalty = Math.max(0, candidateTokens.length - queryTokens.length) * 0.015;
  return Math.max(0, coverage - extraPenalty);
}

function hasDistinctiveShortTokenMatch(
  queryTokens: string[],
  candidateTokens: string[],
): boolean {
  if (queryTokens.length < 2) return false;

  const exactDistinctiveMatches = queryTokens.filter(
    (token) => !COMMON_NAME_TOKENS.has(token) && candidateTokens.includes(token),
  ).length;
  const shortTypos = queryTokens.filter((queryToken) =>
    queryToken.length >= 3 &&
    queryToken.length <= 5 &&
    candidateTokens.some((candidateToken) => {
      if (COMMON_NAME_TOKENS.has(candidateToken)) return false;
      const distance = damerauLevenshtein(queryToken, candidateToken);
      return distance === 1 &&
        Math.max(queryToken.length, candidateToken.length) <= 5;
    }),
  );

  return exactDistinctiveMatches >= 1 && shortTypos.length >= 1;
}

function bestNameScore(
  queryTokens: string[],
  queryCompact: string,
  indexed: IndexedCompany,
  config: SearchConfig,
): { score: number; matchedPreviousName: boolean; reasons: MatchReason[] } {
  const candidates = [
    {
      normalized: indexed.currentName,
      compact: indexed.currentCompact,
      tokens: indexed.currentTokens,
      previous: false,
      exactReason: "exact-current-name" as const,
      normalizedReason: "normalized-current-name" as const,
    },
    {
      normalized: indexed.previousName,
      compact: indexed.previousCompact,
      tokens: indexed.previousTokens,
      previous: true,
      exactReason: "exact-previous-name" as const,
      normalizedReason: "normalized-previous-name" as const,
    },
  ].filter((candidate) => candidate.normalized);

  let best = { score: 0, matchedPreviousName: false, reasons: [] as MatchReason[] };
  for (const candidate of candidates) {
    const reasons: MatchReason[] = [];
    let score = 0;
    const queryNormalized = queryTokens.join(" ");

    if (queryNormalized === candidate.normalized) {
      reasons.push(candidate.exactReason);
      score = 900;
    } else if (queryCompact === candidate.compact) {
      reasons.push("compact-name");
      score = 850;
    } else if (
      queryCompact.length >= 8 &&
      candidate.compact.startsWith(queryCompact)
    ) {
      reasons.push("compact-name");
      score = 800;
    } else {
      const tokenScore = tokenMatchScore(queryTokens, candidate.tokens);
      if (tokenScore >= config.nameSimilarityThreshold) {
        reasons.push("token-name");
        score = 600 + tokenScore * 100;
      } else if (
        hasDistinctiveShortTokenMatch(queryTokens, candidate.tokens)
      ) {
        reasons.push("token-name");
        score = 590 + tokenScore * 100;
      }
    }

    if (score > best.score) {
      best = { score, matchedPreviousName: candidate.previous, reasons };
    }
  }
  return best;
}

export function createSearchIndex(companies: Company[]): SearchIndex {
  const companiesIndex = companies.map(indexCompany);
  const byCinSuffix = new Map<string, IndexedCompany[]>();
  const byNormalizedCurrentName = new Map<string, IndexedCompany[]>();
  const byNormalizedPreviousName = new Map<string, IndexedCompany[]>();
  const byCompactCurrentName = new Map<string, IndexedCompany[]>();
  const byCompactPreviousName = new Map<string, IndexedCompany[]>();

  function addToMap(
    map: Map<string, IndexedCompany[]>,
    key: string,
    indexedCompany: IndexedCompany,
  ) {
    if (!key) return;
    const existing = map.get(key) ?? [];
    existing.push(indexedCompany);
    map.set(key, existing);
  }

  for (const indexedCompany of companiesIndex) {
    const cinSuffix = indexedCompany.cin.slice(-6);
    const suffixMatches = byCinSuffix.get(cinSuffix) ?? [];
    suffixMatches.push(indexedCompany);
    byCinSuffix.set(cinSuffix, suffixMatches);
    addToMap(byNormalizedCurrentName, indexedCompany.currentName, indexedCompany);
    addToMap(byNormalizedPreviousName, indexedCompany.previousName, indexedCompany);
    addToMap(byCompactCurrentName, indexedCompany.currentCompact, indexedCompany);
    addToMap(byCompactPreviousName, indexedCompany.previousCompact, indexedCompany);
  }

  return {
    companies: companiesIndex,
    byCin: new Map(companiesIndex.map((company) => [company.cin, company])),
    byCinSuffix,
    byNormalizedCurrentName,
    byNormalizedPreviousName,
    byCompactCurrentName,
    byCompactPreviousName,
  };
}

export function searchCompanies(
  index: SearchIndex,
  query: string,
  filters: CompanyFilters = {},
  config: SearchConfig = DEFAULT_SEARCH_CONFIG,
): SearchResult[] {
  const trimmedQuery = query.trim();
  const boundedQuery = trimmedQuery.slice(0, config.maxQueryLength);
  const truncated = trimmedQuery.length > config.maxQueryLength;
  const normalizedQuery = normalizeText(boundedQuery);
  const compactQuery = compact(normalizedQuery);
  const queryTokens = tokenize(normalizedQuery);

  const state = filters.state?.trim() ?? "";
  const status = filters.status?.trim() ?? "";
  const hasOnlySafeCharacters =
    boundedQuery.length === 0 || /^[A-Z0-9\s.&()-]+$/i.test(boundedQuery);
  if (!hasOnlySafeCharacters) return [];

  const filteredIndex = index.companies.filter(
    ({ company }) =>
      (!state || company.state === state) && (!status || company.status === status),
  );

  if (!compactQuery) {
    return filteredIndex
      .slice(0, config.maxResults)
      .map(({ company }) => ({
        company,
        score: 0,
        matchReasons: [],
        matchedPreviousName: false,
      }));
  }

  const cinQuery = compactQuery;
  const compactCinCandidate = boundedQuery.replace(/\s/g, "");
  const isCinQuery =
    /^\d+$/.test(compactCinCandidate) ||
    /^U\d{5}[A-Z0-9-]*$/i.test(compactCinCandidate) ||
    (compactCinCandidate.length >= 20 &&
      compactCinCandidate.length <= 22 &&
      /^(?:[A-Z]\d{5}|[A-Z]\d{4}|\d{5})[A-Z]{2}\d{4}(?:PTC|PLC)\d{6}$/i.test(compactCinCandidate));
  const isNameQuery = !isCinQuery;
  const shouldCompareCin = isCinQuery && cinQuery.length >= 4;
  const results: SearchResult[] = [];

  if (truncated) return [];

  if (/^\d{6}$/.test(cinQuery)) {
    const suffixMatches = (index.byCinSuffix.get(cinQuery) ?? []).filter(
      ({ company }) =>
        (!state || company.state === state) &&
        (!status || company.status === status),
    );
    return suffixMatches
      .map(({ company }) => ({
        company,
        score: 1750,
        matchReasons: ["cin-suffix"] as MatchReason[],
        matchedPreviousName: false,
      }))
      .sort((left, right) =>
        left.company.companyNumber.localeCompare(right.company.companyNumber),
      )
      .slice(0, config.maxResults);
  }

  if (isCinQuery && cinQuery.length >= 4) {
    const exactCin = index.byCin.get(cinQuery);
    if (
      exactCin &&
      (!state || exactCin.company.state === state) &&
      (!status || exactCin.company.status === status)
    ) {
      return [{
        company: exactCin.company,
        score: 2000,
        matchReasons: ["exact-cin"],
        matchedPreviousName: false,
      }];
    }
  }

  const exactCurrent = index.byNormalizedCurrentName.get(normalizedQuery) ?? [];
  const exactPrevious = index.byNormalizedPreviousName.get(normalizedQuery) ?? [];
  if (exactCurrent.length > 0 || exactPrevious.length > 0) {
    const matchingCompanies = new Map<string, SearchResult>();
    const addMatches = (
      matches: readonly IndexedCompany[],
      reason: "exact-current-name" | "exact-previous-name",
    ) => {
      for (const indexed of matches) {
        const { company } = indexed;
        if (
          (state && company.state !== state) ||
          (status && company.status !== status)
        ) {
          continue;
        }
        const existing = matchingCompanies.get(company.companyNumber);
        matchingCompanies.set(company.companyNumber, {
          company,
          score: reason === "exact-current-name" ? 1000 : 900,
          matchReasons: [...(existing?.matchReasons ?? []), reason],
          matchedPreviousName: reason === "exact-previous-name",
        });
      }
    };

    addMatches(exactCurrent, "exact-current-name");
    addMatches(exactPrevious, "exact-previous-name");
    return [...matchingCompanies.values()]
      .sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        return left.company.companyNumber.localeCompare(right.company.companyNumber);
      })
      .slice(0, config.maxResults);
  }

  const compactCurrent = index.byCompactCurrentName.get(compactQuery) ?? [];
  const compactPrevious = index.byCompactPreviousName.get(compactQuery) ?? [];
  if (compactCurrent.length > 0 || compactPrevious.length > 0) {
    const matchingCompanies = new Map<string, SearchResult>();
    const addMatches = (
      matches: readonly IndexedCompany[],
      previous: boolean,
    ) => {
      for (const indexed of matches) {
        const { company } = indexed;
        if (
          (state && company.state !== state) ||
          (status && company.status !== status)
        ) {
          continue;
        }
        const existing = matchingCompanies.get(company.companyNumber);
        matchingCompanies.set(company.companyNumber, {
          company,
          score: 850,
          matchReasons: [...(existing?.matchReasons ?? []), "compact-name"],
          matchedPreviousName: previous,
        });
      }
    };

    addMatches(compactCurrent, false);
    addMatches(compactPrevious, true);
    return [...matchingCompanies.values()]
      .sort((left, right) =>
        left.company.companyNumber.localeCompare(right.company.companyNumber),
      )
      .slice(0, config.maxResults);
  }

  for (const indexed of filteredIndex) {
    let cinScore = 0;
    let cinReasons: MatchReason[] = [];

    if (shouldCompareCin) {
      const cinDistance = damerauLevenshtein(cinQuery, indexed.cin);
      if (cinQuery === indexed.cin) {
        cinScore = 2000;
        cinReasons = ["exact-cin"];
      } else if (indexed.cin.startsWith(cinQuery)) {
        cinScore = 1800;
        cinReasons = ["cin-prefix"];
      } else if (
        Math.abs(cinQuery.length - indexed.cin.length) <= 1 &&
        cinDistance <= config.cinMaxDistance
      ) {
        cinScore = 1600 - cinDistance * 100;
        cinReasons = ["cin-typo"];
      }
    }

    const nameResult = isNameQuery
      ? bestNameScore(queryTokens, compactQuery, indexed, config)
      : { score: 0, matchedPreviousName: false, reasons: [] as MatchReason[] };
    const score = Math.max(cinScore, nameResult.score);
    const matchReasons = cinScore >= nameResult.score ? cinReasons : nameResult.reasons;
    if (score > 0) {
      results.push({
        company: indexed.company,
        score,
        matchReasons,
        matchedPreviousName: nameResult.matchedPreviousName,
      });
    }
  }

  return results
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      return left.company.companyNumber.localeCompare(right.company.companyNumber);
    })
    .slice(0, config.maxResults);
}
