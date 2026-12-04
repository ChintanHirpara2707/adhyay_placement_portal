-- =====================================================================================
-- Adhyay Placement Portal - 20. Student profile columns (ADDITIVE ONLY)
--
-- Run order: after 19-followups.sql.
--   20-student-profile-columns.sql   <- this file. Safe to run BEFORE the new app is deployed:
--                                      it only adds nullable columns, a table, a function and a view column.
--   (deploy the new app, let students complete their profile)
--   21-eligibility-rules.sql         <- run LAST: it blocks incomplete profiles from registering.
--
-- Idempotent: every column uses "if not exists", every constraint / policy is dropped then created,
-- functions are create-or-replace. Safe to re-run. RUN ON A TEST COPY FIRST.
--
-- Reused, NOT duplicated: students.phone (mobile), students.backlog_count (current backlogs),
-- students.cgpa, students.branch (degree / department). The login e-mail stays in users.email.
-- =====================================================================================


-- -------------------------------------------------------------------------------------
-- 0. Upgrade from an earlier draft of this file (only does something if that draft was run):
--    graduation was a percentage (0-100); it is now the bachelor's CGPA (0-10).
--    Values above 10 cannot be a CGPA, so they are cleared and the student re-enters them.
-- -------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'students' and column_name = 'graduation_percentage')
     and not exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'students' and column_name = 'graduation_cgpa') then
    alter table public.students drop constraint if exists students_graduation_range;
    alter table public.students rename column graduation_percentage to graduation_cgpa;
    update public.students set graduation_cgpa = null where graduation_cgpa > 10;
    alter table public.students alter column graduation_cgpa type numeric(4,2);
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'job_postings' and column_name = 'min_graduation_percentage')
     and not exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'job_postings' and column_name = 'min_graduation_cgpa') then
    alter table public.job_postings drop constraint if exists job_postings_min_marks_range;
    alter table public.job_postings rename column min_graduation_percentage to min_graduation_cgpa;
    update public.job_postings set min_graduation_cgpa = null where min_graduation_cgpa > 10;
    alter table public.job_postings alter column min_graduation_cgpa type numeric(4,2);
  end if;
end $$;


-- -------------------------------------------------------------------------------------
-- 1. New profile columns on students (all nullable)
-- -------------------------------------------------------------------------------------
alter table public.students add column if not exists enrollment_number     text;
alter table public.students add column if not exists gender                text;
alter table public.students add column if not exists date_of_birth         date;
alter table public.students add column if not exists batch_year            int;   -- year the student finishes the degree
alter table public.students add column if not exists semester              int;   -- current semester
alter table public.students add column if not exists past_backlogs         int;   -- failed earlier, since cleared (no default on purpose)
alter table public.students add column if not exists last_sem_spi          numeric(4,2);
alter table public.students add column if not exists ssc_year              int;
alter table public.students add column if not exists ssc_percentage        numeric(5,2);
alter table public.students add column if not exists hsc_year              int;
alter table public.students add column if not exists hsc_percentage        numeric(5,2);
alter table public.students add column if not exists graduation_year       int;
alter table public.students add column if not exists graduation_cgpa       numeric(4,2);  -- bachelor's CGPA (PG students)
alter table public.students add column if not exists about                 text;

-- Constraints (each one allows NULL)
alter table public.students drop constraint if exists students_enrollment_number_format;
alter table public.students add constraint students_enrollment_number_format
  check (enrollment_number is null or enrollment_number ~ '^[A-Za-z0-9-]{4,20}$');

alter table public.students drop constraint if exists students_gender_check;
alter table public.students add constraint students_gender_check
  check (gender is null or gender in ('male', 'female', 'other', 'prefer_not_to_say'));

alter table public.students drop constraint if exists students_date_of_birth_range;
alter table public.students add constraint students_date_of_birth_range
  check (date_of_birth is null or date_of_birth between date '1940-01-01' and date '2100-01-01');

alter table public.students drop constraint if exists students_batch_year_range;
alter table public.students add constraint students_batch_year_range
  check (batch_year is null or batch_year between 1990 and 2100);

alter table public.students drop constraint if exists students_semester_range;
alter table public.students add constraint students_semester_range
  check (semester is null or semester between 1 and 10);

