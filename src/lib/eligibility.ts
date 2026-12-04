import { missingRequiredFields, StudentProfileData } from '@/lib/profileCompleteness';

/**
 * Drive eligibility, mirroring student_meets_job in supabase/21-eligibility-rules.sql exactly.
 * Pure functions, no Supabase calls. Change both together.
 */
export interface JobCriteria {
  min_cgpa?: number | string | null;
  eligible_branches?: string[] | null;
  backlog_allowed?: boolean | null;
  min_ssc_percentage?: number | string | null;
  min_hsc_percentage?: number | string | null;
  min_graduation_cgpa?: number | string | null;
  min_last_sem_spi?: number | string | null;
}

/** The job_postings columns to select whenever eligibility is computed. */
export const JOB_CRITERIA_COLUMNS =
  'min_cgpa, eligible_branches, backlog_allowed, min_ssc_percentage, min_hsc_percentage, min_graduation_cgpa, min_last_sem_spi';

export interface EligibilityResult {
  eligible: boolean;
  profileComplete: boolean;
  /** The drive's own criteria are met (ignores profile completeness): used to list drives in the feed. */
  criteriaMet: boolean;
  /** Plain-language reasons; empty when eligible. Profile reasons come first. */
  reasons: string[];
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
};
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();

export const PROFILE_INCOMPLETE = 'Your profile is incomplete.';

export function checkEligibility(student: StudentProfileData | null | undefined, job: JobCriteria): EligibilityResult {
  const s = student ?? {};
  const reasons: string[] = [];

  // (1) profile complete
  const missing = missingRequiredFields(s);
  const profileComplete = missing.length === 0;
  if (!profileComplete) reasons.push(PROFILE_INCOMPLETE);

  // (2) existing rules
  const cgpa = num(s.cgpa);
  const minCgpa = num(job.min_cgpa) ?? 0;
  if (cgpa === null || cgpa < minCgpa) reasons.push(`Minimum CGPA is ${minCgpa}.`);

  const branch = norm(s.branch);
  const branches = Array.isArray(job.eligible_branches) ? job.eligible_branches : [];
  if (!branch || !branches.some((b) => norm(b) === branch)) reasons.push('Your degree / department is not eligible for this drive.');

  if (!job.backlog_allowed && (num(s.backlog_count) ?? 0) !== 0) reasons.push('Current backlogs are not allowed.');

  // (3) new criteria: a set criterion must be met; an empty student value fails it
  const atLeast = (have: unknown, min: unknown, label: string, unit = '%') => {
    const m = num(min);
    if (m === null) return;
    const h = num(have);
    if (h === null) reasons.push(`${label} of at least ${m}${unit} is required (not in your profile).`);
    else if (h < m) reasons.push(`${label} of at least ${m}${unit} is required.`);
  };
  atLeast(s.ssc_percentage, job.min_ssc_percentage, 'SSC');
  atLeast(s.hsc_percentage, job.min_hsc_percentage, 'HSC');
  atLeast(s.graduation_cgpa, job.min_graduation_cgpa, "Bachelor's CGPA", '');
  atLeast(s.last_sem_spi, job.min_last_sem_spi, 'Last semester SPI', '');

  return { eligible: reasons.length === 0, profileComplete, criteriaMet: reasons.every((r) => r === PROFILE_INCOMPLETE), reasons };
}

/** Criteria lines for the job detail page ("Minimum HSC: 70%"). Empty criteria are left out. */
export function describeCriteria(job: JobCriteria): string[] {
  const out: string[] = [];
  const m = num(job.min_cgpa);
  if (m !== null && m > 0) out.push(`Minimum CGPA: ${m}`);
  const pct = (v: unknown, label: string, unit = '%') => {
    const n = num(v);
    if (n !== null) out.push(`${label}: ${n}${unit}`);
  };
  pct(job.min_ssc_percentage, 'Minimum SSC');
  pct(job.min_hsc_percentage, 'Minimum HSC');
  pct(job.min_graduation_cgpa, "Minimum bachelor's CGPA", '');
  pct(job.min_last_sem_spi, 'Minimum last-semester SPI', '');
  return out;
}
