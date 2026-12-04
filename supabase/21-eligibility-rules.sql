-- =====================================================================================
-- Adhyay Placement Portal - 21. Eligibility rules (ENFORCEMENT)
--
-- Run order: LAST.
--   1. 20-student-profile-columns.sql (adds the columns)
--   2. deploy the new app (students can fill the new profile fields)
--   3. give students time to complete their profile
--   4. THIS FILE: from now on a student with an incomplete profile cannot register for any drive,
--      and drives' new minimum marks are enforced in the database.
--
-- Needs 18-security-fixes.sql (is_student_eligible is used by its applications insert policies)
-- and 19-followups.sql (send_deadline_reminders). Idempotent: create-or-replace only. TEST COPY FIRST.
--
-- The same rules live in the app in src/lib/eligibility.ts and src/lib/profileCompleteness.ts.
-- Change both together.
-- =====================================================================================


-- -------------------------------------------------------------------------------------
-- 1. student_meets_job(student, job): the one eligibility rule. Internal only.
-- -------------------------------------------------------------------------------------
create or replace function public.student_meets_job(p_student uuid, p_job uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.job_postings j
    join public.students s on s.id = p_student
    where j.id = p_job
      -- (1) profile complete (address and about are never required)
      and nullif(btrim(s.branch), '') is not null
      and s.cgpa is not null
      and nullif(btrim(s.phone), '') is not null
      and nullif(btrim(s.enrollment_number), '') is not null
      and nullif(btrim(s.gender), '') is not null
      and s.date_of_birth is not null
      and s.batch_year is not null
      and s.semester is not null
      and s.backlog_count is not null
      and s.past_backlogs is not null
      and s.last_sem_spi is not null
      and s.ssc_year is not null and s.ssc_percentage is not null
      and s.hsc_year is not null and s.hsc_percentage is not null
      -- graduation is required only for postgraduate degrees.
      -- This list mirrors the 'Postgraduate' group in src/constants/branches.ts.
      and (
        lower(btrim(s.branch)) not in ('mca', 'msc.it', 'msc.cs')
        or (s.graduation_year is not null and s.graduation_cgpa is not null)
      )
      -- (2) existing rules: CGPA, branch listed, backlogs (current backlogs = backlog_count)
      and s.cgpa >= coalesce(j.min_cgpa, 0)
      and exists (
        select 1 from unnest(coalesce(j.eligible_branches, '{}'::text[])) b
        where lower(btrim(b)) = lower(btrim(s.branch)))
      and (coalesce(j.backlog_allowed, false) or coalesce(s.backlog_count, 0) = 0)
      -- (3) new criteria: a criterion that is set must be met; an empty student value fails it
      and (j.min_ssc_percentage        is null or (s.ssc_percentage        is not null and s.ssc_percentage        >= j.min_ssc_percentage))
      and (j.min_hsc_percentage        is null or (s.hsc_percentage        is not null and s.hsc_percentage        >= j.min_hsc_percentage))
      and (j.min_graduation_cgpa       is null or (s.graduation_cgpa       is not null and s.graduation_cgpa       >= j.min_graduation_cgpa))
      and (j.min_last_sem_spi          is null or (s.last_sem_spi          is not null and s.last_sem_spi          >= j.min_last_sem_spi))
  )
$$;

-- Internal: only other security-definer functions (owned by the same role) call it.
revoke all on function public.student_meets_job(uuid, uuid) from public, anon, authenticated;


