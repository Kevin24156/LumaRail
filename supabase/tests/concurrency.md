# Parallel credit and worker checks (not for production)

Run with two admin SQL sessions, A and B, connected to a fresh disposable Supabase database after both migrations. No external worker should be running. Use a fresh database because the immutable ledger intentionally prevents deleting the committed fixtures. Never enable live generation. These checks use the real RPCs, not a reimplementation of the credit logic.

## 1. Setup (session A, autocommit)

```sql
update public.lumarail_settings set starting_credits=20, daily_live_credit_limit=0,
  max_active_jobs=3, worker_heartbeat_at=now() where singleton;
insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-000000000301','lumarail-race@example.invalid');
```

## 2. Duplicate reservation race

In A, run the following but leave the transaction open. In B, run the **same** statements. B should wait for A's profile row lock. Commit A, then B; both calls must return the same job ID.

```sql
begin;
select public.lumarail_reserve(
 '00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401',
 repeat('a',64),'mock','Race test','','static',50,'none','16:9',10,null)->>'id';
-- commit separately when instructed
```

Expected: 10 remaining credits, one job, one charge. Verify with:

```sql
select credit_balance from public.profiles where user_id='00000000-0000-4000-8000-000000000301';
select request_id, status from public.generations where user_id='00000000-0000-4000-8000-000000000301';
select transaction_type, amount from public.credit_transactions where user_id='00000000-0000-4000-8000-000000000301';
```

## 3. Competing reservations with insufficient balance

Refresh the heartbeat first if five minutes have elapsed. In A, begin a transaction and run the reservation below with `...0402` and fingerprint `b`. In B, begin a transaction and run it with `...0403` and fingerprint `c`. Let B wait, then commit A. B must fail `INSUFFICIENT_CREDITS`; explicitly `ROLLBACK` B.

```sql
begin;
select public.lumarail_reserve(
 '00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000402',
 repeat('b',64),'mock','Competing job','','static',50,'none','16:9',10,null)->>'id';
```

Expected: 0 remaining credits, two jobs, two charges. Re-run the verification queries above.

## 4. Two workers attempt to refund the same job

In A, autocommit:

```sql
select id, lease_token from public.lumarail_claim(3)
where request_id='00000000-0000-4000-8000-000000000401';
```

Copy the returned job UUID and token (disposable test data). Within the two-minute lease, run the following in A with the actual values substituted; do not commit. Run the same in B. Commit A; B should return `false`, then commit B.

```sql
begin;
select public.lumarail_worker_step('<JOB_UUID>','<LEASE_TOKEN>','fail','{"message":"Mock race test"}');
```

Expected: A returns `true`, B returns `false`, balance returns to 10, exactly one refund for that job. Re-run the verification queries and check that the ledger sum equals the balance:

```sql
select p.credit_balance, sum(t.amount) as ledger_total
from public.profiles p join public.credit_transactions t on t.user_id=p.user_id
where p.user_id='00000000-0000-4000-8000-000000000301'
group by p.credit_balance;
```

Discard the entire test database/project after testing. Do not run these committed fixtures against a production database. The rollback-only regression script covers sequential transitions, RLS and private storage metadata separately. These manual hosted-project checks remain unexecuted. Phase 6 executed the equivalent races successfully on an isolated native PostgreSQL 18.6 cluster with minimal Supabase schema fixtures using `node scripts/verify-db-races.mjs "C:/Program Files/PostgreSQL/18/bin"`.
