FileSure Company Search
Search 600 fictional Indian company records by registered name, previous name or Corporate Identification Number (CIN). Filter by state and status, or leave the search box empty to browse all records.

Why the CIN matters — Five companies share the name Manthan Logistics Private Limited. Two of them are active in Telangana. Their incorporation dates and CINs distinguish them even after both filters are applied. The app keeps each CIN as a separate result and lets you copy it directly.
Try these searches
Query	What to look for
Indrayani Healthcare Private Limited	Two current-name matches appear first, followed by two companies that previously used that name.
Everlne Fods	Quillon Agro India Private Limited appears with its former name, Everline Foods Pvt Ltd.
ManthanLogistics	Seven records match despite the missing space.
U48131KA2018PTC181653	The app labels the CIN ending in 181652 as an approximate match.
181652	The same company appears with a partial CIN match.
Empty query, Karnataka, Active	35 companies across two pages, with 20 on the first page.
Run locally
Install Node.js and npm. From the project directory, run
npm install
npm run dev
Open the local URL printed by Vite. No backend, database or API key is required.
How search works
The app uses React, TypeScript, Vite and Tailwind CSS. The search logic runs independently of React so Vitest can check rankings directly against the [original CSV](public/data/companies.csv).
1. Load once. Papa Parse reads the CSV. The app validates each row and prepares searchable versions of current and former names while preserving their original spelling for display.
2. Filter and match. State and status narrow the candidates. Name matching handles abbreviations, word order, missing spaces and spelling errors. Only queries that resemble CINs trigger approximate identifier comparisons.
3. Rank and explain. Exact registered names outrank exact previous names. Results show why a former name or approximate CIN matched. A six-digit suffix must match exactly and is labelled as partial.
4. Paginate. The UI counts all matching records before displaying 20 per page. Desktop tables and mobile cards show the CIN, state, status, incorporation date and paid-up capital.
Handling short typos
A strict threshold originally missed Everline Aro because Agro had lost one letter. The search now allows a one-edit typo in a three-to-five-character word when another distinctive word matches exactly. Common terms such as Private, Limited and India cannot trigger this exception. This keeps a query like xyz gro Private Limited from matching on the legal suffix alone.
Tests and benchmarks
Command	Purpose
npm test	Run the correctness tests
npm run typecheck	Check TypeScript types
npm run benchmark	Run the separate search benchmark
npm run build	Create the production build
The latest local run passed 29 correctness tests. Across 1,696 generated single-edit queries, the intended company appeared in the first five results in all 1,696 cases. This measures top-five retrieval on this specific test set. It does not measure first-result accuracy or the rate of unrelated results.

Local Node.js timings used three warmup runs and 20 measured samples per category.
Query type	Mean	95th percentile
Exact name	0.020 ms	0.031 ms
CIN	0.017 ms	0.024 ms
Misspelled name	34.882 ms	45.734 ms
Unrelated query	28.990 ms	33.849 ms
These timings cover the search engine only. Browser rendering and device performance can affect the time a user experiences.
Limits
- Queries longer than 200 characters receive a prompt to shorten the input.
- Similar names can produce several plausible matches. Verify the full CIN before choosing a company.
- The browser loads the entire sample CSV. A registry with millions of records would need a different indexing and delivery strategy.