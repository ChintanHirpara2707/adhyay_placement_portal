import { isPostgraduate } from '@/constants/branches';

/**
 * Student profile fields that eligibility depends on (a subset of public.students).
 * Pure helpers, no Supabase calls. The "required" rule mirrors part (1) of student_meets_job in
 * supabase/21-eligibility-rules.sql: change both together.
 */
export interface StudentProfileData {
  full_name?: string | null;
  branch?: string | null;
  cgpa?: number | string | null;
  phone?: string | null;
  enrollment_number?: string | null;
  gender?: string | null;
  date_of_birth?: string | null;
  batch_year?: number | string | null;
  semester?: number | string | null;
  backlog_count?: number | string | null;
  past_backlogs?: number | string | null;
  last_sem_spi?: number | string | null;
  ssc_year?: number | string | null;
  ssc_percentage?: number | string | null;
  hsc_year?: number | string | null;
  hsc_percentage?: number | string | null;
  graduation_year?: number | string | null;
  graduation_cgpa?: number | string | null;
  skills?: string[] | null;
  resume_url?: string | null;
}

/** The columns to select whenever eligibility or completeness is computed. */
export const STUDENT_ELIGIBILITY_COLUMNS =
  'full_name, branch, cgpa, phone, enrollment_number, gender, date_of_birth, batch_year, semester, backlog_count, past_backlogs, last_sem_spi, ssc_year, ssc_percentage, hsc_year, hsc_percentage, graduation_year, graduation_cgpa, skills, resume_url';

export interface MissingField {
  key: keyof StudentProfileData;
  label: string;
}

const hasText = (v: unknown) => typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined;
const hasNumber = (v: unknown) => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '') && !Number.isNaN(Number(v));

/** Fields that must be filled before the student can register for any drive. */
export function missingRequiredFields(s: StudentProfileData | null | undefined): MissingField[] {
  const p = s ?? {};
  const out: MissingField[] = [];
  const need = (ok: boolean, key: keyof StudentProfileData, label: string) => {
    if (!ok) out.push({ key, label });
  };
  need(hasText(p.branch), 'branch', 'Degree / Department');
  need(hasNumber(p.cgpa), 'cgpa', 'CGPA');
  need(hasText(p.phone), 'phone', 'Mobile number');
  need(hasText(p.enrollment_number), 'enrollment_number', 'Enrollment number');
  need(hasText(p.gender), 'gender', 'Gender');
  need(hasText(p.date_of_birth), 'date_of_birth', 'Date of birth');
  need(hasNumber(p.batch_year), 'batch_year', 'Batch (passing-out year)');
  need(hasNumber(p.semester), 'semester', 'Semester');
  need(hasNumber(p.backlog_count), 'backlog_count', 'Current backlogs');
  need(hasNumber(p.past_backlogs), 'past_backlogs', 'Past backlogs');
  need(hasNumber(p.last_sem_spi), 'last_sem_spi', 'Last semester SPI');
  need(hasNumber(p.ssc_year), 'ssc_year', 'SSC year');
  need(hasNumber(p.ssc_percentage), 'ssc_percentage', 'SSC percentage');
  need(hasNumber(p.hsc_year), 'hsc_year', 'HSC year');
  need(hasNumber(p.hsc_percentage), 'hsc_percentage', 'HSC percentage');
  if (isPostgraduate(p.branch)) {
    need(hasNumber(p.graduation_year), 'graduation_year', 'Graduation year');
    need(hasNumber(p.graduation_cgpa), 'graduation_cgpa', "Bachelor's CGPA");
  }
  return out;
}

/** True when nothing required is missing (the database's profile-complete check). */
export const isProfileComplete = (s: StudentProfileData | null | undefined) => missingRequiredFields(s).length === 0;

/**
 * Completion percentage for the progress bar: the required fields plus name, skills and resume
 * (recommended, not required to register).
 */
export function profileCompletion(s: StudentProfileData | null | undefined): { percent: number; missing: MissingField[]; recommended: MissingField[] } {
  const p = s ?? {};
  const missing = missingRequiredFields(p);
  const requiredCount = 15 + (isPostgraduate(p.branch) ? 2 : 0);
  const recommended: MissingField[] = [];
  if (!hasText(p.full_name)) recommended.push({ key: 'full_name', label: 'Full name' });
  if (!(Array.isArray(p.skills) && p.skills.length > 0)) recommended.push({ key: 'skills', label: 'Skills' });
  if (!hasText(p.resume_url)) recommended.push({ key: 'resume_url', label: 'Resume (PDF)' });
  const total = requiredCount + 3;
  const filled = total - missing.length - recommended.length;
  return { percent: Math.max(0, Math.min(100, Math.round((filled / total) * 100))), missing, recommended };
}

/** "Enrollment number, Gender and 3 more" for short banners. */
export function describeMissing(missing: MissingField[], max = 3): string {
  if (missing.length === 0) return '';
  const names = missing.map((m) => m.label);
  if (names.length <= max) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}
