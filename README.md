# KEIRIN ORACLE

独立した競輪データ・予想分析プラットフォーム。

## Architecture

- Frontend: static HTML/CSS/JS on Vercel
- API: Vercel Node.js functions in `api/`
- Database: dedicated Supabase project (separate from the boat-race project)
- Prediction: transparent baseline model in `lib/engine.js`; trained models are not marked active until time-split validation succeeds
- Scheduled jobs: GitHub Actions; ingestion is enabled only after source access and database credentials are configured

## Database setup

The initial schema is in `supabase/migrations/20261205000100_initial_keirin_schema.sql`.

Create a new Supabase project named `keirin-oracle-db` in the Japan (Tokyo) region. Do not reuse the boat-race project. Apply the migration only after the new project reports `ACTIVE_HEALTHY`.

## Vercel environment variables

Set these in Project Settings → Environment Variables (Production and Preview as appropriate):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only; never expose as a NEXT_PUBLIC variable)

After setting the variables, redeploy and verify `/api/health`.

## API status

- `GET /api/today`: attempts to retrieve today's public schedule; reports an upstream error instead of fabricating a schedule.
- `GET /api/race?venue=<slug>&race=<1-12>`: returns 503 until verified entry data is connected.
- `GET /api/health`: checks the dedicated database connection without exposing credentials.
- `GET /api/sync`: current placeholder only; automated ingestion is not yet active.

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
