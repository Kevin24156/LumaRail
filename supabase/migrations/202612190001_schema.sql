begin;

create table public.lumarail_settings (
  singleton boolean primary key default true check (singleton),
  starting_credits integer not null default 20 check (starting_credits between 0 and 100000),
  -- Sum of all live jobs reserved per UTC day, including failed/refunded attempts.
  -- Zero disables new live jobs until the operator explicitly chooses a cap.
  daily_live_credit_limit integer not null default 0 check (daily_live_credit_limit >= 0),
  max_active_jobs integer not null default 3 check (max_active_jobs between 1 and 20),
  worker_heartbeat_at timestamptz
);
insert into public.lumarail_settings(singleton) values (true);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  credit_balance integer not null check (credit_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  request_id uuid not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[a-f0-9]{64}$'),
  prompt text not null check (char_length(prompt) <= 2000),
  negative_prompt text not null default '' check (char_length(negative_prompt) <= 500),
  source_image_path text,
  output_video_path text,
  provider text not null check (provider in ('openrouter','mock')),
  model text not null,
  provider_job_id text check (provider_job_id is null or char_length(provider_job_id) between 1 and 512),
  provider_cost_usd numeric check (provider_cost_usd is null or provider_cost_usd >= 0),
  camera_preset text not null check (camera_preset in ('zoom-in','zoom-out','pan-left','pan-right','orbit','dolly','crane-up','handheld','static')),
  motion_intensity integer not null check (motion_intensity between 0 and 100),
  effect text not null check (effect in ('none','film','haze','slow-motion')),
  aspect_ratio text not null check (aspect_ratio in ('16:9','9:16','1:1')),
  duration integer not null check (duration in (5,10)),
  credit_cost integer generated always as (duration) stored,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  progress integer check (progress between 0 and 100),
  safe_error text check (safe_error is null or char_length(safe_error) <= 400),
  provider_outcome_uncertain boolean not null default false,
  input_ready boolean not null default false,
  submit_started_at timestamptz,
  submitted_at timestamptz,
  provider_completed_at timestamptz,
  completed_at timestamptz,
  refunded_at timestamptz,
  refunded_credits integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  retry_count integer not null default 0 check (retry_count >= 0),
  lease_token uuid,
  lease_until timestamptz,
  deadline_at timestamptz not null default (now() + interval '60 minutes'),
  deleted_at timestamptz,
  media_cleaned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, request_id),
  unique(id, user_id),
  check ((provider = 'openrouter' and model = 'alibaba/happywan') or (provider = 'mock' and model = 'mock/lumarail-sample')),
  check (length(trim(prompt)) > 0 or source_image_path is not null),
  check (source_image_path is null or source_image_path in (user_id::text || '/' || id::text || '/source.jpg', user_id::text || '/' || id::text || '/source.png', user_id::text || '/' || id::text || '/source.webp')),
  check (output_video_path is null or output_video_path = user_id::text || '/' || id::text || '/video.mp4'),
  check ((lease_token is null) = (lease_until is null)),
  check ((provider_job_id is null) = (submitted_at is null)),
  check (provider_completed_at is null or provider_job_id is not null),
  check ((status in ('completed','failed')) = (completed_at is not null)),
  check ((status = 'completed') = (output_video_path is not null)),
  check (status <> 'completed' or (provider_completed_at is not null and progress = 100)),
  check ((status = 'failed') = (refunded_at is not null)),
  check (refunded_credits = case when status = 'failed' then duration else 0 end),
  check (deleted_at is null or status in ('completed','failed'))
);
create unique index lumarail_provider_job_unique on public.generations(provider, provider_job_id) where provider_job_id is not null;
create index lumarail_generation_gallery on public.generations(user_id, created_at desc) where deleted_at is null;
create index lumarail_generation_due on public.generations(next_attempt_at, lease_until) where status in ('queued','processing');
create index lumarail_generation_live_day on public.generations(created_at) where provider = 'openrouter';
create index lumarail_generation_cleanup on public.generations(updated_at) where media_cleaned_at is null and (status = 'failed' or deleted_at is not null);

