begin;
alter table public.creditluna_bench_members add column if not exists recovery_email text;
create table if not exists public.creditluna_bench_resets (member_handle text primary key references public.creditluna_bench_members(handle),code_hash text not null,expires_at timestamptz not null,attempts int not null default 0,requested_at timestamptz not null default now(),window_start timestamptz not null default now(),requests int not null default 1);
alter table public.creditluna_bench_resets enable row level security;
revoke all on public.creditluna_bench_resets from public,anon,authenticated;
grant all on public.creditluna_bench_resets to service_role;
create or replace function public.creditluna_bench_reset_request(p_handle text,p_code text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,extensions as $f$
declare m public.creditluna_bench_members; r public.creditluna_bench_resets;
begin
if p_code !~ '^[0-9]{8}$' or length(p_handle)>40 then return jsonb_build_object('ok',false,'error','Please check your handle and try again.'); end if;
select * into m from public.creditluna_bench_members where handle=lower(trim(p_handle)) for update;
if m.handle is null then return jsonb_build_object('ok',false,'error','Please choose one of the invited seats.'); end if;
if nullif(trim(m.recovery_email),'') is null then return jsonb_build_object('ok',false,'no_email',true,'error','This seat does not have a recovery email yet. Please ask Kevin to add one.'); end if;
select * into r from public.creditluna_bench_resets where member_handle=m.handle for update;
if r.requested_at>now()-interval '60 seconds' or (r.window_start>now()-interval '1 hour' and r.requests>=5) then return jsonb_build_object('ok',false,'error','Please wait before requesting another code. You can request up to five codes each hour.'); end if;
insert into public.creditluna_bench_resets(member_handle,code_hash,expires_at,requested_at,window_start,requests) values(m.handle,extensions.crypt(p_code,extensions.gen_salt('bf',12)),now()+interval '10 minutes',now(),now(),1) on conflict(member_handle) do update set code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0,requested_at=now(),window_start=case when creditluna_bench_resets.window_start<now()-interval '1 hour' then now() else creditluna_bench_resets.window_start end,requests=case when creditluna_bench_resets.window_start<now()-interval '1 hour' then 1 else creditluna_bench_resets.requests+1 end;
return jsonb_build_object('ok',true,'email',m.recovery_email);
end $f$;
revoke all on function public.creditluna_bench_reset_request(text,text) from public,anon,authenticated;
grant execute on function public.creditluna_bench_reset_request(text,text) to service_role;
create or replace function public.creditluna_bench_reset_finish(p_handle text,p_code text,p_secret text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,extensions as $f$
declare m public.creditluna_bench_members; r public.creditluna_bench_resets;
begin
if p_secret is null or length(p_secret)<12 or octet_length(p_secret)>72 then return jsonb_build_object('ok',false,'error','Choose a secret with at least 12 characters and no more than 72 bytes.'); end if;
if p_code is null or p_code !~ '^[0-9]{8}$' or p_handle is null or length(p_handle)>40 then return jsonb_build_object('ok',false,'error','That code was not accepted. Please check it or request a new one.'); end if;
select * into m from public.creditluna_bench_members where handle=lower(trim(p_handle)) for update;
if m.handle is null then return jsonb_build_object('ok',false,'error','That code was not accepted. Please check it or request a new one.'); end if;
select * into r from public.creditluna_bench_resets where member_handle=m.handle for update;
if r.member_handle is null or r.expires_at<=now() or r.attempts>=5 then return jsonb_build_object('ok',false,'error','That code has expired or reached its attempt limit. Please request a new one.'); end if;
if extensions.crypt(p_code,r.code_hash)<>r.code_hash then update public.creditluna_bench_resets set attempts=attempts+1 where member_handle=m.handle;return jsonb_build_object('ok',false,'error','That code was not accepted. Please check it or request a new one.');end if;
update public.creditluna_bench_members set password_hash=extensions.crypt(p_secret,extensions.gen_salt('bf',12)),setup_secret=null,failed_attempts=0,locked_until=null where handle=m.handle;
delete from public.creditluna_bench_sessions where member_handle=m.handle;
update public.creditluna_bench_resets set attempts=5,expires_at=now() where member_handle=m.handle;
return jsonb_build_object('ok',true);
end $f$;
revoke all on function public.creditluna_bench_reset_finish(text,text,text) from public,anon,authenticated;
grant execute on function public.creditluna_bench_reset_finish(text,text,text) to service_role;
commit;
