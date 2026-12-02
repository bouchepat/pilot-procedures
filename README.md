# Pilot

Practice tools for pilots. The first one is a holding-pattern trainer under IFR procedures.

- `apps/web`: Angular and Bootstrap front end
- `apps/api`: NestJS API with TypeORM
- MySQL 8.4 for scenarios and past flights
- `docker-compose.yml`: runs all three

## Run it

```sh
docker compose up --build
```

Then open http://localhost:8080. Ports and database credentials can be changed by copying `.env.example` to `.env`.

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
apps/api/src/ifr-procedures/holds/     scenario generator, entities, REST endpoints
apps/web/src/app/ifr-procedures/holds/
  core/           flight model, hold geometry, phase tracking and scoring (no Angular)
  instruments/    SVG gauges: airspeed, attitude, altimeter, turn coordinator, HSI, VSI
  hold-trainer    the cockpit page
  hold-map        chart of the hold and the track flown
  hold-debrief    scoring breakdown, also used by the history page
```

## Holding trainer

The API draws a random clearance (VOR, VOR/DME fix or NDB; left or right turns; timed or DME legs)
with random wind, turbulence and altimeter setting. You fly it on the instruments, choose the entry
before the fix, and the flight ends after the entry and two laps. The debrief scores the entry chosen
and flown, fix passage, altitude, speed, leg length and inbound tracking, and saves the flight.

Navaids are invented and bearings are all magnetic; this is a procedures trainer, not a source of
navigation data. The flight model is deliberately simple.

The database tables are created from the entities at start-up (`DB_SYNCHRONIZE=true`). Switch to
migrations before the stored flights matter.
