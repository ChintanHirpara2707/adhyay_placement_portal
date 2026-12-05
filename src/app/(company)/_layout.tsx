import React, { useEffect } from 'react';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { ScreenLoader } from '@/components/loading/ScreenLoader';
import { tabNavigationListeners } from '@/hooks/useSafeNavigate';
import { AnimatedTabIcon } from '@/components/AnimatedTabIcon';
import { useAuthStore } from '@/store/authStore';
import { useRoleGuard } from '@/hooks/useRoleGuard';
import { samePageFor } from '@/lib/authSession';
import { OFF_BAR_TAB, useTabBarOptions } from '@/components/ui/useTabBarOptions';

export default function CompanyLayout() {
  const router = useRouter();
  const { session, role, loading, needsRole, roleResolved } = useAuthStore();
  const tabBarOptions = useTabBarOptions();
  const segments = useSegments() as string[];
  useRoleGuard('company');

  useEffect(() => {
    if (loading || (session && !roleResolved)) return;
    if (session && needsRole) {
      router.replace('/(auth)/choose-role' as any);
      return;
    }
    if (!session || !role) {
      router.replace('/(auth)/login' as any);
    } else if (role !== 'company') {
      // Shared URLs (/profile, /notifications, /jobs) can resolve to another role's group.
      router.replace(samePageFor(role, segments) as any);
    }
  }, [session, role, loading, needsRole, roleResolved]);

  if (loading || !session || role !== 'company') {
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
        name="my-jobs"
        options={{
          title: 'My Jobs',
          tabBarLabel: 'My Jobs',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="briefcase-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="post-job"
        options={{
          title: 'Post Job',
          tabBarLabel: 'Post Job',
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon name="plus-circle-outline" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen name="home" options={{ ...OFF_BAR_TAB, title: 'Home' }} />
      <Tabs.Screen name="profile" options={{ ...OFF_BAR_TAB, title: 'Profile' }} />
      <Tabs.Screen name="notifications" options={{ ...OFF_BAR_TAB, title: 'Notifications' }} />
      <Tabs.Screen name="applicants/[jobId]" options={{ ...OFF_BAR_TAB, title: 'Applicants' }} />
      <Tabs.Screen name="applicant/[id]" options={{ ...OFF_BAR_TAB, title: 'Applicant Detail' }} />
    </Tabs>
  );
}
