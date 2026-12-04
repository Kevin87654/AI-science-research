-- Student email authentication. Only the server-side service role may call these functions.
create table public.student_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email ~ '^[0-9]{1,32}@(mails|email)\.szu\.edu\.cn$'),
  created_at timestamptz not null default now()
);

alter table public.sessions drop constraint sessions_account_type_check;
alter table public.sessions add column student_account_id uuid references public.student_accounts(id) on delete cascade;
alter table public.sessions add constraint sessions_account_type_check check (
  (account_type in ('anonymous', 'demo') and student_account_id is null)
  or (account_type = 'student' and student_account_id is not null)
);
create index student_sessions_expiry on public.sessions(expires_at) where account_type = 'student';

create table public.student_email_challenges (
  id uuid primary key,
  email text not null check (email ~ '^[0-9]{1,32}@(mails|email)\.szu\.edu\.cn$'),
  code_hash text not null,
  source_hash text,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  consumed_at timestamptz
);
create index student_email_challenges_email_time on public.student_email_challenges(email, created_at);
create index student_email_challenges_source_time on public.student_email_challenges(source_hash, created_at);
create index student_email_challenges_time on public.student_email_challenges(created_at);

alter table public.student_accounts enable row level security;
alter table public.student_email_challenges enable row level security;

create function public.reserve_student_email_code(p_id uuid, p_email text, p_code_hash text, p_source_hash text)
returns table (reserved boolean)
language plpgsql set search_path = ''
as $$
begin
  -- Serializes send limits across all server instances.
  perform pg_advisory_xact_lock(37146125);
  delete from public.student_email_challenges where created_at <= now() - interval '1 day';
  delete from public.sessions where account_type = 'student' and expires_at <= now();

  if exists (select 1 from public.student_email_challenges
      where email = p_email and created_at > now() - interval '60 seconds')
    or (select count(*) from public.student_email_challenges
      where email = p_email and created_at > now() - interval '1 hour') >= 5
    or (p_source_hash is not null and (select count(*) from public.student_email_challenges
      where source_hash = p_source_hash and created_at > now() - interval '1 hour') >= 20)
    or (select count(*) from public.student_email_challenges
      where created_at > now() - interval '1 hour') >= 100 then
    return query select false;
    return;
  end if;

  update public.student_email_challenges set consumed_at = now()
    where email = p_email and consumed_at is null and created_at > now() - interval '10 minutes';
  insert into public.student_email_challenges(id, email, code_hash, source_hash)
    values (p_id, p_email, p_code_hash, p_source_hash);
  return query select true;
end;
$$;

create function public.verify_student_email_code(
  p_id uuid, p_email text, p_code_hash text, p_token_hash text, p_expires_at timestamptz
)
returns table (verified boolean)
language plpgsql set search_path = ''
as $$
declare
  challenge public.student_email_challenges%rowtype;
  account_id uuid;
begin
  select * into challenge from public.student_email_challenges
    where id = p_id and email = p_email for update;
  if not found or challenge.consumed_at is not null or challenge.attempts >= 5
    or challenge.created_at <= now() - interval '10 minutes' then
    return query select false;
    return;
  end if;
  if challenge.code_hash <> p_code_hash then
    update public.student_email_challenges set attempts = attempts + 1 where id = p_id;
    return query select false;
    return;
  end if;

  update public.student_email_challenges set consumed_at = now() where id = p_id;
  insert into public.student_accounts(email) values (p_email)
    on conflict (email) do nothing;
  select id into strict account_id from public.student_accounts where email = p_email;
  insert into public.sessions(token_hash, account_type, student_account_id, expires_at)
    values (p_token_hash, 'student', account_id, p_expires_at);
  return query select true;
end;
$$;

create function public.read_student_email_session(p_token_hash text)
returns table (id uuid, email text)
language sql stable set search_path = ''
as $$
  select a.id, a.email from public.sessions s
    join public.student_accounts a on a.id = s.student_account_id
    where s.token_hash = p_token_hash and s.account_type = 'student' and s.expires_at > now();
$$;

create function public.revoke_student_email_session(p_token_hash text)
returns table (revoked boolean)
language sql set search_path = ''
as $$
  delete from public.sessions where token_hash = p_token_hash and account_type = 'student' returning true;
$$;

revoke all on function public.reserve_student_email_code(uuid, text, text, text),
  public.verify_student_email_code(uuid, text, text, text, timestamptz),
  public.read_student_email_session(text), public.revoke_student_email_session(text)
  from public, anon, authenticated;
grant execute on function public.reserve_student_email_code(uuid, text, text, text),
  public.verify_student_email_code(uuid, text, text, text, timestamptz),
  public.read_student_email_session(text), public.revoke_student_email_session(text)
  to service_role;
grant select, insert, update, delete on public.student_accounts, public.student_email_challenges to service_role;