alter table public.students drop constraint if exists students_past_backlogs_range;
alter table public.students add constraint students_past_backlogs_range
  check (past_backlogs is null or past_backlogs >= 0);

alter table public.students drop constraint if exists students_last_sem_spi_range;
alter table public.students add constraint students_last_sem_spi_range
  check (last_sem_spi is null or last_sem_spi between 0 and 10);

alter table public.students drop constraint if exists students_ssc_range;
alter table public.students add constraint students_ssc_range
  check ((ssc_year is null or ssc_year between 1990 and 2100)
     and (ssc_percentage is null or ssc_percentage between 0 and 100));

alter table public.students drop constraint if exists students_hsc_range;
alter table public.students add constraint students_hsc_range
  check ((hsc_year is null or hsc_year between 1990 and 2100)
     and (hsc_percentage is null or hsc_percentage between 0 and 100));

alter table public.students drop constraint if exists students_graduation_range;
alter table public.students add constraint students_graduation_range
  check ((graduation_year is null or graduation_year between 1990 and 2100)
     and (graduation_cgpa is null or graduation_cgpa between 0 and 10));

alter table public.students drop constraint if exists students_about_len;
alter table public.students add constraint students_about_len
  check (about is null or char_length(about) <= 1000);

-- Enrollment number: unique ignoring case and surrounding spaces (the app also trims before saving).
create unique index if not exists students_enrollment_number_unique
  on public.students (lower(btrim(enrollment_number)))
  where enrollment_number is not null;


-- -------------------------------------------------------------------------------------
-- 2. Address is PRIVATE: its own table, never readable by companies
-- -------------------------------------------------------------------------------------
create table if not exists public.student_private (
  student_id uuid primary key references public.students(id) on delete cascade,
  address    text check (address is null or char_length(address) <= 500),
  updated_at timestamptz not null default now()
);

alter table public.student_private enable row level security;

-- The student reads / writes only their own row.
drop policy if exists student_private_own_select on public.student_private;
create policy student_private_own_select on public.student_private
  for select to authenticated
  using (student_id = auth.uid() and public.get_my_role() = 'student');

drop policy if exists student_private_own_insert on public.student_private;
create policy student_private_own_insert on public.student_private
  for insert to authenticated
  with check (student_id = auth.uid() and public.get_my_role() = 'student');

drop policy if exists student_private_own_update on public.student_private;
create policy student_private_own_update on public.student_private
  for update to authenticated
  using (student_id = auth.uid() and public.get_my_role() = 'student')
  with check (student_id = auth.uid() and public.get_my_role() = 'student');

-- Admin reads everything. No policy for companies, so a company gets nothing through the API.
drop policy if exists student_private_admin_select on public.student_private;
create policy student_private_admin_select on public.student_private
  for select to authenticated
  using (public.get_my_role() = 'admin');

-- Restrictive guard: even if someone later adds a broad permissive policy, only the owner or an admin passes.
drop policy if exists student_private_guard on public.student_private;
create policy student_private_guard on public.student_private
  as restrictive for all to authenticated
  using (student_id = auth.uid() or public.get_my_role() = 'admin')
  with check (student_id = auth.uid());

-- Keep updated_at honest.
create or replace function public.touch_student_private()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists student_private_touch on public.student_private;
create trigger student_private_touch before insert or update on public.student_private
  for each row execute function public.touch_student_private();

revoke all on public.student_private from anon;


-- -------------------------------------------------------------------------------------
-- 3. Company eligibility criteria on job_postings (null = no requirement)
-- -------------------------------------------------------------------------------------
alter table public.job_postings add column if not exists min_ssc_percentage        numeric(5,2);
alter table public.job_postings add column if not exists min_hsc_percentage        numeric(5,2);
alter table public.job_postings add column if not exists min_graduation_cgpa       numeric(4,2);  -- bachelor's CGPA
alter table public.job_postings add column if not exists min_last_sem_spi          numeric(4,2);

alter table public.job_postings drop constraint if exists job_postings_min_marks_range;
alter table public.job_postings add constraint job_postings_min_marks_range
  check ((min_ssc_percentage        is null or min_ssc_percentage        between 0 and 100)
     and (min_hsc_percentage        is null or min_hsc_percentage        between 0 and 100)
     and (min_graduation_cgpa       is null or min_graduation_cgpa       between 0 and 10)
     and (min_last_sem_spi          is null or min_last_sem_spi          between 0 and 10));


