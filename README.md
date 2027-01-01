# FileSure Company Search

**[Live Demo](https://filesure-web.vercel.app/)**


A responsive React and TypeScript application for searching **600 fictional Indian company records** by:

- Registered name
- Previous name
- Corporate Identification Number (CIN)

It also supports state/status filtering and browsing the complete dataset.

## Quick start

Requirements: Node.js and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. No backend, database, or API key is required.

## Try these searches

| Query | Expected behavior |
|---|---|
| `Indrayani Healthcare Private Limited` | Exact current-name matches appear before previous-name matches |
| `Everlne Fods` | Finds `Quillon Agro India Private Limited` and its former name |
| `ManthanLogistics` | Matches despite the missing space |
| `U48131KA2018PTC181653` | Offers the `181652` CIN as an approximate match |
| `181652` | Matches the same CIN as a partial suffix |
| Empty search + Karnataka + Active | Returns 35 companies |

> Five companies share the name `Manthan Logistics Private Limited`. CIN, state, status, and incorporation date help distinguish identical or similar names.

## How it works

1. **Load once**
   - Papa Parse reads [public/data/companies.csv](public/data/companies.csv).
   - Rows are validated and indexed without changing the displayed source values.

2. **Filter and match**
   - State and status filters narrow the candidate set.
   - Name matching supports abbreviations, word-order differences, missing spaces, and spelling mistakes.
   - Approximate CIN comparisons run only for CIN-shaped queries.

3. **Rank and explain**
   - Exact registered names outrank exact previous names.
   - Previous-name and approximate-CIN matches are labelled in the UI.
   - Six-digit CIN suffix searches are explicitly marked as partial matches.

4. **Paginate**
   - All matching records are counted before showing 20 results per page.
   - Desktop uses a table; mobile and tablet use cards.

## Short typo handling

A one-edit typo is allowed in a 3–5 character word only when another distinctive word matches exactly.

Common terms such as `Private`, `Limited`, and `India` do not count as distinctive matches. This avoids broad matches for queries such as `xyz gro Private Limited`.

## Commands

| Command | Purpose |
|---|---|
| `npm test` | Run correctness tests |
| `npm run typecheck` | Check TypeScript types |
| `npm run benchmark` | Run the separate search benchmark |
| `npm run build` | Create a production build |

## Benchmark summary

The latest local run passed **29 correctness tests**.

Across 1,696 generated queries, the intended registered name appeared in the top five results in every case. Of these, 1,631 contained actual spelling changes. All 1,631 were successfully retrieved within the top five.

Local Node.js timings use three warmup runs and 20 measured samples:

| Query type | Average | p95 |
|---|---:|---:|
| Exact name | 0.020 ms | 0.031 ms |
| CIN | 0.017 ms | 0.024 ms |
| Misspelled name | 34.882 ms | 45.734 ms |
| Unrelated query | 28.990 ms | 33.849 ms |

These timings measure the search engine only. Browser rendering and device performance may differ.

## Limitations

- Queries over 200 characters are rejected with a prompt to shorten the input.
- Similar names can produce several plausible matches; verify the full CIN before choosing a company.
- The browser loads the complete sample CSV. A production registry with millions of records would require a different indexing and delivery strategy.
