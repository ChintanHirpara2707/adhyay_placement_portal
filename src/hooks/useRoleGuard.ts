import { useEffect, useRef } from 'react';
import { useRouter, useSegments } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore, UserRole } from '@/store/authStore';
import { samePageFor } from '@/lib/authSession';

/**
 * Safety net: re-fetch the live role from the users table and bounce
 * the user out if it doesn't match the route group they are inside.
 * Guards against stale store state or a bad login redirect.
 */
export function useRoleGuard(expected: UserRole) {
  const router = useRouter();
  const { session, loading, setRole, setNeedsRole } = useAuthStore();
  const segments = useSegments() as string[];
  // Latest route, read when the async role check finishes (not a dependency: it must not re-run the check).
  const segmentsRef = useRef(segments);
  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  useEffect(() => {
    if (loading) return;
    if (!session?.user) {
      router.replace('/(auth)/login' as any);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('users')
        .select('role')
        .eq('id', session.user.id)
        .maybeSingle();
      if (cancelled) return;
      const liveRole = (data as any)?.role as UserRole | null;
      if (error) {
        console.warn('[role-guard] role lookup failed, signing out:', error.message);
        await supabase.auth.signOut().catch(() => {});
        router.replace('/(auth)/login' as any);
        return;
      }
      if (!liveRole) {
        // Signed in but no users row (first Google sign-in): the only place they may be is choose-role.
        setNeedsRole(true);
        router.replace('/(auth)/choose-role' as any);
        return;
      }
      setRole(liveRole);
      if (liveRole !== expected) {
        console.warn(`[role-guard] expected ${expected}, found ${liveRole} — redirecting`);
        router.replace(samePageFor(liveRole, segmentsRef.current) as any);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, session, expected, router, setRole, setNeedsRole]);
}
