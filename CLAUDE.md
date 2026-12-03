# Pilot

Practice tools for pilots. Today: two IFR procedure trainers (holding patterns, instrument approaches).
`README.md` has the user-facing description, the folder layout and the known limits; read it first.

## Stack

- `apps/web`: Angular 21 (standalone components, signals, OnPush), Bootstrap, Vitest through `ng test`
- `apps/api`: NestJS 12, ESM (`"type": "module"`, relative imports end in `.js`), TypeORM, Vitest, oxlint
- MySQL 8.4, tables created from the entities (`DB_SYNCHRONIZE=true`, no migrations yet)
- `docker-compose.yml` runs db, api and web (nginx) together on http://localhost:8080

`apps/api` has its own `CLAUDE.md`/`AGENTS.md` and NestJS skills; follow them for API work.

## Commands

```sh
docker compose up --build -d      # whole stack, http://localhost:8080
docker compose up -d db           # database only, on host port 3307

cd apps/api && cp .env.example .env && npm install
npm run start:dev                 # http://localhost:3000/api
npm test                          # vitest run
npm run lint                      # only `no-misused-spread` warnings are expected
npm run build

cd apps/web && npm install
npm start                         # http://localhost:4200, proxies /api to :3000
npm test -- --watch=false
npm run build
```

- Stay on Angular 21: Angular 22 needs Node 24.15 or newer.
- If `npm install` fails with `Cannot read properties of null (reading 'edgesOut')`, use `npx -y npm@11.21.3 install`.
- The Docker images are built from source, so rebuild (`docker compose up --build -d`) to see a change at :8080.

## How the code is organised

- Each procedure has its own folder under `ifr-procedures` on both sides (`holds`, `approaches`). A new procedure
  gets a new folder, a route in `ifr-procedures.routes.ts`, a nav entry and a card on the home page.
- Web `core/` folders hold the flight model, geometry, tracking and scoring as plain TypeScript with no Angular
  imports, and carry the unit tests. Components stay thin.
- `instruments/` holds the SVG gauges shared by both trainers. The approach trainer reuses the holds flight model
  (`holds/core/flight-model.ts`).
- The API generates scenarios and stores attempts; the browser flies and scores them. The scenario types are
  written twice and must be kept in step by hand: `approach.types.ts` / `hold-scenario.types.ts` in the API,
  `core/models.ts` in the web app.
- Scenario generators take an injected `rng` so tests are deterministic.

## Conventions that are easy to get wrong

- Positions are a flat local plane in nautical miles, x east and y north, rotated to magnetic north. All bearings
  and headings are magnetic. For approaches the origin is the runway threshold.
- Altitudes are feet MSL unless a name says height; speeds are knots.
- Arc legs (AF, RF) are stored as 5-degree chords in `leg.path`.

## FAA data (approaches)

- `approaches/cifp/` downloads the FAA CIFP file (ARINC 424, fixed width) at start-up and checks every 6 hours for
  a new 28-day cycle. `airac.ts` computes cycle dates and URLs; `arinc424.ts` holds the column positions;
  `procedure-builder.ts` turns records into procedures; `chart-index.ts` matches FAA chart PDFs.
- Tests use the small fixture `cifp/testing/sample.cifp.txt`. To run the builder over a whole file, set
  `CIFP_FILE=<path to FAACIFP18>` before `npm test`.
- Requests to the FAA use the generic User-Agent `ifr-procedures-trainer`. Never put a name, email address or
  other personal detail in requests to outside services.
- The data has no minimums; `typicalMinimums` in `scenario-generator.ts` supplies typical ones.
- Left out on purpose so far: course reversals (HF/PI legs), circling, back course, RNP AR, LDA/SDF, and flying
  the missed approach. US airports only.

## Checking a change

Unit tests cover the maths, not the page. For anything that touches a trainer, rebuild the stack and fly it in the
browser (a puppeteer-core script driving the knobs works well), check the console for errors, and check the
layout at about 420 px wide as well as desktop. Delete test flights from the attempts tables afterwards.

## Working rules

- UI and README wording: plain language, sentence case, describe what the pilot sees and does.
- Update `README.md` (and the screenshots in `docs/` when the look changes) with any user-visible change.
