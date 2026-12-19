-- Run after migrations against a disposable/local Supabase DB as postgres.
-- Everything, including the test users, is rolled back. No provider calls.
begin;
update public.lumarail_settings set starting_credits=20, daily_live_credit_limit=0, max_active_jobs=3, worker_heartbeat_at=now() where singleton;
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000101','lumarail-test-a@example.invalid'),
 ('00000000-0000-4000-8000-000000000102','lumarail-test-b@example.invalid');

do $$
declare a uuid := '00000000-0000-4000-8000-000000000101'; b uuid := '00000000-0000-4000-8000-000000000102';
  req uuid := '00000000-0000-4000-8000-000000000201'; job uuid; token uuid; r jsonb; j public.generations%rowtype;
begin
  if (select credit_balance from public.profiles where user_id=a) <> 20 then raise exception 'initial grant'; end if;
  r := public.lumarail_reserve(a,req,repeat('a',64),'mock','Test shot','','static',50,'none','16:9',10,null);
  job := (r->>'id')::uuid;
  r := public.lumarail_reserve(a,req,repeat('a',64),'mock','Test shot','','static',50,'none','16:9',10,null);
  if (r->>'id')::uuid <> job or (select credit_balance from public.profiles where user_id=a) <> 10 then raise exception 'duplicate charge'; end if;
  begin
    perform public.lumarail_reserve(a,req,repeat('b',64),'mock','Different','','static',50,'none','16:9',10,null);
    raise exception 'expected conflict';
  exception when raise_exception then if sqlerrm <> 'REQUEST_CONFLICT' then raise; end if; end;
  if public.lumarail_soft_delete(b,job) or public.lumarail_soft_delete(a,job) then raise exception 'invalid delete'; end if;

  -- Claim this specific test job directly via the worker RPC (test on empty/disposable DB).
  select * into j from public.lumarail_claim(3) where id=job;
  token := j.lease_token;
  if token is null then raise exception 'job not claimed'; end if;
  if public.lumarail_worker_step(job,gen_random_uuid(),'fail','{}') then raise exception 'stale token accepted'; end if;
  if public.lumarail_worker_step(job,token,'complete','{}') then raise exception 'completed without video'; end if;
  if not public.lumarail_worker_step(job,token,'begin','{}') then raise exception 'begin'; end if;
  if public.lumarail_worker_step(job,token,'begin','{}') or public.lumarail_worker_step(job,token,'retry','{}') then raise exception 'duplicate/ambiguous submit'; end if;
  if not public.lumarail_worker_step(job,token,'fail','{"message":"Test failure","uncertain":true}') then raise exception 'refund'; end if;
  if public.lumarail_worker_step(job,token,'fail','{}') then raise exception 'duplicate refund accepted'; end if;
  if (select credit_balance from public.profiles where user_id=a) <> 20 or
     (select count(*) from public.credit_transactions where generation_id=job and transaction_type='refund') <> 1 then raise exception 'wrong refund'; end if;
  if not public.lumarail_soft_delete(a,job) then raise exception 'terminal delete'; end if;
  r := public.lumarail_reserve(a,req,repeat('a',64),'mock','Test shot','','static',50,'none','16:9',10,null);
  if r->>'status' <> 'failed' or (select credit_balance from public.profiles where user_id=a) <> 20 then raise exception 'deleted replay charged'; end if;

  perform public.lumarail_reserve(a,gen_random_uuid(),repeat('c',64),'mock','Shot 1','','static',50,'none','16:9',10,null);
  perform public.lumarail_reserve(a,gen_random_uuid(),repeat('d',64),'mock','Shot 2','','static',50,'none','16:9',10,null);
  begin
    perform public.lumarail_reserve(a,gen_random_uuid(),repeat('e',64),'mock','Shot 3','','static',50,'none','16:9',5,null);
    raise exception 'expected insufficient balance';
  exception when raise_exception then if sqlerrm <> 'INSUFFICIENT_CREDITS' then raise; end if; end;
  begin
    perform public.lumarail_reserve(b,gen_random_uuid(),repeat('f',64),'openrouter','Live shot','','static',50,'none','16:9',5,null);
    raise exception 'expected live cap';
  exception when raise_exception then if sqlerrm <> 'LIVE_CAP_REACHED' then raise; end if; end;
  update public.lumarail_settings set worker_heartbeat_at=now() - interval '6 minutes' where singleton;
  begin
    perform public.lumarail_reserve(b,gen_random_uuid(),repeat('a',64),'mock','Other user','','static',50,'none','16:9',5,null);
    raise exception 'expected stale heartbeat rejection';
  exception when raise_exception then if sqlerrm <> 'WORKER_NOT_READY' then raise; end if; end;
  if (select credit_balance from public.profiles where user_id=b) <> 20 then raise exception 'heartbeat rejection charged'; end if;
  update public.lumarail_settings set worker_heartbeat_at=now() where singleton;
  r := public.lumarail_reserve(b,gen_random_uuid(),repeat('a',64),'mock','Other user','','static',50,'none','16:9',5,null);
  job := (r->>'id')::uuid;
  select * into j from public.lumarail_claim(3) where id=job;
  token := j.lease_token;
  if token is null then raise exception 'success job not claimed'; end if;
  if public.lumarail_worker_step(job,token,'processing','{}') or public.lumarail_worker_step(job,token,'accepted','{"providerJobId":"demo-success"}') then raise exception 'transition before submit'; end if;
  if not public.lumarail_worker_step(job,token,'begin','{}') then raise exception 'success begin'; end if;
  if not public.lumarail_worker_step(job,token,'accepted','{"providerJobId":"demo-success"}') then raise exception 'success accepted'; end if;
  if public.lumarail_worker_step(job,token,'fail','{}') then raise exception 'released token accepted'; end if;
  -- The test transaction has a fixed now(); force the next poll due to simulate elapsed time.
  update public.generations set next_attempt_at=now() where id=job;
  select * into j from public.lumarail_claim(3) where id=job;
  token := j.lease_token;
  if not public.lumarail_worker_step(job,token,'processing','{"progress":45}') then raise exception 'processing'; end if;
  if (select status from public.generations where id=job) <> 'processing' then raise exception 'wrong processing state'; end if;
  update public.generations set next_attempt_at=now() where id=job;
  select * into j from public.lumarail_claim(3) where id=job;
  token := j.lease_token;
  if not public.lumarail_worker_step(job,token,'provider_completed','{"cost":0}') then raise exception 'provider completed'; end if;
  select * into j from public.lumarail_claim(3) where id=job;
  token := j.lease_token;
  if token is null or public.lumarail_worker_step(job,token,'complete','{}') then raise exception 'completion without stored output'; end if;
  -- Transaction-only storage metadata fixture; no actual object bytes are created.
  insert into storage.objects(bucket_id,name) values ('generation-outputs',b::text || '/' || job::text || '/video.mp4');
  if not public.lumarail_worker_step(job,token,'complete','{}') then raise exception 'complete'; end if;
  if public.lumarail_worker_step(job,token,'fail','{}') then raise exception 'completed job refunded'; end if;
  if (select status from public.generations where id=job) <> 'completed' or
     (select credit_balance from public.profiles where user_id=b) <> 15 or
     (select count(*) from public.credit_transactions where generation_id=job) <> 1 then raise exception 'completion accounting'; end if;
  if has_function_privilege('authenticated','public.lumarail_worker_step(uuid,uuid,text,jsonb)','execute') or
     has_table_privilege('authenticated','public.profiles','update') or
     has_table_privilege('service_role','public.credit_transactions','delete') then raise exception 'excessive grants'; end if;
