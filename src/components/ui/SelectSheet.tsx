import React, { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, R, S, TOUCH } from '@/theme/design';

export interface SelectGroup {
  title?: string;
  items: readonly string[];
}

interface Props {
  /** Field label shown above the trigger. */
  label: string;
  /** Title of the sheet; defaults to the label. */
  title?: string;
  value: string | null | undefined;
  onChange: (value: string) => void;
  groups: readonly SelectGroup[];
  placeholder?: string;
  /** Show a search box (default true when there are more than 8 options). */
  searchable?: boolean;
  error?: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * Single-select field: tap the field to open a bottom sheet (phones) or a centred dialog (web / wide
 * screens), search, pick one row. Built on React Native's Modal only.
 */
export const SelectSheet: React.FC<Props> = ({ label, title, value, onChange, groups, placeholder = 'Select', searchable, error, hint, disabled }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { width, height } = useWindowDimensions();
  const centred = Platform.OS === 'web' || width >= 768;
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const showSearch = searchable ?? total > 8;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.toLowerCase().includes(q) || (g.title ?? '').toLowerCase().includes(q)) }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const pick = (v: string) => {
    onChange(v);
    close();
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => !disabled && setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || 'not selected'}. Opens a list`}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
        style={({ pressed }) => [styles.trigger, !!error && styles.triggerError, disabled && styles.triggerDisabled, pressed && styles.pressed]}
      >
        {value ? (
          <View style={styles.valueChip}>
            <Text style={styles.valueChipText} numberOfLines={1}>
              {value}
            </Text>
          </View>
        ) : (
          <Text style={styles.placeholder}>{placeholder}</Text>
        )}
        <MaterialCommunityIcons name="chevron-down" size={22} color={C.muted} />
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}

      <Modal visible={open} transparent animationType={centred ? 'fade' : 'slide'} onRequestClose={close} statusBarTranslucent>
        <View style={[styles.backdrop, centred ? styles.backdropCentred : styles.backdropBottom]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close list" accessibilityRole="button" />
          <View
            style={[styles.sheet, centred ? styles.sheetCentred : styles.sheetBottom, { maxHeight: Math.round(height * (centred ? 0.8 : 0.85)) }]}
            accessibilityViewIsModal
          >
            {!centred ? <View style={styles.grabber} /> : null}
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">
                {title ?? label}
              </Text>
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" style={styles.closeBtn} hitSlop={8}>
                <MaterialCommunityIcons name="close" size={22} color={C.inkSoft} />
              </Pressable>
            </View>
            {showSearch ? (
              <View style={styles.searchBox}>
                <MaterialCommunityIcons name="magnify" size={20} color={C.muted} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search"
                  placeholderTextColor={C.faint}
                  autoFocus={Platform.OS === 'web'}
                  autoCorrect={false}
                  accessibilityLabel={`Search ${label}`}
                  style={styles.searchInput}
                />
              </View>
            ) : null}
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
              {filtered.length === 0 ? <Text style={styles.empty}>No match for "{query.trim()}". Try a shorter search.</Text> : null}
              {filtered.map((g, gi) => (
                <View key={g.title ?? gi} style={styles.group}>
                  {g.title ? <Text style={styles.groupTitle}>{g.title}</Text> : null}
                  {g.items.map((item) => {
                    const selected = item === value;
                    return (
                      <Pressable
                        key={item}
                        onPress={() => pick(item)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={item}
                        style={({ pressed, hovered }: any) => [styles.row, selected && styles.rowSelected, (pressed || hovered) && !selected && styles.rowHover]}
                      >
                        <Text style={[styles.rowText, selected && styles.rowTextSelected]}>{item}</Text>
                        {selected ? <MaterialCommunityIcons name="check" size={20} color={C.accent} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: C.inkSoft },
  trigger: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: R.input,
    backgroundColor: C.card,
    paddingHorizontal: S.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: S.sm,
  },
  triggerError: { borderColor: C.danger },
  triggerDisabled: { backgroundColor: C.soft },
  pressed: { opacity: 0.85 },
  placeholder: { fontSize: 16, color: C.faint, flex: 1 },
  valueChip: { flexShrink: 1, backgroundColor: C.navy, borderRadius: R.pill, paddingVertical: 6, paddingHorizontal: 14 },
  valueChipText: { fontSize: 14, fontWeight: '600', color: C.onAccent },
  error: { fontSize: 12, color: C.danger },
  hint: { fontSize: 12, color: C.muted },

  backdrop: { flex: 1, backgroundColor: C.scrim },
  backdropBottom: { justifyContent: 'flex-end' },
  backdropCentred: { justifyContent: 'center', alignItems: 'center', padding: S.lg },
  sheet: { backgroundColor: C.card, overflow: 'hidden' },
  sheetBottom: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: S.xl },
  sheetCentred: { width: '100%', maxWidth: 440, borderRadius: R.card, borderWidth: 1, borderColor: C.line },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line, marginTop: S.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: S.lg, paddingRight: S.sm, paddingTop: S.md, paddingBottom: S.sm },
  title: { fontSize: 17, fontWeight: '700', color: C.ink, flex: 1 },
  closeBtn: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: R.pill },
  searchBox: {
    marginHorizontal: S.lg,
    marginBottom: S.sm,
    minHeight: TOUCH,
    borderRadius: R.input,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: S.md,
    gap: S.sm,
  },
  searchInput: { flex: 1, fontSize: 16, color: C.ink, paddingVertical: 10 },
  list: { paddingHorizontal: S.sm, paddingBottom: S.md },
  group: { marginTop: S.sm },
  groupTitle: { fontSize: 13, fontWeight: '600', color: C.muted, paddingHorizontal: S.md, paddingVertical: 6 },
  row: { minHeight: TOUCH, borderRadius: R.button, paddingHorizontal: S.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowHover: { backgroundColor: C.surface },
  rowSelected: { backgroundColor: C.accentSoft },
  rowText: { fontSize: 16, color: C.ink },
  rowTextSelected: { fontWeight: '600', color: C.accentStrong },
  empty: { fontSize: 14, color: C.muted, padding: S.lg, textAlign: 'center' },
});
