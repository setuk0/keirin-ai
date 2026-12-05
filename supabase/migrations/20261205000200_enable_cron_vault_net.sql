-- Scheduling and secure secret storage for authorized ingestion workers.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;
create extension if not exists supabase_vault with schema vault;