end;
$$;

-- Deliberately broad fixture policy to exercise the restrictive bucket rules.
create policy lumarail_test_all on storage.objects for all to anon, authenticated using (true) with check (true);
set local role anon;
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='generation-outputs') then raise exception 'anonymous storage read'; end if;
end; $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000101',true);
do $$ begin
  if has_column_privilege('authenticated','public.generations','provider_poll_url','select') or
     has_column_privilege('authenticated','public.generations','provider_content_url','select') or
     has_column_privilege('authenticated','public.generations','lease_token','select') then raise exception 'private column exposed'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('generation-outputs',auth.uid()::text || '/test/video.mp4');
    raise exception 'direct upload permitted';
  exception when insufficient_privilege then null; end;
  if (select count(user_id) from public.profiles) <> 1 then raise exception 'profile RLS'; end if;
  if (select count(id) from public.generations) <> 2 then raise exception 'generation RLS or soft delete'; end if;
  if exists(select 1 from public.credit_transactions where user_id <> auth.uid()) then raise exception 'ledger RLS'; end if;
  if exists(select 1 from storage.objects where bucket_id='generation-outputs') then raise exception 'cross-user storage read'; end if;
end; $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000102',true);
do $$ begin
  if (select count(*) from storage.objects where bucket_id='generation-outputs') <> 1 then raise exception 'owner storage read'; end if;
end; $$;
reset role;
rollback;
