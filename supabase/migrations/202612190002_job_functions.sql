begin;

-- The profile lock serializes reservation/replay for a user; cost comes from duration,
-- never from the caller. The settings lock serializes the shared live cap.
create function public.lumarail_reserve(
  p_user_id uuid, p_request_id uuid, p_fingerprint text, p_provider text,
  p_prompt text, p_negative_prompt text, p_camera text, p_intensity integer,
  p_effect text, p_ratio text, p_duration integer, p_image_ext text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_balance integer; v_job public.generations%rowtype; v_id uuid := gen_random_uuid();
        v_settings public.lumarail_settings%rowtype; v_used bigint;
begin
  select credit_balance into v_balance from public.profiles where user_id = p_user_id for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  select * into v_job from public.generations where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_job.request_fingerprint is distinct from p_fingerprint then raise exception 'REQUEST_CONFLICT'; end if;
    return to_jsonb(v_job);
  end if;
  if p_duration not in (5,10) or p_duration is null or p_provider not in ('openrouter','mock') or p_provider is null or
     (p_image_ext is not null and p_image_ext not in ('jpg','png','webp')) then raise exception 'INVALID_SETTINGS'; end if;
  if v_balance < p_duration then raise exception 'INSUFFICIENT_CREDITS'; end if;
  select * into strict v_settings from public.lumarail_settings where singleton for update;
  if v_settings.worker_heartbeat_at is null or v_settings.worker_heartbeat_at < now() - interval '5 minutes' then raise exception 'WORKER_NOT_READY'; end if;
  if (select count(*) from public.generations where user_id = p_user_id and status in ('queued','processing')) >= v_settings.max_active_jobs then
    raise exception 'TOO_MANY_JOBS';
  end if;
  if p_provider = 'openrouter' then
    select coalesce(sum(credit_cost),0) into v_used from public.generations
      where provider = 'openrouter' and created_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
    if v_used + p_duration > v_settings.daily_live_credit_limit then raise exception 'LIVE_CAP_REACHED'; end if;
  end if;
  insert into public.generations(id, user_id, request_id, request_fingerprint, prompt, negative_prompt, source_image_path, provider, model,
    camera_preset, motion_intensity, effect, aspect_ratio, duration, input_ready)
  values (v_id,p_user_id,p_request_id,p_fingerprint,p_prompt,p_negative_prompt,
    case when p_image_ext is not null then p_user_id::text || '/' || v_id::text || '/source.' || p_image_ext end,
    p_provider,case when p_provider = 'openrouter' then 'alibaba/happywan' else 'mock/lumarail-sample' end,
    p_camera,p_intensity,p_effect,p_ratio,p_duration,p_image_ext is null) returning * into v_job;
  update public.profiles set credit_balance = credit_balance - v_job.credit_cost where user_id = p_user_id;
  insert into public.credit_transactions(user_id,generation_id,transaction_type,amount,idempotency_key)
    values (p_user_id,v_id,'charge',-v_job.credit_cost,'charge:' || v_id::text);
  return to_jsonb(v_job);
end;
$$;

-- Make a staged image job eligible only after the expected object exists.
create function public.lumarail_attach_input(p_user_id uuid, p_job_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_job public.generations%rowtype;
begin
  select * into v_job from public.generations where id = p_job_id and user_id = p_user_id for update;
  if not found or v_job.deleted_at is not null then return false; end if;
  if v_job.input_ready then return true; end if;
  if v_job.status <> 'queued' or v_job.submit_started_at is not null or v_job.created_at < now() - interval '10 minutes' then return false; end if;
  if not exists(select 1 from storage.objects where bucket_id = 'generation-inputs' and name = v_job.source_image_path) then return false; end if;
  update public.generations set input_ready = true, next_attempt_at = now() where id = p_job_id;
  return true;
end;
$$;

-- Claim bounded due work. Expired leases are recoverable; only a current token
-- can change lifecycle state. An unfinished image reservation expires in 10m.
create function public.lumarail_claim(p_limit integer default 3) returns setof public.generations language sql security definer set search_path = '' as $$
  with heartbeat as (
    update public.lumarail_settings set worker_heartbeat_at = now() where singleton returning singleton
  ), due as (
    select id from public.generations
    where status in ('queued','processing') and deleted_at is null
      and (lease_until is null or lease_until <= now())
      and (next_attempt_at <= now() or deadline_at <= now())
      and (input_ready or created_at <= now() - interval '10 minutes')
    order by next_attempt_at, created_at
    limit greatest(1, least(coalesce(p_limit,3),3)) for update skip locked
  )
  update public.generations g set lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  from due where g.id = due.id returning g.*;
$$;

-- Settlement and all worker transitions execute under one row lock and fence.
-- A non-current/expired token, or a terminal job, cannot mutate anything.
create function public.lumarail_worker_step(p_job_id uuid, p_token uuid, p_action text, p_value jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.generations%rowtype; v_output text; v_provider_id text; v_progress integer;
begin
  select * into g from public.generations where id = p_job_id for update;
  if not found or p_token is null or g.lease_token is distinct from p_token or g.lease_until is null or g.lease_until <= now() or g.status not in ('queued','processing') then return false; end if;

  if p_action = 'begin' then
    if not g.input_ready or g.submit_started_at is not null or g.provider_job_id is not null or g.deadline_at <= now() then return false; end if;
    update public.generations set submit_started_at = now() where id = g.id;
    return true; -- retain lease until the provider ID is stored or failure settled
  elsif p_action = 'accepted' then
    if g.submit_started_at is null or g.provider_job_id is not null then return false; end if;
    v_provider_id := p_value->>'providerJobId';
    if v_provider_id is null or char_length(v_provider_id) not between 1 and 512 then raise exception 'INVALID_PROVIDER_ID'; end if;
    update public.generations set provider_job_id = v_provider_id, submitted_at = now(), retry_count = 0,
      next_attempt_at = now() + interval '30 seconds', lease_token = null, lease_until = null where id = g.id;
  elsif p_action in ('pending','processing','provider_completed') then
    if g.provider_job_id is null or g.provider_completed_at is not null then return false; end if;
    v_progress := case when g.provider = 'mock' then (p_value->>'progress')::integer else null end;
    update public.generations set status = case when p_action = 'pending' and g.status = 'queued' then 'queued' else 'processing' end,
      progress = v_progress, retry_count = 0,
      provider_completed_at = case when p_action = 'provider_completed' then now() else null end,
      provider_cost_usd = case when p_action = 'provider_completed' then (p_value->>'cost')::numeric else provider_cost_usd end,
      next_attempt_at = case when p_action = 'provider_completed' then now() else now() + interval '30 seconds' end,
      lease_token = null, lease_until = null where id = g.id;
  elsif p_action = 'retry' then
    -- Never retry an external submission once the send marker is set without an ID.
    if g.submit_started_at is not null and g.provider_job_id is null then return false; end if;
    update public.generations set retry_count = retry_count + 1,
      next_attempt_at = now() + make_interval(secs => least(300, 15 * (2 ^ least(g.retry_count,4))::integer)),
      lease_token = null, lease_until = null where id = g.id;
  elsif p_action = 'complete' then
    if g.provider_completed_at is null then return false; end if;
    v_output := g.user_id::text || '/' || g.id::text || '/video.mp4';
    if not exists(select 1 from storage.objects where bucket_id = 'generation-outputs' and name = v_output) then return false; end if;
    update public.generations set status = 'completed', progress = 100, output_video_path = v_output, completed_at = now(),
      lease_token = null, lease_until = null where id = g.id;
  elsif p_action = 'fail' then
    -- The row lock and unique ledger constraint make this exactly once. Any exception rolls back all three writes.
    insert into public.credit_transactions(user_id,generation_id,transaction_type,amount,idempotency_key)
      values(g.user_id,g.id,'refund',g.credit_cost,'refund:' || g.id::text);
    update public.profiles set credit_balance = credit_balance + g.credit_cost where user_id = g.user_id;
    update public.generations set status = 'failed', progress = null, completed_at = now(), refunded_at = now(), refunded_credits = g.credit_cost,
      safe_error = left(coalesce(p_value->>'message','Generation failed.'),400),
      provider_outcome_uncertain = coalesce((p_value->>'uncertain')::boolean,false), lease_token = null, lease_until = null where id = g.id;
  else raise exception 'INVALID_ACTION';
  end if;
  return true;
end;
$$;

-- Delete only terminal jobs; keep accounting and request idempotency permanently.
create function public.lumarail_soft_delete(p_user_id uuid, p_job_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.generations%rowtype;
begin
  select * into g from public.generations where id = p_job_id and user_id = p_user_id for update;
  if not found then return false; end if;
  if g.deleted_at is not null then return true; end if;
  if g.status not in ('completed','failed') then return false; end if;
  update public.generations set deleted_at = now(), media_cleaned_at = null where id = g.id;
  return true;
end;
$$;

-- Storage API removes files; only then can the worker mark cleanup finished.
create function public.lumarail_mark_cleaned(p_job_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.generations%rowtype; v_path text;
begin
  select * into g from public.generations where id = p_job_id for update;
  if not found or (g.status <> 'failed' and g.deleted_at is null) then return false; end if;
  v_path := g.user_id::text || '/' || g.id::text || '/video.mp4';
  if exists(select 1 from storage.objects where (bucket_id='generation-inputs' and name=g.source_image_path) or (bucket_id='generation-outputs' and name=v_path)) then return false; end if;
  update public.generations set media_cleaned_at = now() where id = p_job_id;
  return true;
end;
$$;

revoke all on function public.lumarail_reserve(uuid,uuid,text,text,text,text,text,integer,text,text,integer,text), public.lumarail_attach_input(uuid,uuid), public.lumarail_claim(integer), public.lumarail_worker_step(uuid,uuid,text,jsonb), public.lumarail_soft_delete(uuid,uuid), public.lumarail_mark_cleaned(uuid) from public, anon, authenticated, service_role;
grant execute on function public.lumarail_reserve(uuid,uuid,text,text,text,text,text,integer,text,text,integer,text), public.lumarail_attach_input(uuid,uuid), public.lumarail_claim(integer), public.lumarail_worker_step(uuid,uuid,text,jsonb), public.lumarail_soft_delete(uuid,uuid), public.lumarail_mark_cleaned(uuid) to service_role;
commit;
