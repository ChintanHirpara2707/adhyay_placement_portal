import { TopNavbar } from "@/components/TopNavbar";
import { getInitials } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/store/authStore";
import { C, R, S, TOUCH } from "@/theme/design";
import React, { useEffect, useRef, useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import { openResume, uploadResume, validatePdf } from "@/lib/resume";
import { downloadCv } from "@/lib/cv";
import { Control, Controller, FieldErrors, useForm } from "react-hook-form";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { NO_ROWS_MESSAGE, showAlert } from "@/lib/alert";
import { useLoadState } from "@/hooks/useLoadState";
import { useScreenReady } from "@/hooks/useScreenReady";
import { FormSkeleton } from "@/components/loading/FormSkeleton";
import { LoadError } from "@/components/loading/LoadError";
import { BRANCH_GROUPS, isPostgraduate } from "@/constants/branches";
import { Card, Chip, HelperText, ProgressBar, Text, TextInput } from "react-native-paper";
import { Button } from "@/components/ui/AppButton";
import { SelectSheet } from "@/components/ui/SelectSheet";
import { DateField } from "@/components/DateField";
import { describeMissing, profileCompletion } from "@/lib/profileCompleteness";
import { z } from "zod";

/* ----------------------------------------------------------------------------------------------
 * Form model: every field is a string while editing; converted to numbers / null on save.
 * Mobile, current backlogs, CGPA and branch reuse the existing students columns.
 * ---------------------------------------------------------------------------------------------- */
const GENDERS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
] as const;
const SEMESTERS = Array.from({ length: 10 }, (_, i) => String(i + 1));
const THIS_YEAR = new Date().getFullYear();
const BATCH_YEARS = Array.from({ length: 11 }, (_, i) => String(THIS_YEAR - 3 + i));

const blank = (v: string) => v.trim() === "";
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const TEN_SCALE = /^\d{1,2}(\.\d{1,2})?$/;
const YEAR = /^\d{4}$/;

