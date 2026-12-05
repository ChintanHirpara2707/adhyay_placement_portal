import React, { useEffect } from 'react';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { ScreenLoader } from '@/components/loading/ScreenLoader';
import { tabNavigationListeners } from '@/hooks/useSafeNavigate';
import { AnimatedTabIcon } from '@/components/AnimatedTabIcon';
import { useAuthStore } from '@/store/authStore';
import { useRoleGuard } from '@/hooks/useRoleGuard';
import { samePageFor } from '@/lib/authSession';
import { OFF_BAR_TAB, useTabBarOptions } from '@/components/ui/useTabBarOptions';

export default function AdminLayout() {
  const router = useRouter();
  const { session, role, loading, needsRole, roleResolved } = useAuthStore();
  const tabBarOptions = useTabBarOptions();
  const segments = useSegments() as string[];
  useRoleGuard('admin');

  useEffect(() => {
    if (loading || (session && !roleResolved)) return;
    if (session && needsRole) {
      router.replace('/(auth)/choose-role' as any);
      return;
    }
    if (!session || !role) {
      router.replace('/(auth)/login' as any);
    } else if (role !== 'admin') {
      // Shared URLs (/profile, /notifications, /jobs) can resolve to another role's group.
      router.replace(samePageFor(role, segments) as any);
    }
  }, [session, role, loading, needsRole, roleResolved]);

  if (loading || !session || role !== 'admin') {
    return <ScreenLoader />;
  }

  // backBehavior "history": Back returns to the previous page (e.g. job feed), not the first tab.
  return (
    <Tabs backBehavior="history" screenOptions={tabBarOptions} screenListeners={tabNavigationListeners}>
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Stats',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="chart-bar" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="approvals"
        options={{
          title: 'Company Approvals',
          tabBarLabel: 'Approvals',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="checkbox-marked-circle-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="jobs"
        options={{
          title: 'Manage Jobs',
          tabBarLabel: 'Jobs',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="briefcase-edit-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="students"
        options={{
          title: 'Manage Students',
          tabBarLabel: 'Students',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="account-multiple-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="companies"
        options={{
          ...OFF_BAR_TAB,
          title: 'Companies',
        }}
      />
      <Tabs.Screen
        name="queries"
        options={{
          ...OFF_BAR_TAB,
          title: 'Queries',
        }}
      />
      <Tabs.Screen
        name="broadcast"
        options={{
          ...OFF_BAR_TAB,
          title: 'Broadcast',
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          ...OFF_BAR_TAB,
          title: 'Profile',
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          ...OFF_BAR_TAB,
          title: 'Notifications',
        }}
      />
    </Tabs>
  );
}
