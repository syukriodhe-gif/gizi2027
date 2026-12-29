-- ============================================================================
-- SISPERMBG GiziSync — Supabase PostgreSQL Schema, RLS, Atomic RPC & Realtime
-- Proyek Supabase Target: MBG PROJEK (https://fpfcovakkldcujntaxmr.supabase.co)
--
-- CARA PENGGUNAAN:
-- 1. Buka Supabase Dashboard -> SQL Editor -> New Query.
-- 2. Tempel seluruh isi file ini lalu klik "Run".
-- 3. Aktifkan Google Provider di Authentication -> Providers -> Google.
-- 4. Tambahkan URL aplikasi Anda (localhost:3000 & domain Vercel) di:
--    Authentication -> URL Configuration -> Site URL & Redirect URLs.
-- ============================================================================

-- 1. Ekstensi standar
create extension if not exists pgcrypto;

-- 2. Tabel Pengguna & Hak Akses (`users`)
create table if not exists public.users (
  id text primary key,
  uid text,
  auth_uid uuid references auth.users(id) on delete set null,
  email text not null,
  nama_lengkap text not null default '',
  profesi text not null default '',
  nama_sppg text not null default '',
  no_hp text not null default '',
  peran text not null default 'USER' check (peran in ('USER', 'ADMIN')),
  status_persetujuan text not null default 'aktif' check (status_persetujuan in ('aktif', 'menunggu', 'diblokir')),
  mulai_pada text not null default '',
  berakhir_pada text not null default '',
  approved_at text not null default '',
  revoked_all_at text not null default '',
  keterangan text not null default '',
  suspension_mode text not null default '',
  kuota_perangkat integer not null default 0,
  kontrol_akses text not null default 'standar',
  auth_provider text not null default 'google',
  email_verified boolean not null default true,
  verification_status text not null default '',
  registered_via_spreadsheet boolean not null default false,
  sumber text not null default 'Login Google',
  migrated_from_doc_id text not null default '',
  last_device jsonb,
  last_device_label text,
  last_device_id text,
  last_device_seen_at text,
  login_pertama timestamptz,
  login_terakhir timestamptz,
  login_count integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  extra jsonb not null default '{}'::jsonb
);

create index if not exists idx_users_email_lower on public.users (lower(email));
create index if not exists idx_users_auth_uid on public.users (auth_uid);
create index if not exists idx_users_status on public.users (status_persetujuan);
create index if not exists idx_users_updated_at on public.users (updated_at desc);

-- 3. Tabel Workspace & State Harian Per Pengguna (`user_states`)
create table if not exists public.user_states (
  user_id text not null,
  state_key text not null,
  data text not null check (octet_length(data) <= 950000),
  tx_id text,
  tx_revision bigint not null default 0,
  writer_id text,
  updated_at timestamptz not null default now(),
  primary key (user_id, state_key)
);

create index if not exists idx_user_states_user_updated on public.user_states (user_id, updated_at desc);

-- 4. Tabel Konfigurasi Global Aplikasi (`configs`)
-- Menyimpan: app_logo, admin_settings, user_sheet_sync
create table if not exists public.configs (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  data jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- 5. Tabel Pengaturan & Rujukan Global (`global_settings`)
-- Menyimpan: tkpi (Database TKPI 2020 global)
create table if not exists public.global_settings (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  data text,
  payload jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- 6. Tabel Pelacakan Perangkat Real-Time (`devices`)
create table if not exists public.devices (
  device_id text primary key check (device_id ~ '^[a-zA-Z0-9_-]{8,64}$'),
  device_type text not null check (device_type in ('Mobile', 'Tablet', 'Desktop / Laptop')),
  device_model text,
  os_name text not null,
  browser_name text not null,
  screen_resolution text,
  viewport_size text,
  language text,
  timezone text,
  ip_address text,
  user_agent text,
  session_state text not null check (session_state in ('guest', 'registering', 'active', 'demo')),
  user_uid text,
  user_email text,
  user_name text,
  nama_sppg text,
  peran text,
  status_persetujuan text,
  is_online boolean not null default true,
  first_seen_at text,
  last_seen_at text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_devices_user_uid on public.devices (user_uid);
create index if not exists idx_devices_user_email on public.devices (lower(user_email));
create index if not exists idx_devices_updated_at on public.devices (updated_at desc);

-- 7. Fungsi Pembantu Role & Keamanan (SECURITY DEFINER)
create or replace function public.auth_email_lower()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.is_main_admin_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.auth_email_lower() in (
      'syukriyusuf82@gmail.com',
      'sukriyusuf82@gmail.com',
      'syukriyusuf00@gmail.com'
    );
$$;

create or replace function public.is_active_admin_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_main_admin_user()
    or (
      auth.uid() is not null
      and exists (
        select 1
        from public.users u
        where (
          u.id = auth.uid()::text
          or u.auth_uid = auth.uid()
          or (public.auth_email_lower() <> '' and lower(u.email) = public.auth_email_lower())
        )
        and u.peran = 'ADMIN'
        and u.status_persetujuan = 'aktif'
        and u.approved_at >= '2026-11-24T11:38:00.000Z'
      )
    );
$$;

create or replace function public.is_user_blocked(target_uid text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    where (u.id = target_uid or u.auth_uid::text = target_uid)
      and u.status_persetujuan = 'diblokir'
  );
$$;

-- 8. Trigger Otomatis updated_at & Perlindungan Anti-Eskalasi Role pada public.users
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.guard_users_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  has_approved_admin_sibling boolean := false;
  has_active_sibling boolean := false;
  is_blocked_in_sibling boolean := false;
begin
  new.updated_at := now();
  new.email := lower(trim(coalesce(new.email, '')));

  -- Pastikan kolom extra tidak pernah menyimpan sandi teks polos
  if new.extra is not null and (new.extra ? 'sandi') then
    new.extra := new.extra - 'sandi';
  end if;

  -- Admin utama atau admin aktif bebas mengelola data
  if current_user in ('postgres', 'supabase_admin', 'service_role') or public.is_active_admin_user() then
    return new;
  end if;

  -- Pengguna biasa tidak boleh meningkatkan perannya menjadi ADMIN kecuali dimigrasi dari dokumen ACC Admin
  if new.peran = 'ADMIN' then
    select exists (
      select 1
      from public.users s
      where s.id ~ '^(email_acc|sheet_user|custom_user|device_user)_[a-zA-Z0-9_]+$'
        and lower(s.email) = new.email
        and s.peran = 'ADMIN'
        and s.status_persetujuan = 'aktif'
        and s.approved_at >= '2026-11-24T11:38:00.000Z'
    ) into has_approved_admin_sibling;

    if not has_approved_admin_sibling and (tg_op = 'INSERT' or old.peran <> 'ADMIN') then
      new.peran := 'USER';
    end if;
  end if;

  -- Pengguna yang sedang diblokir tidak bisa mengaktifkan kembali akunnya sendiri
  if tg_op = 'UPDATE' and old.status_persetujuan = 'diblokir' and new.status_persetujuan <> 'diblokir' then
    select exists (
      select 1
      from public.users s
      where s.id = ('email_acc_' || regexp_replace(new.email, '[^a-z0-9]', '_', 'g'))
        and s.status_persetujuan = 'aktif'
        and s.approved_at >= '2026-11-24T11:38:00.000Z'
    ) into has_active_sibling;

    if not has_active_sibling then
      new.status_persetujuan := 'diblokir';
    end if;
  end if;

  if tg_op = 'INSERT' then
    select exists (
      select 1
      from public.users s
      where lower(s.email) = new.email
        and s.status_persetujuan = 'diblokir'
    ) into is_blocked_in_sibling;
    if is_blocked_in_sibling then
      new.status_persetujuan := 'diblokir';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_users_guard on public.users;
create trigger trg_users_guard
before insert or update on public.users
for each row execute function public.guard_users_privilege_escalation();

drop trigger if exists trg_user_states_touch on public.user_states;
create trigger trg_user_states_touch
before insert or update on public.user_states
for each row execute function public.touch_updated_at();

drop trigger if exists trg_configs_touch on public.configs;
create trigger trg_configs_touch
before insert or update on public.configs
for each row execute function public.touch_updated_at();

drop trigger if exists trg_global_settings_touch on public.global_settings;
create trigger trg_global_settings_touch
before insert or update on public.global_settings
for each row execute function public.touch_updated_at();

drop trigger if exists trg_devices_touch on public.devices;
create trigger trg_devices_touch
before insert or update on public.devices
for each row execute function public.touch_updated_at();

-- 9. Row Level Security (RLS)
alter table public.users enable row level security;
alter table public.user_states enable row level security;
alter table public.configs enable row level security;
alter table public.global_settings enable row level security;
alter table public.devices enable row level security;

-- Kebijakan RLS: public.users
drop policy if exists "users_select_own_or_admin" on public.users;
create policy "users_select_own_or_admin"
on public.users
for select
to authenticated
using (
  public.is_active_admin_user()
  or id = auth.uid()::text
  or auth_uid = auth.uid()
  or (public.auth_email_lower() <> '' and lower(email) = public.auth_email_lower())
);

drop policy if exists "users_insert_own_or_admin" on public.users;
create policy "users_insert_own_or_admin"
on public.users
for insert
to authenticated
with check (
  public.is_active_admin_user()
  or (
    id = auth.uid()::text
    and public.auth_email_lower() <> ''
    and lower(email) = public.auth_email_lower()
  )
);

drop policy if exists "users_update_own_or_admin" on public.users;
create policy "users_update_own_or_admin"
on public.users
for update
to authenticated
using (
  public.is_active_admin_user()
  or (
    (id = auth.uid()::text or auth_uid = auth.uid())
    and public.auth_email_lower() <> ''
    and lower(email) = public.auth_email_lower()
  )
)
with check (
  public.is_active_admin_user()
  or (
    (id = auth.uid()::text or auth_uid = auth.uid())
    and public.auth_email_lower() <> ''
    and lower(email) = public.auth_email_lower()
  )
);

drop policy if exists "users_delete_admin_only" on public.users;
create policy "users_delete_admin_only"
on public.users
for delete
to authenticated
using (public.is_active_admin_user());

-- Kebijakan RLS: public.user_states
drop policy if exists "user_states_select_own_or_admin" on public.user_states;
create policy "user_states_select_own_or_admin"
on public.user_states
for select
to authenticated
using (
  user_id = auth.uid()::text
  or public.is_active_admin_user()
);

drop policy if exists "user_states_insert_own_or_admin" on public.user_states;
create policy "user_states_insert_own_or_admin"
on public.user_states
for insert
to authenticated
with check (
  (user_id = auth.uid()::text and not public.is_user_blocked(auth.uid()::text))
  or public.is_active_admin_user()
);

drop policy if exists "user_states_update_own_or_admin" on public.user_states;
create policy "user_states_update_own_or_admin"
on public.user_states
for update
to authenticated
using (
  (user_id = auth.uid()::text and not public.is_user_blocked(auth.uid()::text))
  or public.is_active_admin_user()
)
with check (
  (user_id = auth.uid()::text and not public.is_user_blocked(auth.uid()::text))
  or public.is_active_admin_user()
);

drop policy if exists "user_states_delete_own_or_admin" on public.user_states;
create policy "user_states_delete_own_or_admin"
on public.user_states
for delete
to authenticated
using (
  user_id = auth.uid()::text
  or public.is_active_admin_user()
);

-- Kebijakan RLS: public.configs
drop policy if exists "configs_select_logo_or_signed_in" on public.configs;
create policy "configs_select_logo_or_signed_in"
on public.configs
for select
to anon, authenticated
using (
  id = 'app_logo'
  or auth.uid() is not null
);

drop policy if exists "configs_write_admin_only" on public.configs;
create policy "configs_write_admin_only"
on public.configs
for all
to authenticated
using (public.is_active_admin_user())
with check (public.is_active_admin_user());

-- Kebijakan RLS: public.global_settings
drop policy if exists "global_settings_select_public" on public.global_settings;
create policy "global_settings_select_public"
on public.global_settings
for select
to anon, authenticated
using (true);

drop policy if exists "global_settings_write_admin_only" on public.global_settings;
create policy "global_settings_write_admin_only"
on public.global_settings
for all
to authenticated
using (public.is_active_admin_user())
with check (public.is_active_admin_user());

-- Kebijakan RLS: public.devices
drop policy if exists "devices_select_admin_only" on public.devices;
create policy "devices_select_admin_only"
on public.devices
for select
to authenticated
using (public.is_active_admin_user());

drop policy if exists "devices_insert_validated" on public.devices;
create policy "devices_insert_validated"
on public.devices
for insert
to anon, authenticated
with check (
  device_id ~ '^[a-zA-Z0-9_-]{8,64}$'
  and device_type in ('Mobile', 'Tablet', 'Desktop / Laptop')
  and session_state in ('guest', 'registering', 'active', 'demo')
);

drop policy if exists "devices_update_validated" on public.devices;
create policy "devices_update_validated"
on public.devices
for update
to anon, authenticated
using (device_id ~ '^[a-zA-Z0-9_-]{8,64}$')
with check (
  device_id ~ '^[a-zA-Z0-9_-]{8,64}$'
  and device_type in ('Mobile', 'Tablet', 'Desktop / Laptop')
  and session_state in ('guest', 'registering', 'active', 'demo')
);

drop policy if exists "devices_delete_admin_only" on public.devices;
create policy "devices_delete_admin_only"
on public.devices
for delete
to authenticated
using (public.is_active_admin_user());

-- 10. Atomic Workspace Transaction RPC (SECURITY INVOKER sehingga patuh RLS per pengguna)
create or replace function public.commit_workspace_transaction(
  p_user_id text,
  p_upserts jsonb default '[]'::jsonb,
  p_deletes text[] default array[]::text[]
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_item jsonb;
  v_key text;
  v_data text;
  v_tx_id text;
  v_writer_id text;
  v_server_rev bigint := 0;
  v_committed_count integer := 0;
  v_existing_meta text;
  v_meta_json jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_user_id is null or trim(p_user_id) = '' then
    raise exception 'Invalid p_user_id';
  end if;

  if p_user_id <> auth.uid()::text and not public.is_active_admin_user() then
    raise exception 'Permission denied for workspace %', p_user_id;
  end if;

  if public.is_user_blocked(p_user_id) and not public.is_active_admin_user() then
    raise exception 'Account is blocked';
  end if;

  select s.tx_revision, s.data
    into v_server_rev, v_existing_meta
  from public.user_states s
  where s.user_id = p_user_id
    and s.state_key = '__sync_meta';

  v_server_rev := coalesce(v_server_rev, 0);
  if v_existing_meta is not null then
    begin
      v_meta_json := v_existing_meta::jsonb;
      if v_meta_json ? 'txRevision' then
        v_server_rev := greatest(v_server_rev, coalesce((v_meta_json ->> 'txRevision')::bigint, 0));
      end if;
    exception when others then
      null;
    end;
  end if;

  v_server_rev := v_server_rev + 1;

  if p_deletes is not null and array_length(p_deletes, 1) > 0 then
    delete from public.user_states
    where user_id = p_user_id
      and state_key = any(p_deletes);
  end if;

  if p_upserts is not null and jsonb_typeof(p_upserts) = 'array' then
    for v_item in select jsonb_array_elements(p_upserts)
    loop
      v_key := trim(coalesce(v_item ->> 'state_key', ''));
      v_data := coalesce(v_item ->> 'data', '');
      v_tx_id := nullif(trim(coalesce(v_item ->> 'tx_id', '')), '');
      v_writer_id := nullif(trim(coalesce(v_item ->> 'writer_id', '')), '');

      if v_key = '' then
        continue;
      end if;
      if octet_length(v_data) > 950000 then
        raise exception 'Payload size for state_key % exceeds 950KB limit', v_key;
      end if;

      insert into public.user_states (user_id, state_key, data, tx_id, tx_revision, writer_id, updated_at)
      values (p_user_id, v_key, v_data, v_tx_id, v_server_rev, v_writer_id, now())
      on conflict (user_id, state_key) do update
      set data = excluded.data,
          tx_id = excluded.tx_id,
          tx_revision = v_server_rev,
          writer_id = excluded.writer_id,
          updated_at = now();

      v_committed_count := v_committed_count + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'committed_count', v_committed_count,
    'tx_revision', v_server_rev
  );
end;
$$;

grant execute on function public.commit_workspace_transaction(text, jsonb, text[]) to authenticated;

-- 11. Publikasi Realtime untuk Sinkronisasi Lintas Perangkat
do $$
begin
  alter publication supabase_realtime add table public.users;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.user_states;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.configs;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.global_settings;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.devices;
exception when duplicate_object then null;
end $$;
