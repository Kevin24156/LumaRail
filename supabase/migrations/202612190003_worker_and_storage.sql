begin;

-- Only the service role can read these new columns. Store authenticated API
-- endpoints from OpenRouter, never signed storage URLs or API keys.
alter table public.generations
  add column provider_poll_url text check (char_length(provider_poll_url) <= 2048),
  add column provider_content_url text check (char_length(provider_content_url) <= 2048);

create or replace function public.lumarail_worker_step(p_job_id uuid, p_token uuid, p_action text, p_value jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.generations%rowtype; v_output text; v_provider_id text; v_progress integer;
begin
  select * into g from public.generations where id = p_job_id for update;
  if not found or p_token is null or g.lease_token is distinct from p_token or g.lease_until is null or g.lease_until <= clock_timestamp() or g.status not in ('queued','processing') then return false; end if;

  if p_action = 'begin' then
    if not g.input_ready or g.submit_started_at is not null or g.provider_job_id is not null or g.deadline_at <= clock_timestamp() then return false; end if;
    update public.generations set submit_started_at = now() where id = g.id;
    return true; -- retain lease until the provider ID is stored or failure settled
  elsif p_action = 'accepted' then
    if g.submit_started_at is null or g.provider_job_id is not null then return false; end if;
    v_provider_id := p_value->>'providerJobId';
    if v_provider_id is null or char_length(v_provider_id) not between 1 and 512 then raise exception 'INVALID_PROVIDER_ID'; end if;
    if g.provider = 'openrouter' and (p_value->>'pollUrl') is distinct from
        ('https://openrouter.ai/api/v1/videos/' || v_provider_id) then raise exception 'INVALID_POLL_URL'; end if;
    update public.generations set provider_job_id = v_provider_id, provider_poll_url = p_value->>'pollUrl', submitted_at = now(), retry_count = 0,
      next_attempt_at = now() + interval '30 seconds', lease_token = null, lease_until = null where id = g.id;
  elsif p_action in ('pending','processing','provider_completed') then
    if g.provider_job_id is null or g.provider_completed_at is not null then return false; end if;
    if g.provider = 'openrouter' and p_action = 'provider_completed' and (p_value->>'contentUrl') is distinct from
        (g.provider_poll_url || '/content?index=0') then raise exception 'INVALID_CONTENT_URL'; end if;
    v_progress := case when g.provider = 'mock' then (p_value->>'progress')::integer else null end;
    update public.generations set status = case when p_action = 'pending' and g.status = 'queued' then 'queued' else 'processing' end,
      progress = v_progress, retry_count = 0,
      provider_content_url = case when p_action = 'provider_completed' then p_value->>'contentUrl' end,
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

revoke all on function public.lumarail_worker_step(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.lumarail_worker_step(uuid,uuid,text,jsonb) to service_role;

-- A permissive policy elsewhere in a shared storage schema must not grant
-- access to these buckets. Other buckets retain their existing policies.
create policy lumarail_block_anon on storage.objects as restrictive for all to anon
  using (bucket_id not in ('generation-inputs','generation-outputs'))
  with check (bucket_id not in ('generation-inputs','generation-outputs'));
create policy lumarail_guard_reads on storage.objects as restrictive for select to authenticated using (
  bucket_id not in ('generation-inputs','generation-outputs') or exists (
    select 1 from public.generations g where g.user_id = (select auth.uid()) and g.deleted_at is null and (
      (bucket_id='generation-inputs' and g.source_image_path = storage.objects.name)
      or (bucket_id='generation-outputs' and g.status='completed' and g.output_video_path = storage.objects.name)
    )
  )
);
create policy lumarail_guard_inserts on storage.objects as restrictive for insert to authenticated
  with check (bucket_id not in ('generation-inputs','generation-outputs'));
create policy lumarail_guard_updates on storage.objects as restrictive for update to authenticated
  using (bucket_id not in ('generation-inputs','generation-outputs'))
  with check (bucket_id not in ('generation-inputs','generation-outputs'));
create policy lumarail_guard_deletes on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('generation-inputs','generation-outputs'));

commit;