-- -------------------------------------------------------------------------------------
-- 4. get_applicant_contact(student): the student's login e-mail, only for a company that owns a
--    drive the student registered for, or for an admin. Anyone else gets no row.
-- -------------------------------------------------------------------------------------
create or replace function public.get_applicant_contact(p_student uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.email
  from public.users u
  where u.id = p_student
    and (
      public.get_my_role() = 'admin'
      or (
        public.get_my_role() = 'company'
        and exists (
          select 1
          from public.applications a
          join public.job_postings j on j.id = a.job_id
          where a.student_id = p_student
            and j.company_id = auth.uid()
        )
      )
    )
$$;

revoke all on function public.get_applicant_contact(uuid) from public, anon;
grant execute on function public.get_applicant_contact(uuid) to authenticated;


-- -------------------------------------------------------------------------------------
-- 5. Admin student list: add enrollment_number (appended last so CREATE OR REPLACE VIEW works;
--    security_invoker stays, so only admins see every row).
-- -------------------------------------------------------------------------------------
create or replace view public.admin_student_list
with (security_invoker = true) as
select
  s.id, s.full_name, s.branch, s.cgpa, s.backlog_count, s.phone, s.skills, s.resume_url,
  s.debarred, s.debar_reason,
  u.email, u.created_at as registered_at,
  coalesce(a.placed, false)      as placed,
  coalesce(a.app_count, 0)::int  as app_count,
  s.enrollment_number
from public.students s
left join public.users u on u.id = s.id
left join (
  select student_id, bool_or(status = 'selected') as placed, count(*) as app_count
  from public.applications
  group by student_id
) a on a.student_id = s.id;

revoke all on public.admin_student_list from public, anon;
grant select on public.admin_student_list to authenticated;

notify pgrst, 'reload schema';


-- =====================================================================================
-- Limiting which student rows a company can read now lives in 22-company-student-access.sql.
-- =====================================================================================


-- =====================================================================================
-- VERIFY (read-only; paste one at a time)
-- =====================================================================================
-- V1. New columns exist:
-- select column_name, data_type from information_schema.columns
-- where table_schema = 'public' and table_name = 'students'
--   and column_name in ('enrollment_number','gender','date_of_birth','batch_year','semester','past_backlogs',
--     'last_sem_spi','ssc_year','ssc_percentage','hsc_year','hsc_percentage','graduation_year',
--     'graduation_cgpa','about')
-- order by column_name;
--
-- V2. job_postings criteria columns:
-- select column_name from information_schema.columns
-- where table_schema = 'public' and table_name = 'job_postings' and column_name like 'min_%';
--
-- V3. student_private policies (expect own select/insert/update, admin select, restrictive guard):
-- select policyname, permissive, cmd from pg_policies where tablename = 'student_private';
--
-- V4. Duplicate enrollment numbers that would block the unique index (should be empty):
-- select lower(btrim(enrollment_number)), count(*) from public.students
-- where enrollment_number is not null group by 1 having count(*) > 1;
--
-- V5. Every SELECT policy on students (tells you whether companies can read ANY student):
-- select policyname, permissive, roles, qual from pg_policies
-- where schemaname = 'public' and tablename = 'students' and cmd in ('SELECT', 'ALL');
--
-- =====================================================================================
-- MANUAL TEST CHECKLIST (test copy, in the app)
-- =====================================================================================
--   [ ] Student saves the new profile fields -> saved, values come back after reload
--   [ ] Two students with enrollment "ABC123" and "abc123 " -> second save fails (unique)
--   [ ] Student saves an address -> only they and an admin can read it
--   [ ] Company: supabase.from('student_private').select('*') -> 0 rows
--   [ ] Company calls get_applicant_contact(<own applicant>) -> e-mail; (<other student>) -> null
--   [ ] Student calls get_applicant_contact(<any id>) -> null
--   [ ] Admin students list: search by enrollment number finds the student
--   [ ] Company posts a drive with min HSC 70 -> stored 70; leaves it blank -> stored NULL (not 0)
