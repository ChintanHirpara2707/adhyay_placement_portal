import { useSafeNavigate } from '@/hooks/useSafeNavigate';
import { TopNavbar } from '@/components/TopNavbar';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { C } from '@/theme/design';
import { useRouter } from 'expo-router';
import { MotiView } from 'moti';
import { useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { NO_ROWS_MESSAGE, showAlert } from '@/lib/alert';
import { Card, HelperText, Switch, Text, TextInput } from 'react-native-paper';
import { Button } from '@/components/ui/AppButton';
import { z } from 'zod';
import { DateField } from '@/components/DateField';
import { BranchPicker } from '@/components/ui/BranchPicker';

/** Parses YYYY-MM-DD as the END of that local day (so the last day of registration stays open); null if not a real date. */
const parseDeadline = (v: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 23, 59, 59);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
};

const postJobSchema = z.object({
  title: z.string().trim().min(3, { message: 'Title must be at least 3 characters' }),
  description: z.string().trim().min(10, { message: 'Description must be at least 10 characters' }),
  ctc: z.coerce.number().positive({ message: 'CTC must be a positive number' }),
  min_cgpa: z.coerce.number().min(0).max(10, { message: 'Min CGPA must be between 0 and 10' }),
  eligible_branches: z.array(z.string()).min(1, { message: 'Select at least one eligible branch' }),
  backlog_allowed: z.boolean(),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format must be YYYY-MM-DD' })
    .refine((v) => parseDeadline(v) !== null, { message: 'Enter a real calendar date' })
    .refine((v) => { const d = parseDeadline(v); return d === null || d.getTime() > Date.now(); }, { message: 'Deadline must be in the future' }),
  total_rounds: z.coerce.number().int().min(1, { message: 'At least 1 round' }).max(10, { message: 'Max 10 rounds' }),
  round_names: z.array(z.string()),
  job_profiles: z.array(z.string()),
  stipend: z.string().trim().max(50).optional().default(''),
  bond_years: z.string().trim().max(50).optional().default(''),
  location: z.string().trim().max(255).optional().default(''),
  round_dates: z.array(z.string()).optional().default([]),
  // Optional minimum marks: blank = no requirement (saved as NULL, never 0).
  min_ssc_percentage: z.string().trim().optional().default(''),
  min_hsc_percentage: z.string().trim().optional().default(''),
  min_graduation_cgpa: z.string().trim().optional().default(''),
  min_last_sem_spi: z.string().trim().optional().default(''),
}).refine((v) => v.round_names.filter((s) => s.trim() !== '').length === v.total_rounds, {
  message: 'Name every round — one name per round',
  path: ['round_names'],
}).refine((v) => v.job_profiles.filter((s) => s.trim() !== '').length >= 1, {
  message: 'Add at least one role offered',
  path: ['job_profiles'],
}).refine((v) => (v.stipend ?? '').trim() === '' || (!Number.isNaN(Number(v.stipend)) && Number(v.stipend) > 0), {
  message: 'Stipend must be a positive number',
  path: ['stipend'],
}).refine((v) => (v.bond_years ?? '').trim() === '' || (!Number.isNaN(Number(v.bond_years)) && Number(v.bond_years) >= 0), {
  message: 'Bond years must be a number',
  path: ['bond_years'],
}).superRefine((v, ctx) => {
  const pct = (key: 'min_ssc_percentage' | 'min_hsc_percentage', label: string) => {
    const raw = (v[key] ?? '').trim();
    if (raw && !(/^\d{1,3}(\.\d{1,2})?$/.test(raw) && Number(raw) <= 100)) {
      ctx.addIssue({ code: 'custom', path: [key], message: `${label} must be a number from 0 to 100, or blank for no requirement` });
    }
  };
  pct('min_ssc_percentage', 'Minimum SSC %');
  pct('min_hsc_percentage', 'Minimum HSC %');
  const ten = (key: 'min_graduation_cgpa' | 'min_last_sem_spi', label: string) => {
    const raw = (v[key] ?? '').trim();
    if (raw && !(/^\d{1,2}(\.\d{1,2})?$/.test(raw) && Number(raw) <= 10)) {
      ctx.addIssue({ code: 'custom', path: [key], message: `${label} must be a number from 0 to 10, or blank for no requirement` });
    }
  };
  ten('min_graduation_cgpa', "Minimum bachelor's CGPA");
  ten('min_last_sem_spi', 'Minimum SPI');
});