/** "+91 98765 43210" / "98765-43210" -> "9876543210"; null when it is not a 10-digit Indian mobile. */
function normalizeMobile(raw: string): string | null {
  let d = raw.replace(/[\s-]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

const optionalPercent = (label: string) =>
  z.string().refine((v) => blank(v) || (PERCENT.test(v.trim()) && Number(v) <= 100), {
    message: `${label} must be a number from 0 to 100 (up to 2 decimals)`,
  });
const optionalYear = (label: string) =>
  z.string().refine((v) => blank(v) || (YEAR.test(v.trim()) && Number(v) >= 1990 && Number(v) <= 2100), {
    message: `${label} must be a 4-digit year between 1990 and 2100`,
  });
const optionalCount = (label: string) =>
  z.string().refine((v) => blank(v) || (/^\d{1,2}$/.test(v.trim())), { message: `${label} must be a whole number (0 or more)` });

const ageOn = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
};

const profileSchema = z
  .object({
    full_name: z.string().trim().min(2, { message: "Enter your full name (at least 2 letters)" }),
    enrollment_number: z
      .string()
      .refine((v) => blank(v) || /^[A-Za-z0-9-]{4,20}$/.test(v.trim()), {
        message: "Use 4 to 20 letters, numbers or hyphens (no spaces)",
      }),
    phone: z.string().refine((v) => normalizeMobile(v) !== null, { message: "Enter a 10-digit Indian mobile number (you can start with +91)" }),
    gender: z.string(),
    date_of_birth: z.string().refine(
      (v) => blank(v) || (/^\d{4}-\d{2}-\d{2}$/.test(v) && ageOn(v) >= 16 && ageOn(v) <= 60),
      { message: "Date of birth must be a past date (age 16 to 60)" },
    ),
    graduation_year: optionalYear("Graduation year"),
    graduation_cgpa: z.string().refine((v) => blank(v) || (TEN_SCALE.test(v.trim()) && Number(v) <= 10), {
      message: "Bachelor's CGPA must be a number from 0 to 10 (up to 2 decimals)",
    }),
    ssc_year: optionalYear("SSC year"),
    ssc_percentage: optionalPercent("SSC percentage"),
    hsc_year: optionalYear("HSC year"),
    hsc_percentage: optionalPercent("HSC percentage"),
    branch: z.string().trim().min(1, { message: "Choose your degree / department" }),
    batch_year: optionalYear("Batch"),
    semester: z.string(),
    backlog_count: optionalCount("Current backlogs"),
    past_backlogs: optionalCount("Past backlogs"),
    cgpa: z.string().refine((v) => TEN_SCALE.test(v.trim()) && Number(v) > 0 && Number(v) <= 10, {
      message: "Enter your CGPA, a number above 0 and up to 10",
    }),
    last_sem_spi: z.string().refine((v) => blank(v) || (TEN_SCALE.test(v.trim()) && Number(v) <= 10), {
      message: "SPI must be a number from 0 to 10 (up to 2 decimals)",
    }),
    address: z.string().max(500, { message: "Keep the address under 500 characters" }),
    about: z.string().max(1000, { message: "Keep this under 1000 characters" }),
  })
  .superRefine((v, ctx) => {
    if (!blank(v.ssc_year) && !blank(v.hsc_year) && Number(v.hsc_year) < Number(v.ssc_year)) {
      ctx.addIssue({ code: "custom", path: ["hsc_year"], message: "HSC year cannot be before your SSC year" });
    }
  });

type ProfileForm = z.infer<typeof profileSchema>;

const profileResolver = (data: ProfileForm) => {
  const result = profileSchema.safeParse(data);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, { type: string; message: string }> = {};
  result.error.issues.forEach((err) => {
    const key = String(err.path[0]);
    if (!errors[key]) errors[key] = { type: err.code, message: err.message };
  });
  return { values: {}, errors };
};

const EMPTY: ProfileForm = {
  full_name: "", enrollment_number: "", phone: "", gender: "", date_of_birth: "",
  graduation_year: "", graduation_cgpa: "", ssc_year: "", ssc_percentage: "", hsc_year: "", hsc_percentage: "",
  branch: "", batch_year: "", semester: "", backlog_count: "", past_backlogs: "", cgpa: "", last_sem_spi: "",
  address: "", about: "",
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const numOrNull = (v: string) => (blank(v) ? null : Number(v.trim()));

/* ----------------------------------------------------------------------------------------------
 * Small field helpers (Paper outlined input + inline error), so every field looks the same.
 * ---------------------------------------------------------------------------------------------- */
const Field: React.FC<{
  control: Control<ProfileForm>;
  errors: FieldErrors<ProfileForm>;
  name: keyof ProfileForm;
  label: string;
  placeholder?: string;
  keyboardType?: "default" | "decimal-pad" | "number-pad" | "phone-pad";
  multiline?: boolean;
  maxLength?: number;
  hint?: string;
  autoCapitalize?: "none" | "characters" | "words" | "sentences";
  counter?: number;
}> = ({ control, errors, name, label, placeholder, keyboardType = "default", multiline, maxLength, hint, autoCapitalize, counter }) => (
  <Controller
    control={control}
    name={name}
    render={({ field: { onChange, onBlur, value } }) => (
      <View style={styles.field}>
        <Text style={styles.label}>{label}</Text>
        <TextInput
          mode="outlined"
          placeholder={placeholder}
          keyboardType={keyboardType}
          onBlur={onBlur}
          onChangeText={onChange}
          value={value}
          multiline={multiline}
          numberOfLines={multiline ? 4 : 1}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          error={!!errors[name]}
          style={[styles.input, multiline && styles.inputMultiline]}
          outlineColor={C.line}
          activeOutlineColor={C.accent}
          accessibilityLabel={label}
        />
        {errors[name] ? (
          <HelperText type="error" visible style={styles.helper}>
            {errors[name]?.message as string}
          </HelperText>
        ) : hint || counter !== undefined ? (
          <View style={styles.hintRow}>
            <Text style={styles.hint}>{hint ?? ""}</Text>
            {counter !== undefined ? <Text style={styles.hint}>{`${value.length}/${counter}`}</Text> : null}
          </View>
        ) : null}
      </View>
    )}
  />
);

/** Single-choice chip row (gender, semester). 44 px touch targets. */
const ChoiceChips: React.FC<{ label: string; options: readonly { value: string; label: string }[]; value: string; onChange: (v: string) => void; error?: string }> = ({
  label,
  options,
  value,
  onChange,
  error,
}) => (
  <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.choiceRow} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(selected ? "" : o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={o.label}
            style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && { opacity: 0.85 }]}
          >
            <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
    {error ? <HelperText type="error" visible style={styles.helper}>{error}</HelperText> : null}
  </View>
);

