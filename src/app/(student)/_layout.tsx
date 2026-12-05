import React, { useEffect } from 'react';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { ScreenLoader } from '@/components/loading/ScreenLoader';
import { tabNavigationListeners } from '@/hooks/useSafeNavigate';
import { AnimatedTabIcon } from '@/components/AnimatedTabIcon';
import { useAuthStore } from '@/store/authStore';
import { useRoleGuard } from '@/hooks/useRoleGuard';
import { samePageFor } from '@/lib/authSession';
import { OFF_BAR_TAB, useTabBarOptions } from '@/components/ui/useTabBarOptions';

export default function StudentLayout() {
  const router = useRouter();
  const { session, role, loading, needsRole, roleResolved } = useAuthStore();
  const tabBarOptions = useTabBarOptions();
  const segments = useSegments() as string[];
  useRoleGuard('student');

  useEffect(() => {
    if (loading || (session && !roleResolved)) return;
    if (session && needsRole) {
      router.replace('/(auth)/choose-role' as any);
      return;
    }
    if (!session || !role) {
      router.replace('/(auth)/login' as any);
    } else if (role !== 'student') {
      // Shared URLs (/profile, /notifications, /jobs) can resolve to another role's group.
      router.replace(samePageFor(role, segments) as any);
    }
  }, [session, role, loading, needsRole, roleResolved]);

  if (loading || !session || role !== 'student') {
    return <ScreenLoader />;
  }

  // backBehavior "history": Back returns to the previous page (e.g. job feed), not the first tab.
  return (
    <Tabs backBehavior="history" screenOptions={tabBarOptions} screenListeners={tabNavigationListeners}>
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="view-dashboard-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="jobs"
        options={{
          title: 'Job Feed',
          tabBarLabel: 'Jobs',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="briefcase-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="applications"
        options={{
          title: 'My Applications',
          tabBarLabel: 'Applications',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="file-document-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="interviews"
        options={{
          title: 'Interviews',
          tabBarLabel: 'Interviews',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="calendar-clock" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen name="home" options={{ ...OFF_BAR_TAB, title: 'Home' }} />
      <Tabs.Screen name="profile" options={{ ...OFF_BAR_TAB, title: 'My Profile' }} />
      <Tabs.Screen name="notifications" options={{ ...OFF_BAR_TAB, title: 'Notifications' }} />
      <Tabs.Screen name="job/[id]" options={{ ...OFF_BAR_TAB, title: 'Job Details' }} />
    </Tabs>
  );
}
