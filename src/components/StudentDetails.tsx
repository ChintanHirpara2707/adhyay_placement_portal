import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, R, S } from '@/theme/design';
import { formatLongDate } from '@/lib/dates';
import { isPostgraduate } from '@/constants/branches';

/** Student profile columns shown to companies (never the address) and to the admin. */
export const STUDENT_DETAIL_COLUMNS =
  'full_name, branch, cgpa, phone, skills, resume_url, enrollment_number, gender, date_of_birth, batch_year, semester, backlog_count, past_backlogs, last_sem_spi, ssc_year, ssc_percentage, hsc_year, hsc_percentage, graduation_year, graduation_cgpa, about';

const GENDER_LABEL: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other', prefer_not_to_say: 'Prefer not to say' };
const NOT_PROVIDED = 'Not provided';

const has = (v: unknown) => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '');
const show = (v: unknown, suffix = '') => (has(v) ? `${v}${suffix}` : NOT_PROVIDED);
const edu = (year: unknown, pct: unknown, unit = '%') => (has(year) || has(pct) ? [has(pct) ? `${pct}${unit}` : null, has(year) ? `passed ${year}` : null].filter(Boolean).join(', ') : NOT_PROVIDED);

interface Props {
  student: Record<string, any> | null | undefined;
  /** Login e-mail (company: from get_applicant_contact; admin: from the list view). */
  email?: string | null;
  /** Admin only. Companies never receive the address. */
  address?: string | null;
  showAddress?: boolean;
}

/**
 * "Student details" block: identity, pursuing degree, past education and about. Empty values read
 * "Not provided". Address appears only when showAddress is set (admin view).
 */
export const StudentDetails: React.FC<Props> = ({ student, email, address, showAddress }) => {
  const s = student ?? {};
  const pg = isPostgraduate(s.branch);
  const groups: { title: string; rows: [string, string][] }[] = [
    {
      title: 'Identity and contact',
      rows: [
        ['Enrollment number', show(s.enrollment_number)],
        ['Email', show(email)],
        ['Mobile', show(s.phone)],
        ['Gender', has(s.gender) ? GENDER_LABEL[s.gender] ?? s.gender : NOT_PROVIDED],
        ['Date of birth', has(s.date_of_birth) ? formatLongDate(s.date_of_birth) || s.date_of_birth : NOT_PROVIDED],
        ...(showAddress ? ([['Address', show(address)]] as [string, string][]) : []),
      ],
    },
    {
      title: 'Pursuing degree',
      rows: [
        ['Degree / Department', show(s.branch)],
        ['Batch (passing out)', show(s.batch_year)],
        ['Semester', show(s.semester)],
        ['CGPA', show(s.cgpa)],
        ['Last semester SPI', show(s.last_sem_spi)],
        ['Current backlogs', show(s.backlog_count)],
        ['Past backlogs', show(s.past_backlogs)],
      ],
    },
    {
      title: 'Past education',
      rows: [
        ...(pg || has(s.graduation_year) || has(s.graduation_cgpa) ? ([["Graduation (bachelor's)", edu(s.graduation_year, s.graduation_cgpa, ' CGPA')]] as [string, string][]) : []),
        ['HSC (12th)', edu(s.hsc_year, s.hsc_percentage)],
        ['SSC (10th)', edu(s.ssc_year, s.ssc_percentage)],
      ],
    },
  ];

  return (
    <View style={styles.wrap} accessibilityLabel="Student details">
      {groups.map((g) => (
        <View key={g.title} style={styles.group}>
          <Text style={styles.groupTitle} accessibilityRole="header">
            {g.title}
          </Text>
          <View style={styles.grid}>
            {g.rows.map(([k, v]) => (
              <View key={k} style={styles.cell}>
                <Text style={styles.key}>{k}</Text>
                <Text style={[styles.val, v === NOT_PROVIDED && styles.valEmpty]} selectable>
                  {v}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ))}
      <View style={styles.group}>
        <Text style={styles.groupTitle} accessibilityRole="header">
          About
        </Text>
        <Text style={[styles.about, !has(s.about) && styles.valEmpty]} selectable>
          {has(s.about) ? s.about : NOT_PROVIDED}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: S.lg },
  group: { gap: S.sm },
  groupTitle: { fontSize: 15, fontWeight: '600', color: C.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: C.line, borderRadius: R.input, overflow: 'hidden' },
  cell: { flexGrow: 1, flexBasis: 160, minWidth: 140, paddingVertical: 10, paddingHorizontal: S.md, borderBottomWidth: 1, borderBottomColor: C.soft, gap: 2 },
  key: { fontSize: 12, color: C.muted },
  val: { fontSize: 15, fontWeight: '500', color: C.ink },
  valEmpty: { color: C.faint, fontWeight: '400' },
  about: { fontSize: 15, lineHeight: 22, color: C.ink },
});
