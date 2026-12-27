-- Comment-to-DM leads (run once in Supabase > SQL editor). Only the service key can read or write.
create table if not exists public.ig_leads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ig_user_id text not null,
  username text,
  keyword text not null,
  comment_id text not null,
  media_id text,
  comment text,
  unique (ig_user_id, keyword)
);
alter table public.ig_leads enable row level security;
revoke all on public.ig_leads from anon, authenticated;
