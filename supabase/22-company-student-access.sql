-- =====================================================================================
-- Adhyay Placement Portal - 22. Companies read only their own applicants' student rows
--
-- Run order: after 20-student-profile-columns.sql (it can run before or after 21).
-- Idempotent: functions are create-or-replace, the policy is dropped then created. Safe to re-run.
-- RUN ON A TEST COPY FIRST.
--
-- Why: the policy that lets a company read public.students was created with the base schema and is
-- NOT in this repo, so it may let a company read EVERY student (marks, date of birth, phone ...).
-- This adds a RESTRICTIVE select policy. Postgres ANDs a restrictive policy with whatever permissive
-- policies exist, so after this file a signed-in user can read a student row only when:
--   * it is their own row, or
--   * they are an admin, or
--   * they are a company and the student applied to one of that company's drives.
-- The admin view admin_student_list is security_invoker, so it follows the same rule (admin = all).
-- Security-definer helpers (eligibility, reminders, triggers) are not affected.
--
-- App reads checked against this rule (all still work):
--   student screens  -> own row only
--   company screens  -> students(...) embedded in applications of its own jobs
--   admin screens    -> admin
-- =====================================================================================


-- Helper: may the CALLING company read this student? Security definer so the policy below never
-- selects from its own table (see "Lessons" in CLAUDE.md).
create or replace function public.company_can_view_student(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.applications a
    join public.job_postings j on j.id = a.job_id
    where a.student_id = p_student
      and j.company_id = auth.uid()
  )
$$;

revoke all on function public.company_can_view_student(uuid) from public, anon;
grant execute on function public.company_can_view_student(uuid) to authenticated;


drop policy if exists students_select_guard on public.students;
create policy students_select_guard on public.students
  as restrictive
  for select
  to authenticated
  using (
    id = auth.uid()
    or public.get_my_role() = 'admin'
    or (public.get_my_role() = 'company' and public.company_can_view_student(id))
  );

notify pgrst, 'reload schema';


-- =====================================================================================
-- VERIFY (read-only; paste one at a time)
-- =====================================================================================
-- V1. All SELECT policies on students (expect students_select_guard with permissive = RESTRICTIVE):
-- select policyname, permissive, roles, qual from pg_policies
-- where schemaname = 'public' and tablename = 'students' and cmd in ('SELECT', 'ALL');
--
-- V2. The helper exists and is not callable by anon:
-- select has_function_privilege('anon', 'public.company_can_view_student(uuid)', 'execute') as anon_can,
--        has_function_privilege('authenticated', 'public.company_can_view_student(uuid)', 'execute') as auth_can;
--
-- =====================================================================================
-- MANUAL CHECKLIST (in the app, on the test copy)
-- =====================================================================================
--   [ ] Student: profile, dashboard, jobs and job page load their own details     -> works
--   [ ] Company: applicants list and applicant page show names / details / resume  -> works
--   [ ] Company: dashboard "recent applicants" shows student names                 -> works
--   [ ] Company (browser console / API): select * from students without a filter   -> only its applicants
--   [ ] Admin: students list, student detail, dashboard counts, broadcast by branch -> works
--
-- ROLLBACK (if something breaks):
-- drop policy if exists students_select_guard on public.students; notify pgrst, 'reload schema';
