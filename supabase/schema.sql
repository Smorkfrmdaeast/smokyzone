-- Smoky Zone Supabase foundation
-- Run only in the NEW Supabase project's SQL Editor.
-- Firebase remains untouched; this schema does not migrate or delete existing data.

create extension if not exists pgcrypto;

create or replace function public.is_smokyzone_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((auth.jwt() ->> 'email_verified')::boolean, false)
    and lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'ifeanyinuels32@gmail.com',
      'nuelsbussiness@gmail.com'
    );
$$;

revoke all on function public.is_smokyzone_owner() from public;
grant execute on function public.is_smokyzone_owner() to anon, authenticated;

create table if not exists public.site_config (
  id text primary key default 'global',
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint site_config_singleton check (id = 'global')
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  media_key text not null unique,
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null default 0 check (byte_size >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.site_config enable row level security;
alter table public.media_assets enable row level security;

drop policy if exists "Public can read site config" on public.site_config;
create policy "Public can read site config"
on public.site_config for select
to anon, authenticated
using (true);

drop policy if exists "Owners can insert site config" on public.site_config;
create policy "Owners can insert site config"
on public.site_config for insert
to anon, authenticated
with check (public.is_smokyzone_owner());

drop policy if exists "Owners can update site config" on public.site_config;
create policy "Owners can update site config"
on public.site_config for update
to anon, authenticated
using (public.is_smokyzone_owner())
with check (public.is_smokyzone_owner());

drop policy if exists "Public can read media metadata" on public.media_assets;
create policy "Public can read media metadata"
on public.media_assets for select
to anon, authenticated
using (true);

drop policy if exists "Owners can insert media metadata" on public.media_assets;
create policy "Owners can insert media metadata"
on public.media_assets for insert
to anon, authenticated
with check (public.is_smokyzone_owner());

drop policy if exists "Owners can update media metadata" on public.media_assets;
create policy "Owners can update media metadata"
on public.media_assets for update
to anon, authenticated
using (public.is_smokyzone_owner())
with check (public.is_smokyzone_owner());

drop policy if exists "Owners can delete media metadata" on public.media_assets;
create policy "Owners can delete media metadata"
on public.media_assets for delete
to anon, authenticated
using (public.is_smokyzone_owner());

-- Public playback/display; only the two approved Google accounts may upload,
-- replace, or delete objects. Keep the bucket private instead if media must
-- not be publicly viewable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'smokyzone-media',
  'smokyzone-media',
  true,
  52428800,
  array[
    'image/jpeg','image/png','image/webp','image/gif',
    'audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/ogg',
    'video/mp4','video/webm','video/quicktime'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view Smoky Zone media" on storage.objects;
create policy "Public can view Smoky Zone media"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'smokyzone-media');

drop policy if exists "Owners can upload Smoky Zone media" on storage.objects;
create policy "Owners can upload Smoky Zone media"
on storage.objects for insert
to anon, authenticated
with check (
  bucket_id = 'smokyzone-media'
  and public.is_smokyzone_owner()
);

drop policy if exists "Owners can update Smoky Zone media" on storage.objects;
create policy "Owners can update Smoky Zone media"
on storage.objects for update
to anon, authenticated
using (
  bucket_id = 'smokyzone-media'
  and public.is_smokyzone_owner()
)
with check (
  bucket_id = 'smokyzone-media'
  and public.is_smokyzone_owner()
);

drop policy if exists "Owners can delete Smoky Zone media" on storage.objects;
create policy "Owners can delete Smoky Zone media"
on storage.objects for delete
to anon, authenticated
using (
  bucket_id = 'smokyzone-media'
  and public.is_smokyzone_owner()
);
