# Pilot

Practice tools for pilots. So far: two IFR procedure trainers, one for holding patterns and one for instrument approaches.

![Holding trainer on the second lap of a hold: six flight instruments, radio stack, and a chart with the track flown](docs/holding-trainer.png)

The debrief scores the flight and shows the track against the still-air pattern:

![Debrief with the flown track, a score of 80 out of 100 and per-criterion points](docs/holding-debrief.png)

The approach trainer flies published US approaches from the FAA's current data, here the ILS to runway 16 at Bellingham
just after breaking out of the cloud:

![Approach trainer on short final: the runway in sight above the instruments, the briefing, a plan view and a profile](docs/approach-trainer.png)

- `apps/web`: Angular and Bootstrap front end
- `apps/api`: NestJS API with TypeORM
- MySQL 8.4 for scenarios, past flights and the FAA procedures
- `docker-compose.yml`: runs all three

## Run it

```sh
docker compose up --build
```

Then open http://localhost:8080. Ports and database credentials can be changed by copying `.env.example` to `.env`.

The first start downloads the FAA procedures (about 9 MB), so the API needs internet access then, and again every
28 days for the next cycle. Set `NAV_DATA_AUTO_IMPORT=false` to turn that off.

## Develop

Run the database in Docker and the two apps on your machine:

```sh
docker compose up -d db

cd apps/api
cp .env.example .env
npm install
npm run start:dev      # http://localhost:3000/api

cd apps/web
npm install
npm start              # http://localhost:4200, proxies /api to the API
```

Angular 21 is used because Angular 22 needs Node 24.15 or newer. If `npm install` fails with
`Cannot read properties of null (reading 'edgesOut')`, your npm has a known bug: run
`npx npm@11.21.3 install` instead, or update npm.

Tests: `npm test` in `apps/api`, and `npm test -- --watch=false` in `apps/web`.

## Layout

Each procedure gets its own folder inside `ifr-procedures` on both sides:

```
apps/api/src/ifr-procedures/
  holds/            scenario generator, entities, REST endpoints
  approaches/       scenario generator, entities, REST endpoints
    cifp/           FAA data: download, ARINC 424 reader, procedure builder, chart links
apps/web/src/app/ifr-procedures/
  instruments/      SVG gauges shared by the trainers: airspeed, attitude, altimeter, turn coordinator, HSI, VSI
  holds/
    core/           flight model, hold geometry, phase tracking and scoring (no Angular)
    hold-trainer    the cockpit page
    hold-map        chart of the hold and the track flown
    hold-debrief    scoring breakdown, also used by the history page
  approaches/
    core/           what the receivers show, progress along the approach and scoring (no Angular)
    approach-trainer, approach-map, approach-debrief, approach-history
    windscreen      the view ahead once the runway is in sight
```

## Holding trainer

The API draws a random clearance (VOR, VOR/DME fix or NDB; left or right turns; timed or DME legs)
with random wind, turbulence and altimeter setting. You fly it on the instruments, choose the entry
before the fix, and the flight ends after the entry and two laps. The debrief scores the entry chosen
and flown, fix passage, altitude, speed, leg length and inbound tracking, and saves the flight.

Navaids are invented and bearings are all magnetic; this is a procedures trainer, not a source of
navigation data. The flight model is deliberately simple.

## Approach trainer

Procedures come from the FAA's Coded Instrument Flight Procedures (CIFP), which the API downloads and loads into
MySQL at start-up and again when a new 28-day cycle takes effect. About 9,000 approaches can be flown: ILS, LOC, VOR,
NDB and RNAV (GPS), each linked to its FAA chart where one could be matched. Only US airports are covered, because
that is what the FAA publishes; Canadian procedure data is not freely available.

Pick a kind of approach, an airport or a specific procedure, or leave it to chance. The flight starts either on
vectors to final or at the start of a published transition. The weather is drawn around minimums, so about one
approach in three ends in a missed approach. The debrief scores the altimeter setting, altitudes before the final
approach fix, course and glidepath tracking (or the step-down descent), speed, and the decision at minimums.

What it does not do yet:

- Course reversals. Transitions that need a procedure turn or a hold are left out, so those approaches start on vectors.
- Charted minimums. The FAA data has none, so the trainer suggests a typical DA or MDA and the pilot sets the charted
  one from the linked chart.
- Circling approaches, back courses, RNP AR, LDA and SDF approaches.
- Flying the missed approach. The flight ends when it is started; the published procedure is shown in words.

The plane is flat and local to each runway, with magnetic bearings throughout. Like the hold trainer, this is for
practising procedures, not for navigation.

The database tables are created from the entities at start-up (`DB_SYNCHRONIZE=true`). Switch to
migrations before the stored flights matter.
