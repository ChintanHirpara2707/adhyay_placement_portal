import { useSafeNavigate } from '@/hooks/useSafeNavigate';
import { BrandLogo } from "@/components/BrandLogo";
import { getInitials } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/store/authStore";
import { C } from "@/theme/design";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Menu } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface TopNavbarProps {
  title?: string;
  subtitle?: string;
  showBack?: boolean;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({
  title = "Adhyay Placement Portal",
  subtitle,
  showBack = false,
}) => {
  const router = useRouter();
  const nav = useSafeNavigate();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const showRolePill = width >= 480;
  const { user, role, logout } = useAuthStore();
  const [menuVisible, setMenuVisible] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [displayName, setDisplayName] = useState<string | null>(null);

  const fetchBadge = useCallback(async () => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    try {
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("read", false);
      setUnreadCount(count ?? 0);
    } catch {
      setUnreadCount(0);
    }
  }, [user]);

  const fetchDisplayName = useCallback(async () => {
    if (!user) {
      setDisplayName(null);
      return;
    }
    try {
      if (role === "student") {
        const { data } = await supabase
          .from("students")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle();
        setDisplayName((data as any)?.full_name ?? null);
      } else if (role === "company") {
        const { data } = await supabase
          .from("companies")
          .select("company_name")
          .eq("id", user.id)
          .maybeSingle();
        setDisplayName((data as any)?.company_name ?? null);
      } else {
        setDisplayName("Admin");
      }
    } catch {
      setDisplayName(null);
    }
  }, [user, role]);

  useFocusEffect(
    useCallback(() => {
      fetchBadge();
      fetchDisplayName();
    }, [fetchBadge, fetchDisplayName]),
  );

  const goNotifications = () => {
    if (role === "company") nav.push("/(company)/notifications" as any);
    else if (role === "admin") nav.push("/(admin)/notifications" as any);
    else nav.push("/(student)/notifications" as any);
  };

  const goProfile = () => {
    setMenuVisible(false);
    if (role === "student") nav.push("/(student)/profile" as any);
    else if (role === "company") nav.push("/(company)/profile" as any);
    else nav.push("/(admin)/profile" as any);
  };

  const goHelp = () => {
    setMenuVisible(false);
    nav.push("/help" as any);
  };

  const goSettings = () => {
    setMenuVisible(false);
    goProfile();
  };

  const handleLogout = async () => {
    setMenuVisible(false);
    try {
      await logout(); // clears the Supabase session (incl. the persisted web session) and the auth store
    } finally {
      nav.replace("/(auth)/login" as any);
    }
  };

  const rolePill = () => {
    if (role === "admin")
      return { label: "Admin", color: C.accent, bg: C.accentSoft };
    if (role === "company")
      return { label: "Company", color: C.accent, bg: C.accentSoft };
    if (role === "student")
      return { label: "Student", color: C.accent, bg: C.accentSoft };
    return { label: "Portal", color: C.muted, bg: C.soft };
  };
  const pill = rolePill();

  return (
    <View
      style={[
        styles.bar,
        {
          paddingTop: Platform.OS === "web" ? 0 : insets.top,
          height: 68 + (Platform.OS === "web" ? 0 : insets.top),
        },
      ]}
    >
      <View style={styles.left}>
        {showBack ? (
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.back()}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <MaterialCommunityIcons name="arrow-left" size={22} color={C.ink} />
          </TouchableOpacity>
        ) : (
          <BrandLogo size="md" />
        )}
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {showRolePill ? (
              <View style={[styles.pill, { backgroundColor: pill.bg }]}>
                <Text style={[styles.pillText, { color: pill.color }]}>
                  {pill.label}
                </Text>
              </View>
            ) : null}
          </View>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.right}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={goNotifications}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : "Notifications"
          }
        >
          <MaterialCommunityIcons name="bell-outline" size={20} color={C.ink} />
          {unreadCount > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {unreadCount > 9 ? "9+" : unreadCount}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <Menu
          visible={menuVisible}
          onDismiss={() => setMenuVisible(false)}
          anchor={
            <TouchableOpacity
              style={styles.avatar}
              onPress={() => setMenuVisible(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open account menu"
            >
              <Text style={styles.avatarText}>
                {getInitials(displayName, user?.email)}
              </Text>
            </TouchableOpacity>
          }
          contentStyle={styles.menuContent}
        >
          <Menu.Item
            leadingIcon="account-outline"
            onPress={goProfile}
            title="Profile"
          />
          <Menu.Item
            leadingIcon="help-circle-outline"
            onPress={goHelp}
            title="Help & support"
          />
          {/* <Menu.Item leadingIcon="cog-outline" onPress={goSettings} title="Settings" /> */}
          <Menu.Item
            leadingIcon="logout"
            onPress={handleLogout}
            title="Logout"
          />
        </Menu>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    height: 68,
    backgroundColor: C.paper,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 20,
    ...(Platform.OS === "web" ? ({ position: "sticky", top: 0 } as any) : null),
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
  },
  titleBlock: { flex: 1, minWidth: 0, flexShrink: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  title: {
    fontSize: 17,
    fontWeight: "700",
    color: C.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  subtitle: { fontSize: 11, color: C.muted },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  right: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.danger,
    borderWidth: 1.5,
    borderColor: C.paper,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: { color: C.onAccent, fontSize: 10, fontWeight: "700" },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.accentSoft,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: C.accentStrong, fontWeight: "700", fontSize: 14 },
  menuContent: {
    backgroundColor: C.paper,
    borderRadius: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: C.line,
  },
});