-- -------------------------------------------------------------------------------------
-- 2. is_student_eligible(job): same name and grants as in 18, now a thin wrapper.
--    The applications insert policies from 18 keep calling it unchanged.
-- -------------------------------------------------------------------------------------
create or replace function public.is_student_eligible(p_job uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.student_meets_job(auth.uid(), p_job)
$$;

revoke all on function public.is_student_eligible(uuid) from public, anon;
grant execute on function public.is_student_eligible(uuid) to authenticated;


-- -------------------------------------------------------------------------------------
-- 3. send_deadline_reminders(): same signature and revoke as in 19; eligibility now comes from
--    student_meets_job. Still skips debarred students, students who registered or hid the drive.
-- -------------------------------------------------------------------------------------
create or replace function public.send_deadline_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with windows(kind, lo, hi) as (
    values ('24h', interval '2 hours', interval '24 hours'),
           ('2h',  interval '0 hours', interval '2 hours')
  ),
  due as (
    select s.id as student_id, j.id as job_id, w.kind
    from public.job_postings j
    join windows w
      on (j.deadline::timestamp at time zone 'UTC') >  now() + w.lo
     and (j.deadline::timestamp at time zone 'UTC') <= now() + w.hi
    join public.students s on true
    left join public.student_job_prefs p on p.student_id = s.id and p.job_id = j.id
    where j.status = 'open'
      and coalesce(s.debarred, false) = false
      and not exists (select 1 from public.applications a where a.student_id = s.id and a.job_id = j.id)
      and coalesce(p.hidden, false) = false
      and public.student_meets_job(s.id, j.id)
  ),
  logged as (
    insert into public.reminder_log (student_id, job_id, kind)
    select student_id, job_id, kind from due
    on conflict (student_id, job_id, kind) do nothing
    returning student_id, job_id, kind
  ),
  sent as (
    insert into public.notifications (user_id, message, read)
    select l.student_id,
           'Reminder: registration for "' || j.title || '" closes in about '
             || case l.kind when '24h' then '24 hours' else '2 hours' end || '. Register before the deadline.',
           false
    from logged l
    join public.job_postings j on j.id = l.job_id
    returning 1
  )
  select count(*) into v_count from sent;
  return coalesce(v_count, 0);
end $$;

revoke all on function public.send_deadline_reminders() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- =====================================================================================
-- VERIFY (read-only; paste into the SQL editor)
-- =====================================================================================
-- V1. Functions exist, are SECURITY DEFINER and pin search_path:
-- select proname, prosecdef, proconfig from pg_proc
-- where pronamespace = 'public'::regnamespace
--   and proname in ('student_meets_job', 'is_student_eligible', 'send_deadline_reminders');
--
-- V2. student_meets_job is NOT callable by app users (expect false, false):
-- select has_function_privilege('authenticated', 'public.student_meets_job(uuid, uuid)', 'execute'),
--        has_function_privilege('anon',          'public.student_meets_job(uuid, uuid)', 'execute');
--
-- V3. How many students are complete today (run before this file to see who would be blocked):
-- select count(*) filter (where enrollment_number is not null and gender is not null and date_of_birth is not null
--          and batch_year is not null and semester is not null and past_backlogs is not null and last_sem_spi is not null
--          and ssc_year is not null and ssc_percentage is not null and hsc_year is not null and hsc_percentage is not null) as complete,
--        count(*) as total
-- from public.students;
--
-- V4. Try the rule for one student and one drive (as postgres):
-- select public.student_meets_job('<student uuid>', '<job uuid>');
--
-- V5. Reminders still run: select public.send_deadline_reminders();
--
-- =====================================================================================
-- MANUAL TEST CHECKLIST (test copy, in the app)
-- =====================================================================================
--   [ ] Complete student, open drive, meets every set criterion          -> Register SUCCEEDS
--   [ ] Same student with HSC percentage cleared                          -> Register FAILS (incomplete profile)
--   [ ] Drive with min HSC 70, student HSC 65                             -> FAILS
--   [ ] Drive with min SSC / min graduation / min last-sem SPI not met    -> FAILS (each one)
--   [ ] Drive with min graduation CGPA 7, undergraduate student (no grad)     -> FAILS
--   [ ] Postgraduate student (MCA / MSc.IT / MSc.CS) without graduation   -> FAILS (incomplete profile)
--   [ ] Undergraduate student without graduation, drive sets no grad min  -> SUCCEEDS
--   [ ] All new criteria NULL on the drive                                -> only CGPA / branch / backlog rules apply
--   [ ] Company: supabase.from('student_private').select('*')            -> 0 rows (cannot read address)
--   [ ] Company reads the new student columns of its own applicant        -> works;
--       of a student who did not apply                                    -> nothing (depends on the students
--       select policy; see the OPTIONAL block and V5 in 20-student-profile-columns.sql)
--   [ ] Deadline reminder goes only to eligible, complete, non-debarred students who did not register / hide