create table public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  generation_id uuid,
  transaction_type text not null check (transaction_type in ('initial','charge','refund')),
  amount integer not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  foreign key (generation_id, user_id) references public.generations(id, user_id) on delete restrict,
  check ((transaction_type = 'initial' and generation_id is null and amount >= 0) or
         (transaction_type = 'charge' and generation_id is not null and amount < 0) or
         (transaction_type = 'refund' and generation_id is not null and amount > 0))
);
create unique index lumarail_one_initial on public.credit_transactions(user_id) where transaction_type = 'initial';
create unique index lumarail_one_job_transaction on public.credit_transactions(generation_id, transaction_type) where generation_id is not null;
create index lumarail_ledger_user on public.credit_transactions(user_id, created_at desc);

create function public.lumarail_touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
create trigger lumarail_profile_updated before update on public.profiles for each row execute function public.lumarail_touch_updated_at();
create trigger lumarail_generation_updated before update on public.generations for each row execute function public.lumarail_touch_updated_at();

create function public.lumarail_immutable_ledger() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Credit transaction history is immutable'; end;
$$;
create trigger lumarail_no_ledger_changes before update or delete on public.credit_transactions for each row execute function public.lumarail_immutable_ledger();
create trigger lumarail_no_ledger_truncate before truncate on public.credit_transactions for each statement execute function public.lumarail_immutable_ledger();

create function public.lumarail_new_profile() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_start integer;
begin
  select starting_credits into strict v_start from public.lumarail_settings where singleton;
  insert into public.profiles(user_id, credit_balance) values (new.id, v_start);
  insert into public.credit_transactions(user_id, transaction_type, amount, idempotency_key)
    values (new.id, 'initial', v_start, 'initial:' || new.id::text);
  return new;
end;
$$;
create trigger lumarail_auth_profile after insert on auth.users for each row execute function public.lumarail_new_profile();

-- Backfill accounts created before installation, without overwriting balances.
with inserted as (
  insert into public.profiles(user_id, credit_balance)
  select u.id, s.starting_credits from auth.users u cross join public.lumarail_settings s
  on conflict (user_id) do nothing returning user_id, credit_balance
)
insert into public.credit_transactions(user_id, transaction_type, amount, idempotency_key)
select user_id, 'initial', credit_balance, 'initial:' || user_id::text from inserted;

alter table public.lumarail_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.generations enable row level security;
alter table public.credit_transactions enable row level security;

-- Remove Supabase default grants; the browser may read its own rows only.
revoke all on public.lumarail_settings, public.profiles, public.generations, public.credit_transactions from public, anon, authenticated, service_role;
grant select on public.profiles, public.credit_transactions to authenticated;
grant select (id, user_id, prompt, negative_prompt, source_image_path, output_video_path, provider, model, camera_preset, motion_intensity, effect, aspect_ratio, duration, credit_cost, status, progress, safe_error, submitted_at, completed_at, refunded_at, refunded_credits, created_at, updated_at, deleted_at) on public.generations to authenticated;
grant select on public.lumarail_settings, public.profiles, public.generations, public.credit_transactions to service_role;
create policy lumarail_read_own_profile on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy lumarail_read_own_generations on public.generations for select to authenticated using (user_id = (select auth.uid()) and deleted_at is null);
create policy lumarail_read_own_ledger on public.credit_transactions for select to authenticated using (user_id = (select auth.uid()));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
 ('generation-inputs','generation-inputs',false,3145728,array['image/jpeg','image/png','image/webp']),
 ('generation-outputs','generation-outputs',false,47185920,array['video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- No browser upload/update/delete policy: all writes use an authorized server path.
create policy lumarail_read_own_input on storage.objects for select to authenticated using (
  bucket_id = 'generation-inputs' and exists (
    select 1 from public.generations g where g.user_id = (select auth.uid()) and g.deleted_at is null and g.source_image_path = name
  )
);
create policy lumarail_read_own_output on storage.objects for select to authenticated using (
  bucket_id = 'generation-outputs' and exists (
    select 1 from public.generations g where g.user_id = (select auth.uid()) and g.deleted_at is null and g.status = 'completed' and g.output_video_path = name
  )
);

revoke all on function public.lumarail_touch_updated_at(), public.lumarail_immutable_ledger(), public.lumarail_new_profile() from public, anon, authenticated, service_role;
commit;
