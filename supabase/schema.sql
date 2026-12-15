-- CLP Sales App: database schema for Supabase (Postgres 15+).
-- Run this whole file once in Supabase > SQL Editor.
-- Access rule: every row of customer data is filtered on the server (row level security)
-- by the logged-in person's role and scope. Nobody can read other areas' data, even by
-- calling the API directly.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- People who can log in. Login is phone number + PIN.
-- role:   ADMIN (sees all), ZONE (sees its zone), ZSM (region), FM (district), SDO (sales group)
-- scopes: the zone / region / district / group names the person covers (usually one).
create table if not exists public.app_users (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  phone           text not null unique,
  name            text not null,
  role            text not null check (role in ('ADMIN','ZONE','ZSM','FM','SDO')),
  designation     text,             -- as in the staff list, e.g. FM, SSDO In Charge, SSDO, SDO
  scopes          text[] not null default '{}',
  active          boolean not null default true,
  must_change_pin boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- One row per customer: year-to-date net sales by category, placed under the
-- customer's latest sales group.
create table if not exists public.customers (
  customer_id   text primary key,
  customer_name text,
  zone          text,
  region        text not null,
  district      text not null,
  sales_group   text not null,
  cat_a         numeric(16,2) not null default 0,   -- Basket 1
  cat_b         numeric(16,2) not null default 0,   -- Basket 2
  cat_c         numeric(16,2) not null default 0,   -- Other Than Basket
  moved_from    text,                               -- earlier groups, if the customer moved
  latest_month  text                                -- month the latest group was taken from
);
create index if not exists customers_zone_idx     on public.customers(zone);
create index if not exists customers_region_idx   on public.customers(region);
create index if not exists customers_district_idx on public.customers(district);
create index if not exists customers_group_idx    on public.customers(sales_group);

-- Incentive slabs (yearly, on net value sale). Higher slab rate applies to the whole amount.
create table if not exists public.incentive_rules (
  category   text primary key check (category in ('A','B','C')),
  label      text not null,
  slab1_from numeric not null,
  slab1_rate numeric not null,
  slab2_from numeric not null,
  slab2_rate numeric not null
);
insert into public.incentive_rules values
  ('A','Basket 1',          25000, 0.030, 40000, 0.035),
  ('B','Basket 2',          40000, 0.025, 60000, 0.030),
  ('C','Other Than Basket', 60000, 0.020, 80000, 0.025)
on conflict (category) do nothing;

create table if not exists public.settings (
  id             int primary key default 1 check (id = 1),
  gift_threshold numeric not null default 800000,
  gift_cap       numeric not null default 12000,
  period_label   text,
  data_updated_at timestamptz
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Bangladesh numbers: 01XXXXXXXXX, +8801XXXXXXXXX, 8801XXXXXXXXX all become 8801XXXXXXXXX
create or replace function public.normalize_phone(p text) returns text
language sql immutable as $$
  select case
    when d ~ '^01[0-9]{9}$'   then '88' || d
    when d ~ '^1[0-9]{9}$'    then '880' || d
    else d end
  from (select regexp_replace(coalesce(p,''), '[^0-9]', '', 'g') as d) x
$$;

create or replace function public.phone_email(p text) returns text
language sql immutable as $$ select public.normalize_phone(p) || '@phone.clp-app.local' $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_users where user_id = auth.uid() and active and role = 'ADMIN')
$$;

-- Can the current person see a row with this zone/region/district/group?
create or replace function public.can_see(p_zone text, p_region text, p_district text, p_group text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from app_users u
    where u.user_id = auth.uid() and u.active and (
         u.role = 'ADMIN'
      or (u.role = 'ZONE' and p_zone     = any(u.scopes))
      or (u.role = 'ZSM'  and p_region   = any(u.scopes))
      or (u.role = 'FM'   and p_district = any(u.scopes))
      or (u.role = 'SDO'  and p_group    = any(u.scopes))
    )
  )
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.app_users       enable row level security;
alter table public.customers       enable row level security;
alter table public.incentive_rules enable row level security;
alter table public.settings        enable row level security;

drop policy if exists app_users_read on public.app_users;
create policy app_users_read on public.app_users for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated
  using (public.can_see(zone, region, district, sales_group));

drop policy if exists rules_read on public.incentive_rules;
create policy rules_read on public.incentive_rules for select to authenticated using (true);
drop policy if exists rules_write on public.incentive_rules;
create policy rules_write on public.incentive_rules for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (true);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- No insert/update/delete policies on app_users or customers: changes go only through
-- the admin functions below.
revoke all on public.app_users, public.customers from anon;
revoke all on public.incentive_rules, public.settings from anon;

-- ---------------------------------------------------------------------------
-- Customer view with incentive (respects the row level security above)
-- ---------------------------------------------------------------------------
create or replace view public.customer_incentive with (security_invoker = true) as
select c.*,
  t.total_sales,
  t.inc_a, t.inc_b, t.inc_c,
  t.inc_a + t.inc_b + t.inc_c as total_incentive,
  t.total_sales >= s.gift_threshold as gift_eligible
from public.customers c
cross join public.settings s
cross join lateral (
  select
    c.cat_a + c.cat_b + c.cat_c as total_sales,
    round(case when c.cat_a >= ra.slab2_from then c.cat_a * ra.slab2_rate
               when c.cat_a >= ra.slab1_from then c.cat_a * ra.slab1_rate else 0 end, 2) as inc_a,
    round(case when c.cat_b >= rb.slab2_from then c.cat_b * rb.slab2_rate
               when c.cat_b >= rb.slab1_from then c.cat_b * rb.slab1_rate else 0 end, 2) as inc_b,
    round(case when c.cat_c >= rc.slab2_from then c.cat_c * rc.slab2_rate
               when c.cat_c >= rc.slab1_from then c.cat_c * rc.slab1_rate else 0 end, 2) as inc_c
  from public.incentive_rules ra, public.incentive_rules rb, public.incentive_rules rc
  where ra.category = 'A' and rb.category = 'B' and rc.category = 'C'
) t
where s.id = 1;
revoke all on public.customer_incentive from anon;
grant select on public.customer_incentive to authenticated;

-- ---------------------------------------------------------------------------
-- Admin functions
-- ---------------------------------------------------------------------------

-- Replace all customer data with a new upload (one call, all or nothing).
create or replace function public.admin_replace_customers(p_rows jsonb, p_period text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_count int; v_total numeric;
begin
  if not public.is_admin() then raise exception 'Only an admin can upload data'; end if;
  delete from customers where true;
  insert into customers (customer_id, customer_name, zone, region, district, sales_group,
                         cat_a, cat_b, cat_c, moved_from, latest_month)
  select customer_id, customer_name, zone, region, district, sales_group,
         coalesce(cat_a,0), coalesce(cat_b,0), coalesce(cat_c,0), moved_from, latest_month
  from jsonb_to_recordset(p_rows) as r(customer_id text, customer_name text, zone text, region text,
       district text, sales_group text, cat_a numeric, cat_b numeric, cat_c numeric,
       moved_from text, latest_month text);
  select count(*), coalesce(sum(cat_a+cat_b+cat_c),0) into v_count, v_total from customers;
  update settings set period_label = p_period, data_updated_at = now() where id = 1;
  return jsonb_build_object('customers', v_count, 'total_sales', v_total);
end $$;

-- Internal: create or update a login. Not callable by app users directly.
create or replace function public._upsert_login(p_phone text, p_name text, p_role text,
  p_scopes text[], p_pin text, p_designation text default null)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_phone text := public.normalize_phone(p_phone);
        v_email text := public.phone_email(p_phone);
        v_id uuid;
begin
  if v_phone !~ '^8801[0-9]{9}$' then raise exception 'Invalid phone number: %', p_phone; end if;
  if p_role not in ('ADMIN','ZONE','ZSM','FM','SDO') then raise exception 'Invalid role: %', p_role; end if;
  if p_pin is not null and p_pin !~ '^[0-9]{6}$' then raise exception 'PIN must be 6 digits'; end if;

  select id into v_id from auth.users where email = v_email;
  if v_id is null then
    if p_pin is null then raise exception 'A new user needs a PIN'; end if;
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
      v_email, crypt(p_pin, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('name', p_name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider,
      last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
      jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
      'email', now(), now(), now());
  elsif p_pin is not null then
    update auth.users set encrypted_password = crypt(p_pin, gen_salt('bf')), updated_at = now()
    where id = v_id;
  end if;

  insert into app_users (user_id, phone, name, role, designation, scopes, active, must_change_pin)
  values (v_id, v_phone, p_name, p_role, nullif(trim(p_designation), ''), coalesce(p_scopes,'{}'), true, true)
  on conflict (user_id) do update
    set name = excluded.name, role = excluded.role, scopes = excluded.scopes, active = true,
        designation = coalesce(excluded.designation, app_users.designation),
        must_change_pin = case when p_pin is not null then true else app_users.must_change_pin end,
        updated_at = now();
  return v_id;
end $$;
revoke all on function public._upsert_login(text,text,text,text[],text,text) from public, anon, authenticated;

-- Admin: add or update a person. Pass p_pin = null to keep an existing PIN.
create or replace function public.admin_upsert_user(p_phone text, p_name text, p_role text,
  p_scopes text[], p_pin text, p_designation text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can manage users'; end if;
  return public._upsert_login(p_phone, p_name, p_role, p_scopes, p_pin, p_designation);
end $$;

create or replace function public.admin_reset_pin(p_user uuid, p_pin text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can reset PINs'; end if;
  if p_pin !~ '^[0-9]{6}$' then raise exception 'PIN must be 6 digits'; end if;
  update auth.users set encrypted_password = crypt(p_pin, gen_salt('bf')), updated_at = now()
  where id = p_user;
  update app_users set must_change_pin = true, updated_at = now() where user_id = p_user;
end $$;

create or replace function public.admin_set_active(p_user uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can do this'; end if;
  if p_user = auth.uid() and not p_active then raise exception 'You cannot deactivate yourself'; end if;
  update app_users set active = p_active, updated_at = now() where user_id = p_user;
end $$;

-- The person changed their own PIN (through Supabase Auth); clear the flag.
create or replace function public.mark_pin_changed()
returns void
language sql security definer set search_path = public as $$
  update app_users set must_change_pin = false, updated_at = now() where user_id = auth.uid()
$$;

-- One-time setup: create the first admin. Works only while there is no admin yet.
-- Run in the SQL Editor:  select public.bootstrap_admin('01XXXXXXXXX', 'Your Name', '123456');
create or replace function public.bootstrap_admin(p_phone text, p_name text, p_pin text)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from app_users where role = 'ADMIN') then
    raise exception 'An admin already exists';
  end if;
  return public._upsert_login(p_phone, p_name, 'ADMIN', '{}', p_pin);
end $$;
revoke all on function public.bootstrap_admin(text,text,text) from public, anon, authenticated;

revoke all on function public.admin_replace_customers(jsonb,text) from public, anon;
revoke all on function public.admin_upsert_user(text,text,text,text[],text,text) from public, anon;
revoke all on function public.admin_reset_pin(uuid,text) from public, anon;
revoke all on function public.admin_set_active(uuid,boolean) from public, anon;
revoke all on function public.mark_pin_changed() from public, anon;
grant execute on function public.admin_replace_customers(jsonb,text) to authenticated;
grant execute on function public.admin_upsert_user(text,text,text,text[],text,text) to authenticated;
grant execute on function public.admin_reset_pin(uuid,text) to authenticated;
grant execute on function public.admin_set_active(uuid,boolean) to authenticated;
grant execute on function public.mark_pin_changed() to authenticated;
