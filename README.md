# KEIRIN ORACLE

独立した競輪データ・予想分析プラットフォーム。

## Architecture

- Frontend: static HTML/CSS/JS on Vercel
- API: Vercel Node.js functions in `api/`
- Database: dedicated Supabase project (separate from the boat-race project)
- Prediction: transparent baseline model in `lib/engine.js`; trained models are not marked active until time-split validation succeeds
- Scheduled jobs: Supabase Cron can invoke protected Edge Functions; automated ingestion must use a source with explicit reuse permission

## Database setup

The initial schema is in `supabase/migrations/20261205000100_initial_keirin_schema.sql`.

Create a new Supabase project named `keirin-oracle-db` in the Japan (Tokyo) region. Do not reuse the boat-race project. Apply the migration only after the new project reports `ACTIVE_HEALTHY`.

## Vercel environment variables

Set these in Project Settings → Environment Variables (Production and Preview as appropriate):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only; never expose as a NEXT_PUBLIC variable)

After setting the variables, redeploy and verify `/api/health`.

## API status

- `GET /api/today`: retrieves the public schedule page; this does not ingest race-card data.
- `GET /api/race?venue=<slug>&race=<1-12>`: reads verified entries and a saved pre-race prediction.
- `GET /api/health`: checks the dedicated database connection without exposing credentials.
- `POST /api/sync`: protected import endpoint for a licensed/authorized data provider. Requires `Authorization: Bearer <ORACLE_CRON_SECRET>` and a JSON body with `source` and `races`.
- `oracle-import`: validates and upserts authorized race cards, riders, odds, results and payouts; it then triggers pre-race predictions and result evaluation.
- `oracle-ingest`: intentionally disabled. KDreams' site policy states that site content is copyrighted and unauthorized copying/reproduction is prohibited. Do not enable bulk collection or republishing without permission or a data license.

## Data quality rules

1. Store race entries and a timestamped prediction before the scheduled start.
2. Never backfill a prediction and treat it as a pre-race prediction.
3. Preserve raw source snapshots and source timestamps for audit.
4. Compare only confirmed results and payouts.
5. Keep training, validation, and test sets chronological to prevent future leakage.
6. Publish hit rate and return rate only with sample count, stake basis, and a clearly defined evaluation window.
7. Do not publish a probability or expected return if required source fields are missing.

## Local tests

```sh
node --test
```


## Authorized import payload

The protected `POST /api/sync` endpoint accepts normalized JSON from a source whose terms permit this use. Each race contains `race_key`, `race_date` (YYYY-MM-DD), `venue_id`, `race_number`, optional `start_at`, and an `entries` array. Each entry contains a `rider` object (stable `id` and `name`) and an `entry` object (`car_number`, `race_points`, `season_stats`, `line_id`, `line_position`, etc.). Optional `odds`, `result`, and `payouts` are accepted. The importer never creates a pre-race prediction for a race whose start time has passed.
