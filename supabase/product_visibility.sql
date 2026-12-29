create table if not exists public.product_visibility (
  product_id text primary key,
  is_visible boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.product_visibility enable row level security;

-- Storefront reads use the service role through the server route. Writes are only
-- available through that route after its admin password check.