const SectionTitle: React.FC<{ title: string; subtitle?: string }> = ({ title, subtitle }) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionTitle} accessibilityRole="header">
      {title}
    </Text>
    {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
  </View>
);

/* ---------------------------------------------------------------------------------------------- */

export default function StudentProfileScreen() {
  const { user } = useAuthStore();
  const { loading: fetching, error: loadError, begin, succeed, fail, end } = useLoadState("your profile");
  useScreenReady(!fetching);
  const [saving, setSaving] = useState(false);
  const [savedResumeUrl, setSavedResumeUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [downloadingCv, setDownloadingCv] = useState(false);
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsDirty, setSkillsDirty] = useState(false);
  const [skillInput, setSkillInput] = useState("");
  const [addressAvailable, setAddressAvailable] = useState(true);

  const {
    control,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileForm>({ resolver: profileResolver, defaultValues: EMPTY });
  const v = watch();
  const pg = isPostgraduate(v.branch);

  const fetchExistingProfile = async () => {
    if (!user) return;
    begin();
    try {
      const { data, error } = await supabase.from("students").select("*").eq("id", user.id).maybeSingle();
      if (error) throw error;
      // Address lives in student_private (only the student and the admin can read it).
      let address = "";
      const priv = await supabase.from("student_private").select("address").eq("student_id", user.id).maybeSingle();
      if (priv.error) {
        // Table not created yet (20-student-profile-columns.sql not run): keep the rest of the profile usable.
        setAddressAvailable(false);
        if (__DEV__) console.warn("[profile] student_private unavailable:", priv.error.message);
      } else {
        setAddressAvailable(true);
        address = priv.data?.address ?? "";
      }
      if (data) {
        reset({
          full_name: str(data.full_name),
          enrollment_number: str(data.enrollment_number),
          phone: str(data.phone),
          gender: str(data.gender),
          date_of_birth: str(data.date_of_birth),
          graduation_year: str(data.graduation_year),
          graduation_cgpa: str(data.graduation_cgpa),
          ssc_year: str(data.ssc_year),
          ssc_percentage: str(data.ssc_percentage),
          hsc_year: str(data.hsc_year),
          hsc_percentage: str(data.hsc_percentage),
          branch: str(data.branch),
          batch_year: str(data.batch_year),
          semester: str(data.semester),
          backlog_count: str(data.backlog_count),
          past_backlogs: str(data.past_backlogs),
          cgpa: data.cgpa ? str(data.cgpa) : "",
          last_sem_spi: str(data.last_sem_spi),
          address,
          about: str(data.about),
        });
        setSkills(Array.isArray(data.skills) ? data.skills : []);
        setSkillsDirty(false);
        setSavedResumeUrl(data.resume_url ?? null);
      }
      succeed();
    } catch (e: any) {
      fail(e);
    } finally {
      end();
    }
  };

  useEffect(() => {
    fetchExistingProfile();
  }, [user]);

  const completion = profileCompletion({
    ...v,
    cgpa: v.cgpa,
    skills,
    resume_url: savedResumeUrl,
  });

  const addSkill = (raw: string) => {
    const bits = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (bits.length === 0) return;
    setSkills((prev) => [...prev, ...bits.filter((b) => !prev.includes(b))].slice(0, 20));
    setSkillsDirty(true);
    setSkillInput("");
  };

  const removeSkill = (s: string) => {
    setSkills((prev) => prev.filter((x) => x !== s));
    setSkillsDirty(true);
  };

  const handleSave = async (form: ProfileForm) => {
    if (!user) return;
    setSaving(true);
    try {
      const postgrad = isPostgraduate(form.branch);
      // resume_url is managed by the PDF upload below, so it is deliberately not part of this update.
      const { data, error } = await supabase
        .from("students")
        .update({
          full_name: form.full_name.trim(),
          enrollment_number: blank(form.enrollment_number) ? null : form.enrollment_number.trim(),
          phone: normalizeMobile(form.phone),
          gender: form.gender || null,
          date_of_birth: form.date_of_birth || null,
          // Graduation applies only to postgraduate degrees; cleared otherwise so it never counts for an undergraduate.
          graduation_year: postgrad ? numOrNull(form.graduation_year) : null,
          graduation_cgpa: postgrad ? numOrNull(form.graduation_cgpa) : null,
          ssc_year: numOrNull(form.ssc_year),
          ssc_percentage: numOrNull(form.ssc_percentage),
          hsc_year: numOrNull(form.hsc_year),
          hsc_percentage: numOrNull(form.hsc_percentage),
          branch: form.branch,
          batch_year: numOrNull(form.batch_year),
          semester: numOrNull(form.semester),
          backlog_count: numOrNull(form.backlog_count),
          past_backlogs: numOrNull(form.past_backlogs),
          cgpa: Number(form.cgpa),
          last_sem_spi: numOrNull(form.last_sem_spi),
          about: blank(form.about) ? null : form.about.trim(),
          skills,
        })
        .eq("id", user.id)
        .select("id");
      if (error || !data || data.length === 0) {
        const duplicate = error?.code === "23505" && /enrollment/i.test(error.message);
        showAlert(
          duplicate ? "Enrollment number already used" : "Profile not saved",
          duplicate ? "Another student already saved this enrollment number. Check it and try again, or ask the placement cell." : error?.message ?? NO_ROWS_MESSAGE,
        );
        return;
      }
      if (addressAvailable) {
        const addr = await supabase
          .from("student_private")
          .upsert({ student_id: user.id, address: blank(form.address) ? null : form.address.trim() }, { onConflict: "student_id" })
          .select("student_id");
        if (addr.error || !addr.data || addr.data.length === 0) {
          showAlert("Address not saved", `The rest of your profile was saved. ${addr.error?.message ?? NO_ROWS_MESSAGE}`);
          await fetchExistingProfile();
          return;
        }
      }
      setSkillsDirty(false);
      await fetchExistingProfile();
      showAlert("Profile saved", completion.missing.length ? "Fill in the remaining fields to register for drives." : "Your profile is complete.");
    } catch (e: any) {
      showAlert("Profile not saved", e?.message || "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handlePickResume = async () => {
    if (!user || uploadingRef.current) return;
    uploadingRef.current = true;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true, multiple: false });
      if (picked.canceled || !picked.assets?.[0]) return;
      const file = picked.assets[0];
      validatePdf({ uri: file.uri, name: file.name, size: file.size, mimeType: file.mimeType });
      setUploading(true);
      const path = await uploadResume(user.id, { uri: file.uri, name: file.name, size: file.size, mimeType: file.mimeType });
      const { data, error } = await supabase.from("students").update({ resume_url: path }).eq("id", user.id).select("id");
      if (error || !data || data.length === 0) {
        showAlert("Resume not saved", error?.message ?? NO_ROWS_MESSAGE);
        return;
      }
      setSavedResumeUrl(path);
      showAlert("Resume uploaded", "Recruiters can now open your PDF resume.");
    } catch (e: any) {
      showAlert("Upload failed", e?.message || "Could not upload the resume.");
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  const handleViewResume = async () => {
    try {
      await openResume(savedResumeUrl);
    } catch (e: any) {
      showAlert("Could not open resume", e?.message || "Try again.");
    }
  };

  const handleDownloadCv = async () => {
    if (downloadingCv) return;
    if (!v.full_name?.trim()) {
      showAlert("Add your name first", "Fill in your name and details, then download your CV.");
      return;
    }
    setDownloadingCv(true);
    try {
      await downloadCv({
        full_name: v.full_name.trim(),
        email: user?.email,
        phone: normalizeMobile(v.phone) ?? v.phone,
        branch: v.branch,
        cgpa: v.cgpa || null,
        backlog_count: blank(v.backlog_count) ? null : Number(v.backlog_count),
        skills,
        batch_year: v.batch_year,
        semester: v.semester,
        last_sem_spi: v.last_sem_spi,
        graduation_year: pg ? v.graduation_year : null,
        graduation_cgpa: pg ? v.graduation_cgpa : null,
        hsc_year: v.hsc_year,
        hsc_percentage: v.hsc_percentage,
        ssc_year: v.ssc_year,
        ssc_percentage: v.ssc_percentage,
        about: v.about,
      });
    } catch (e: any) {
      showAlert("Could not create CV", e?.message || "Something went wrong.");
    } finally {
      setDownloadingCv(false);
    }
  };

  const canSave = isDirty || skillsDirty;

  if (fetching || loadError) {
    return (
      <View style={styles.container}>
        <TopNavbar title="Candidate Profile" subtitle="Campus Placement & Drive Record" />
        <ScrollView contentContainerStyle={styles.body}>
          {fetching ? <FormSkeleton withHeader cards={4} fields={3} /> : <LoadError message={loadError} onRetry={fetchExistingProfile} />}
        </ScrollView>
      </View>
    );
  }

  const today = new Date();
  const dobMin = new Date(today.getFullYear() - 60, today.getMonth(), today.getDate());
  const dobMax = new Date(today.getFullYear() - 16, today.getMonth(), today.getDate());

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.container}>
      <TopNavbar title="Candidate Profile" subtitle="Campus Placement & Drive Record" />

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Summary + completion */}
        <Card style={styles.heroCard} elevation={0}>
          <Card.Content style={styles.heroCardContent}>
            <View style={styles.heroTopRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{getInitials(v.full_name, user?.email)}</Text>
              </View>
              <View style={styles.heroInfo}>
                <Text style={styles.avatarName} numberOfLines={1}>
                  {v.full_name || "Your name"}
                </Text>
                <Text style={styles.avatarEmail} numberOfLines={1}>
                  {[v.branch, v.enrollment_number].filter(Boolean).join(", ") || "Add your degree and enrollment number"}
                </Text>
              </View>
            </View>
            <View style={styles.meterContainer}>
              <View style={styles.completeRow}>
                <Text style={styles.completeLabel}>Profile completion</Text>
                <Text style={styles.completePercent}>{completion.percent}%</Text>
              </View>
              <ProgressBar progress={completion.percent / 100} color={completion.missing.length ? C.accent : C.success} style={styles.bar} />
              <Text style={[styles.meterNote, !completion.missing.length && { color: C.success }]}>
                {completion.missing.length
                  ? `To register for drives, add: ${describeMissing(completion.missing, 4)}.`
                  : "Complete. You can register for drives you are eligible for."}
              </Text>
            </View>
          </Card.Content>
        </Card>

        {/* 1. Basic information */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Basic information" />
            <Field control={control} errors={errors} name="full_name" label="Full name" placeholder="e.g. Aarav Patel" autoCapitalize="words" />
            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="enrollment_number" label="Enrollment number" placeholder="e.g. 22004500210066" autoCapitalize="characters" maxLength={20} />
              </View>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="phone" label="Mobile number" placeholder="e.g. 98765 43210" keyboardType="phone-pad" maxLength={16} />
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Email address</Text>
              <View style={styles.readOnly} accessible accessibilityLabel={`Email address ${user?.email ?? ""}, from your login, cannot be changed here`}>
                <Text style={styles.readOnlyText} numberOfLines={1}>
                  {user?.email ?? ""}
                </Text>
              </View>
              <Text style={styles.hint}>From your login. Recruiters you apply to see this address.</Text>
            </View>
            <Controller
              control={control}
              name="gender"
              render={({ field: { onChange, value } }) => <ChoiceChips label="Gender" options={GENDERS} value={value} onChange={onChange} error={errors.gender?.message} />}
            />
            <Controller
              control={control}
              name="date_of_birth"
              render={({ field: { onChange, value } }) => (
                <DateField label="Date of birth" value={value} onChange={onChange} minimumDate={dobMin} maximumDate={dobMax} error={errors.date_of_birth?.message} placeholder="Select your date of birth" />
              )}
            />
          </Card.Content>
        </Card>

        {/* 2. Past education */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Past education" subtitle="Year of passing with your bachelor's CGPA, HSC and SSC percentage." />
            <View style={styles.eduBlock}>
              <Text style={styles.eduTitle}>Graduation</Text>
              {pg ? (
                <View style={styles.twoColRow}>
                  <View style={styles.halfCol}>
                    <Field control={control} errors={errors} name="graduation_year" label="Year" placeholder="e.g. 2025" keyboardType="number-pad" maxLength={4} />
                  </View>
                  <View style={styles.halfCol}>
                    <Field control={control} errors={errors} name="graduation_cgpa" label="Bachelor's CGPA (out of 10)" placeholder="e.g. 7.85" keyboardType="decimal-pad" maxLength={5} />
                  </View>
                </View>
              ) : (
                <Text style={styles.eduNote}>Only for postgraduate students (MCA, MSc.IT, MSc.CS). {v.branch ? "Not needed for your degree." : "Choose your degree below first."}</Text>
              )}
            </View>
            <View style={styles.eduBlock}>
              <Text style={styles.eduTitle}>HSC (12th)</Text>
              <View style={styles.twoColRow}>
                <View style={styles.halfCol}>
                  <Field control={control} errors={errors} name="hsc_year" label="Year" placeholder="e.g. 2022" keyboardType="number-pad" maxLength={4} />
                </View>
                <View style={styles.halfCol}>
                  <Field control={control} errors={errors} name="hsc_percentage" label="Percentage" placeholder="e.g. 81.20" keyboardType="decimal-pad" maxLength={6} />
                </View>
              </View>
            </View>
            <View style={styles.eduBlock}>
              <Text style={styles.eduTitle}>SSC (10th)</Text>
              <View style={styles.twoColRow}>
                <View style={styles.halfCol}>
                  <Field control={control} errors={errors} name="ssc_year" label="Year" placeholder="e.g. 2020" keyboardType="number-pad" maxLength={4} />
                </View>
                <View style={styles.halfCol}>
                  <Field control={control} errors={errors} name="ssc_percentage" label="Percentage" placeholder="e.g. 88.00" keyboardType="decimal-pad" maxLength={6} />
                </View>
              </View>
            </View>
          </Card.Content>
        </Card>

        {/* 3. Pursuing degree */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Pursuing degree" subtitle="Companies use these to decide who can register." />
            <Controller
              control={control}
              name="branch"
              render={({ field: { onChange, value } }) => (
                <SelectSheet label="Degree / Department" title="Choose your degree" value={value} onChange={onChange} groups={BRANCH_GROUPS} placeholder="Choose your degree" error={errors.branch?.message} searchable />
              )}
            />
            <Controller
              control={control}
              name="batch_year"
              render={({ field: { onChange, value } }) => (
                <SelectSheet
                  label="Batch (passing-out year)"
                  title="Year you finish the degree"
                  value={value}
                  onChange={onChange}
                  groups={[{ items: BATCH_YEARS }]}
                  placeholder="Choose a year"
                  searchable={false}
                  error={errors.batch_year?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="semester"
              render={({ field: { onChange, value } }) => (
                <ChoiceChips label="Current semester" options={SEMESTERS.map((s) => ({ value: s, label: s }))} value={value} onChange={onChange} error={errors.semester?.message} />
              )}
            />
            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="cgpa" label="CGPA (0-10)" placeholder="e.g. 8.45" keyboardType="decimal-pad" maxLength={5} />
              </View>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="last_sem_spi" label="Last semester SPI" placeholder="e.g. 8.10" keyboardType="decimal-pad" maxLength={5} />
              </View>
            </View>
            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="backlog_count" label="Current backlogs" placeholder="0" keyboardType="number-pad" maxLength={2} />
              </View>
              <View style={styles.halfCol}>
                <Field control={control} errors={errors} name="past_backlogs" label="Past backlogs" placeholder="0" keyboardType="number-pad" maxLength={2} />
              </View>
            </View>
            <Text style={styles.hint}>Current backlogs are subjects you still have to clear. Past backlogs are subjects you failed earlier and have since cleared.</Text>
          </Card.Content>
        </Card>

        {/* 4. Address and about */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Address and about you" subtitle="Both optional." />
            {addressAvailable ? (
              <Field control={control} errors={errors} name="address" label="Address" placeholder="House, street, city, PIN" multiline maxLength={500} hint="Private: only you and the placement cell can see it. Companies never see your address." />
            ) : (
              <Text style={styles.hint}>Address can be added once the placement cell finishes an update. Try again later.</Text>
            )}
            <Field control={control} errors={errors} name="about" label="About yourself" placeholder="A few lines about your interests, projects and goals" multiline maxLength={1000} counter={1000} />
          </Card.Content>
        </Card>

        {/* 5. Skills */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Technical skills" subtitle="Add frameworks, languages or tools (press Enter or +)." />
            <View style={styles.field}>
              <TextInput
                mode="outlined"
                placeholder="Type a skill, e.g. React or Python"
                value={skillInput}
                onChangeText={setSkillInput}
                onSubmitEditing={() => addSkill(skillInput)}
                returnKeyType="done"
                style={styles.input}
                outlineColor={C.line}
                activeOutlineColor={C.accent}
                accessibilityLabel="Add a skill"
                right={<TextInput.Icon icon="plus" onPress={() => addSkill(skillInput)} accessibilityLabel="Add skill" />}
              />
              <View style={styles.chipsContainer}>
                {skills.length === 0 ? (
                  <Text style={styles.emptySkillsText}>No skills added yet. Skills help recruiters find a match.</Text>
                ) : (
                  skills.map((s) => (
                    <Chip key={s} onClose={() => removeSkill(s)} style={styles.chip} textStyle={styles.chipText}>
                      {s}
                    </Chip>
                  ))
                )}
              </View>
            </View>
          </Card.Content>
        </Card>

        {/* 6. Resume (PDF only) */}
        <Card style={styles.card} elevation={0}>
          <Card.Content style={styles.cardContent}>
            <SectionTitle title="Placement resume" subtitle="Upload a PDF (max 5 MB). Recruiters open it during shortlisting." />
            {savedResumeUrl ? (
              <Pressable onPress={handleViewResume} accessibilityRole="button" accessibilityLabel="Resume uploaded. Open it" style={styles.resumeActiveBanner}>
                <View style={styles.liveIndicator} />
                <Text style={styles.resumeBannerText}>Resume uploaded</Text>
                <Text style={styles.resumeBannerLink}>Open</Text>
              </Pressable>
            ) : (
              <View style={styles.resumeMissingBanner}>
                <Text style={styles.resumeMissingText}>No resume yet. Recruiters cannot review your profile without one.</Text>
              </View>
            )}
            <Button mode="outlined" icon="file-upload-outline" onPress={handlePickResume} loading={uploading} disabled={uploading} textColor={C.accent} style={styles.resumeBtn} contentStyle={styles.resumeBtnContent}>
              {savedResumeUrl ? "Replace PDF" : "Upload PDF"}
            </Button>
            <Button mode="outlined" icon="file-download-outline" onPress={handleDownloadCv} loading={downloadingCv} disabled={downloadingCv} textColor={C.accent} style={styles.resumeBtn} contentStyle={styles.resumeBtnContent}>
              Download CV
            </Button>
            <Text style={styles.hint}>Download CV builds a one-page PDF from your saved details. Save your changes first.</Text>
          </Card.Content>
        </Card>
      </ScrollView>

      {/* Persistent save bar */}
      <View style={styles.footerContainer}>
        <View style={styles.footerInner}>
          <Text style={styles.footerStateLabel}>{canSave ? "Unsaved changes" : "All changes saved"}</Text>
          <Button
            mode="contained"
            loading={saving}
            disabled={!canSave || saving}
            onPress={() => handleSubmit(handleSave, () => showAlert("Check your details", "Some fields need attention. Fix the highlighted fields and save again."))()}
            buttonColor={C.accent}
            textColor={C.onAccent}
            style={styles.saveButton}
            contentStyle={styles.saveButtonContent}
          >
            Save profile
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.paper },
  body: { padding: S.lg, gap: S.lg, paddingBottom: 110, width: "100%", maxWidth: 720, alignSelf: "center" },

  heroCard: { backgroundColor: C.card, borderRadius: R.card, borderWidth: 1, borderColor: C.line },
  heroCardContent: { padding: S.lg, gap: 14 },
  heroTopRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.accentSoft, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  avatarText: { color: C.accentStrong, fontWeight: "700", fontSize: 20 },
  heroInfo: { flex: 1, gap: 2 },
  avatarName: { fontSize: 18, fontWeight: "700", color: C.ink },
  avatarEmail: { fontSize: 13, color: C.muted },
  meterContainer: { backgroundColor: C.surface, borderRadius: R.input, padding: S.md, gap: 8 },
  completeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  completeLabel: { fontSize: 13, fontWeight: "600", color: C.ink },
  completePercent: { fontSize: 13, fontWeight: "700", color: C.accentStrong },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.line },
  meterNote: { fontSize: 13, lineHeight: 18, color: C.inkSoft },

  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: R.card },
  cardContent: { padding: S.lg, gap: S.md },
  sectionHeader: { marginBottom: 2 },
  sectionTitle: { fontSize: 17, fontWeight: "700", color: C.ink, letterSpacing: -0.2 },
  sectionSubtitle: { fontSize: 13, color: C.muted, marginTop: 2 },

  twoColRow: { flexDirection: "row", gap: S.md },
  halfCol: { flex: 1, minWidth: 0 },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600", color: C.inkSoft },
  input: { backgroundColor: C.card, fontSize: 16 },
  inputMultiline: { minHeight: 100 },
  helper: { paddingHorizontal: 0 },
  hintRow: { flexDirection: "row", justifyContent: "space-between", gap: S.sm },
  hint: { fontSize: 12, lineHeight: 17, color: C.muted, flexShrink: 1 },
  readOnly: { minHeight: 52, borderRadius: R.input, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, justifyContent: "center", paddingHorizontal: S.md },
  readOnlyText: { fontSize: 16, color: C.inkSoft },

  eduBlock: { gap: 6, paddingTop: S.sm, borderTopWidth: 1, borderTopColor: C.soft },
  eduTitle: { fontSize: 15, fontWeight: "600", color: C.ink },
  eduNote: { fontSize: 13, lineHeight: 18, color: C.muted },

  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: S.sm },
  choice: { minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: 16, borderRadius: R.pill, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: "center", justifyContent: "center" },
  choiceSelected: { backgroundColor: C.navy, borderColor: C.navy },
  choiceText: { fontSize: 14, fontWeight: "500", color: C.inkSoft },
  choiceTextSelected: { color: C.onAccent, fontWeight: "600" },

  chipsContainer: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, minHeight: 32 },
  chip: { backgroundColor: C.soft, borderColor: C.line, borderWidth: 1, borderRadius: R.chip },
  chipText: { fontSize: 13, color: C.ink, fontWeight: "500" },
  emptySkillsText: { fontSize: 13, color: C.muted },

  resumeActiveBanner: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: S.sm, backgroundColor: C.successSoft, borderWidth: 1, borderColor: C.line, borderRadius: R.input, paddingHorizontal: S.md },
  liveIndicator: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.success },
  resumeBannerText: { flex: 1, fontSize: 14, fontWeight: "600", color: C.success },
  resumeBannerLink: { fontSize: 14, fontWeight: "600", color: C.accent },
  resumeMissingBanner: { backgroundColor: C.warningSoft, borderWidth: 1, borderColor: C.line, borderRadius: R.input, padding: S.md },
  resumeMissingText: { fontSize: 13, color: C.warning, fontWeight: "500", lineHeight: 18 },
  resumeBtn: { borderRadius: R.button, borderColor: C.line },
  resumeBtnContent: { minHeight: 46 },

  footerContainer: { position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line, paddingVertical: S.md, paddingHorizontal: S.lg },
  footerInner: { width: "100%", maxWidth: 720, alignSelf: "center", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: S.md },
  footerStateLabel: { flex: 1, fontSize: 13, fontWeight: "500", color: C.muted },
  saveButton: { borderRadius: R.button, minWidth: 140 },
  saveButtonContent: { paddingVertical: 4, minHeight: TOUCH },
});