/** Blank -> null (no requirement), otherwise the number. */
const optionalNumber = (v: string | undefined) => ((v ?? '').trim() === '' ? null : Number((v ?? '').trim()));

type PostJobFormData = z.infer<typeof postJobSchema>;

const postJobResolver = (data: PostJobFormData) => {
  const result = postJobSchema.safeParse(data);
  if (result.success) {
    return {
      values: result.data,
      errors: {},
    };
  }

  const errors: Record<string, { type: string; message: string }> = {};
  result.error.issues.forEach((err) => {
    const field = err.path[0] as string;
    errors[field] = {
      type: err.code,
      message: err.message,
    };
  });

  return {
    values: {},
    errors,
  };
};


export default function PostJobScreen() {
  const router = useRouter();
  const nav = useSafeNavigate();
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const { control, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<PostJobFormData>({
    resolver: postJobResolver,
    defaultValues: {
      title: '',
      description: '',
      ctc: 0,
      min_cgpa: 0,
      eligible_branches: [],
      backlog_allowed: false,
      deadline: '',
      total_rounds: 1,
      round_names: [''],
      job_profiles: [''],
      stipend: '',
      bond_years: '',
      location: '',
      round_dates: [''],
      min_ssc_percentage: '',
      min_hsc_percentage: '',
      min_graduation_cgpa: '',
      min_last_sem_spi: '',
    },
  });

  const watchedRounds = watch('total_rounds');
  const watchedDates = watch('round_dates');

  const setRounds = (n: number) => {
    const clamped = Math.min(10, Math.max(1, Math.floor(n) || 1));
    const current = watch('round_names') ?? [];
    const resized = Array.from({ length: clamped }, (_, i) => current[i] ?? '');
    setValue('round_names', resized, { shouldValidate: true });
    const currentDates = watch('round_dates') ?? [];
    setValue('round_dates', Array.from({ length: clamped }, (_, i) => currentDates[i] ?? ''), { shouldValidate: false });
    setValue('total_rounds', clamped, { shouldValidate: true });
  };

  const setRoundDate = (index: number, value: string) => {
    const currentDates = [...(watch('round_dates') ?? [])];
    currentDates[index] = value;
    setValue('round_dates', currentDates, { shouldValidate: false });
  };

  const onSubmit = async (data: PostJobFormData) => {
    // Ref guard: state updates are async, so two rapid taps could both get past `isSubmitting`.
    if (!user || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setLoading(true);

    try {
      const deadlineDate = parseDeadline(data.deadline);
      if (!deadlineDate) {
        showAlert('Validation Error', 'Please enter a valid date.');
        return;
      }

      // Only approved companies may publish drives.
      const { data: company, error: companyError } = await supabase
        .from('companies')
        .select('approved')
        .eq('id', user.id)
        .maybeSingle();
      if (companyError) {
        showAlert('Could not verify your company', companyError.message);
        return;
      }
      if (!company?.approved) {
        showAlert('Approval pending', 'Your company has not been approved by the placement cell yet, so you cannot publish a job.');
        return;
      }

      const roundNames = data.round_names.map((s) => s.trim()).filter(Boolean);
      const profiles = data.job_profiles.map((s) => s.trim()).filter(Boolean);
      const stipendVal = (data.stipend ?? '').trim() === '' ? null : Number(data.stipend);
      const bondVal = (data.bond_years ?? '').trim() === '' ? null : Number(data.bond_years);
      const locationVal = (data.location ?? '').trim() === '' ? null : data.location.trim();
      const roundDates = Array.from({ length: data.total_rounds }, (_, i) => ((data.round_dates ?? [])[i] ?? '').trim());

      const { data: created, error } = await supabase
        .from('job_postings')
        .insert({
          company_id: user.id,
          title: data.title,
          description: data.description,
          ctc: data.ctc,
          min_cgpa: data.min_cgpa,
          eligible_branches: data.eligible_branches,
          backlog_allowed: data.backlog_allowed,
          deadline: deadlineDate.toISOString(),
          status: 'open',
          total_rounds: data.total_rounds,
          round_names: roundNames,
          job_profiles: profiles,
          stipend: stipendVal,
          bond_years: bondVal,
          location: locationVal,
          round_dates: roundDates,
          min_ssc_percentage: optionalNumber(data.min_ssc_percentage),
          min_hsc_percentage: optionalNumber(data.min_hsc_percentage),
          min_graduation_cgpa: optionalNumber(data.min_graduation_cgpa),
          min_last_sem_spi: optionalNumber(data.min_last_sem_spi),
        })
        .select('id');

      if (error) {
        showAlert('Database Error', 'Failed to publish job: ' + error.message);
        return;
      }
      if (!created || created.length === 0) {
        showAlert('Job not saved', NO_ROWS_MESSAGE);
        return;
      }

      // The tab navigator keeps this screen mounted, so clear the form or a stale copy could be published twice.
      reset();
      nav.replace('/(company)/my-jobs' as any);
    } catch (e: any) {
      showAlert('Unexpected Error', e.message || 'Something went wrong.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
      setLoading(false);
    }
  };

  const onInvalid = () => showAlert('Check the form', 'Some fields need attention. Fix the highlighted fields and publish again.');

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <TopNavbar title="Post Job" subtitle="Create opening" />
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={styles.heading}>Post a job</Text>
          <Text style={styles.subheading}>Describe the role, who can apply and how you will hire.</Text>
        </View>
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <Controller
              control={control}
              name="title"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Job Title</Text>
                  <TextInput
                    mode="outlined"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={!!errors.title}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.title && (
                    <HelperText type="error" visible={!!errors.title} style={styles.errorText}>
                      {errors.title.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Controller
              control={control}
              name="description"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Job Description</Text>
                  <TextInput
                    mode="outlined"
                    multiline
                    numberOfLines={4}
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={!!errors.description}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.description && (
                    <HelperText type="error" visible={!!errors.description} style={styles.errorText}>
                      {errors.description.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Controller
              control={control}
              name="ctc"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>CTC (in LPA)</Text>
                  <TextInput
                    mode="outlined"
                    keyboardType="numeric"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value === 0 ? '' : value.toString()}
                    error={!!errors.ctc}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.ctc && (
                    <HelperText type="error" visible={!!errors.ctc} style={styles.errorText}>
                      {errors.ctc.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Controller
              control={control}
              name="deadline"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <DateField
                    label="Application deadline"
                    value={value}
                    onChange={onChange}
                    error={errors.deadline?.message}
                  />
                </View>
              )}
            />

            <View style={styles.checkboxSection}>
              <Text style={styles.checkboxSectionTitle}>Eligibility</Text>
              <Text style={styles.criteriaHint}>Leave blank for no requirement. Students who do not meet a set value cannot register.</Text>
            <Controller
              control={control}
              name="min_cgpa"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Minimum CGPA</Text>
                  <TextInput
                    mode="outlined"
                    keyboardType="numeric"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value === 0 ? '' : value.toString()}
                    error={!!errors.min_cgpa}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.min_cgpa && (
                    <HelperText type="error" visible={!!errors.min_cgpa} style={styles.errorText}>
                      {errors.min_cgpa.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

              <View style={styles.criteriaGrid}>
                <Controller
                  control={control}
                  name="min_ssc_percentage"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View style={styles.criteriaCol}>
                      <Text style={styles.inputLabel}>Minimum SSC %</Text>
                      <TextInput
                        mode="outlined"
                        keyboardType="decimal-pad"
                        placeholder="e.g. 60"
                        onBlur={onBlur}
                        onChangeText={onChange}
                        value={value ?? ''}
                        error={!!errors.min_ssc_percentage}
                        style={styles.input}
                        outlineColor={C.line}
                        activeOutlineColor={C.accent}
                        outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        accessibilityLabel="Minimum SSC %"
                      />
                      {errors.min_ssc_percentage && (
                        <HelperText type="error" visible style={styles.errorText}>
                          {errors.min_ssc_percentage.message}
                        </HelperText>
                      )}
                    </View>
                  )}
                />
                <Controller
                  control={control}
                  name="min_hsc_percentage"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View style={styles.criteriaCol}>
                      <Text style={styles.inputLabel}>Minimum HSC %</Text>
                      <TextInput
                        mode="outlined"
                        keyboardType="decimal-pad"
                        placeholder="e.g. 60"
                        onBlur={onBlur}
                        onChangeText={onChange}
                        value={value ?? ''}
                        error={!!errors.min_hsc_percentage}
                        style={styles.input}
                        outlineColor={C.line}
                        activeOutlineColor={C.accent}
                        outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        accessibilityLabel="Minimum HSC %"
                      />
                      {errors.min_hsc_percentage && (
                        <HelperText type="error" visible style={styles.errorText}>
                          {errors.min_hsc_percentage.message}
                        </HelperText>
                      )}
                    </View>
                  )}
                />
                <Controller
                  control={control}
                  name="min_graduation_cgpa"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View style={styles.criteriaCol}>
                      <Text style={styles.inputLabel}>Minimum bachelor's CGPA</Text>
                      <TextInput
                        mode="outlined"
                        keyboardType="decimal-pad"
                        placeholder="e.g. 6.5"
                        onBlur={onBlur}
                        onChangeText={onChange}
                        value={value ?? ''}
                        error={!!errors.min_graduation_cgpa}
                        style={styles.input}
                        outlineColor={C.line}
                        activeOutlineColor={C.accent}
                        outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        accessibilityLabel="Minimum bachelor's CGPA"
                      />
                      {errors.min_graduation_cgpa && (
                        <HelperText type="error" visible style={styles.errorText}>
                          {errors.min_graduation_cgpa.message}
                        </HelperText>
                      )}
                    </View>
                  )}
                />
                <Controller
                  control={control}
                  name="min_last_sem_spi"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View style={styles.criteriaCol}>
                      <Text style={styles.inputLabel}>Minimum last-semester SPI</Text>
                      <TextInput
                        mode="outlined"
                        keyboardType="decimal-pad"
                        placeholder="e.g. 6.5"
                        onBlur={onBlur}
                        onChangeText={onChange}
                        value={value ?? ''}
                        error={!!errors.min_last_sem_spi}
                        style={styles.input}
                        outlineColor={C.line}
                        activeOutlineColor={C.accent}
                        outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        accessibilityLabel="Minimum last-semester SPI"
                      />
                      {errors.min_last_sem_spi && (
                        <HelperText type="error" visible style={styles.errorText}>
                          {errors.min_last_sem_spi.message}
                        </HelperText>
                      )}
                    </View>
                  )}
                />
              </View>
              <Text style={styles.criteriaHint}>Bachelor's CGPA applies only to postgraduate students (MCA, MSc.IT, MSc.CS); undergraduates cannot meet it.</Text>
            </View>

            <View style={styles.switchContainer}>
              <Text style={styles.switchLabel}>Backlogs Allowed</Text>
              <Controller
                control={control}
                name="backlog_allowed"
                render={({ field: { onChange, value } }) => (
                  <Switch
                    value={value}
                    onValueChange={onChange}
                    color={C.accent}
                  />
                )}
              />
            </View>

            <View style={styles.checkboxSection}>
              <Text style={styles.checkboxSectionTitle}>
                Eligible Branches
              </Text>
              <Controller
                control={control}
                name="eligible_branches"
                render={({ field: { onChange, value } }) => (
                  <BranchPicker value={value} onChange={onChange} error={errors.eligible_branches?.message} />
                )}
              />
            </View>

            <View style={styles.checkboxSection}>
              <Text style={styles.checkboxSectionTitle}>
                Interview Rounds
              </Text>
              <View style={styles.stepperRow}>
                <Text style={styles.switchLabel}>How many rounds?</Text>
                <View style={styles.stepper}>
                  <Button mode="outlined" compact accessibilityLabel="Fewer rounds" onPress={() => setRounds((watchedRounds || 1) - 1)} style={styles.stepBtn}>
                    −
                  </Button>
                  <Text style={styles.stepValue}>{watchedRounds}</Text>
                  <Button mode="outlined" compact accessibilityLabel="More rounds" onPress={() => setRounds((watchedRounds || 1) + 1)} style={styles.stepBtn}>
                    +
                  </Button>
                </View>
              </View>
              <Controller
                control={control}
                name="round_names"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.roundList}>
                    {(value ?? []).slice(0, watchedRounds || 1).map((name, i) => (
                      <View key={i} style={styles.inputContainer}>
                        <Text style={styles.inputLabel}>Round {i + 1} name</Text>
                        <TextInput
                          mode="outlined"
                          placeholder={['Aptitude Test', 'Technical Interview', 'HR Round'][i] ?? `Round ${i + 1}`}
                          onChangeText={(t) => {
                            const next = [...(value ?? [])];
                            next[i] = t;
                            onChange(next);
                          }}
                          value={name}
                          error={!!errors.round_names}
                          style={styles.input}
                          outlineColor={C.line}
                          activeOutlineColor={C.accent}
                          outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        />
                        <View style={{ marginTop: 8 }}>
                          <DateField
                            label={`Round ${i + 1} date`}
                            optional
                            value={(watchedDates ?? [])[i] ?? ''}
                            onChange={(v) => setRoundDate(i, v)}
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              />
              {(errors.round_names as any) && (
                <HelperText type="error" visible={!!errors.round_names} style={styles.errorText}>
                  {(errors.round_names as any).message}
                </HelperText>
              )}
              {errors.total_rounds && (
                <HelperText type="error" visible={!!errors.total_rounds} style={styles.errorText}>
                  {errors.total_rounds.message}
                </HelperText>
              )}
            </View>

            <View style={styles.checkboxSection}>
              <Text style={styles.checkboxSectionTitle}>
                Job Profiles Offered
              </Text>
              <Controller
                control={control}
                name="job_profiles"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.roundList}>
                    {(value ?? []).map((role, i) => (
                      <View key={i} style={styles.profileRow}>
                        <TextInput
                          mode="outlined"
                          placeholder={['Software Developer', 'Quality Engineer'][i] ?? `Role ${i + 1}`}
                          onChangeText={(t) => {
                            const next = [...(value ?? [])];
                            next[i] = t;
                            onChange(next);
                          }}
                          value={role}
                          error={!!errors.job_profiles}
                          style={[styles.input, styles.profileInput]}
                          outlineColor={C.line}
                          activeOutlineColor={C.accent}
                          outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                        />
                        {(value ?? []).length > 1 ? (
                          <Button
                            mode="outlined"
                            compact
                            icon="close"
                            accessibilityLabel={`Remove role ${i + 1}`}
                            onPress={() => onChange((value ?? []).filter((_, j) => j !== i))}
                            style={styles.stepBtn}
                          >
                            {''}
                          </Button>
                        ) : null}
                      </View>
                    ))}
                    <Button mode="outlined" icon="plus" onPress={() => onChange([...(value ?? []), ''])} style={styles.addRoleBtn}>
                      Add Role
                    </Button>
                  </View>
                )}
              />
              {(errors.job_profiles as any) && (
                <HelperText type="error" visible={!!errors.job_profiles} style={styles.errorText}>
                  {(errors.job_profiles as any).message}
                </HelperText>
              )}
            </View>

            <Controller
              control={control}
              name="stipend"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Monthly Stipend (if internship, optional)</Text>
                  <TextInput
                    mode="outlined"
                    keyboardType="numeric"
                    placeholder="e.g. 25000"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={!!errors.stipend}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.stipend && (
                    <HelperText type="error" visible={!!errors.stipend} style={styles.errorText}>
                      {errors.stipend.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Controller
              control={control}
              name="bond_years"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Service Bond (years, optional)</Text>
                  <TextInput
                    mode="outlined"
                    keyboardType="numeric"
                    placeholder="e.g. 2"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={!!errors.bond_years}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.bond_years && (
                    <HelperText type="error" visible={!!errors.bond_years} style={styles.errorText}>
                      {errors.bond_years.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Controller
              control={control}
              name="location"
              render={({ field: { onChange, onBlur, value } }) => (
                <View style={styles.inputContainer}>
                  <Text style={styles.inputLabel}>Job Location</Text>
                  <TextInput
                    mode="outlined"
                    placeholder="e.g. Bengaluru"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                    error={!!errors.location}
                    style={styles.input}
                    outlineColor={C.line}
                    activeOutlineColor={C.accent}
                    outlineStyle={{ borderRadius: 10, borderWidth: 1 }}
                  />
                  {errors.location && (
                    <HelperText type="error" visible={!!errors.location} style={styles.errorText}>
                      {errors.location.message}
                    </HelperText>
                  )}
                </View>
              )}
            />

            <Button
              mode="contained"
              loading={loading || isSubmitting}
              disabled={loading || isSubmitting}
              onPress={() => handleSubmit(onSubmit, onInvalid)()}
              style={styles.button}
              contentStyle={styles.buttonContent}
              buttonColor={C.accent}
              textColor={C.onAccent}
            >
              Publish Job Posting
            </Button>
          </Card.Content>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  criteriaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  criteriaCol: { flexGrow: 1, flexBasis: 160, minWidth: 140 },
  criteriaHint: { fontSize: 13, lineHeight: 18, color: C.muted, marginBottom: 8 },
  container: {
    flex: 1,
    backgroundColor: C.paper,
  },
  scrollContainer: {
    padding: 16,
    paddingBottom: 40,
    gap: 12,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  heading: { fontSize: 26, fontWeight: '700', color: C.ink, letterSpacing: -0.5 },
  subheading: { fontSize: 15, color: C.muted, marginTop: 2 },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardContent: {
    gap: 8,
    padding: 20,
  },
  inputContainer: {
    marginBottom: 4,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
    marginBottom: 6,
  },
  input: {
    backgroundColor: C.card,
    fontSize: 16,
  },
  errorText: {
    color: C.danger,
    fontSize: 12,
    marginTop: 2,
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  switchLabel: {
    fontSize: 15,
    color: C.ink,
    fontWeight: '600',
  },
  checkboxSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: C.line,
    gap: 4,
  },
  checkboxSectionTitle: {
    fontWeight: '600',
    fontSize: 16,
    letterSpacing: -0.2,
    color: C.ink,
    marginBottom: 4,
  },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    borderRadius: 10,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    borderColor: C.line,
  },
  stepValue: {
    fontSize: 18,
    fontWeight: '700',
    color: C.ink,
    minWidth: 28,
    textAlign: 'center',
  },
  roundList: {
    gap: 4,
    marginTop: 4,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  profileInput: {
    flex: 1,
  },
  addRoleBtn: {
    borderRadius: 10,
    borderColor: C.line,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  button: {
    marginTop: 24,
    borderRadius: 10,
  },
  buttonContent: { minHeight: 48 },
});
