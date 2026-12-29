'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getStoredUser, getToken } from '@/lib/api';

interface AuthGuardProps {
  allowedRoles?: string[];
  children: React.ReactNode;
}

export function AuthGuard({ allowedRoles, children }: AuthGuardProps) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    const token = getToken();
    const user = getStoredUser<{ roles?: string[] }>();

    if (!token || !user) {
      router.replace('/login');
      return;
    }

    const roles = user.roles || [];
    if (allowedRoles && allowedRoles.length > 0) {
      const hasAccess =
        roles.includes('SUPER_ADMIN') || roles.some((role) => allowedRoles.includes(role));

      if (!hasAccess) {
        if (roles.includes('CLINIC_OWNER') || roles.includes('ACCOUNTANT')) {
          router.replace('/owner');
        } else if (roles.includes('DOCTOR')) {
          router.replace('/doctor');
        } else {
          router.replace('/reception');
        }
        return;
      }
    }

    setAuthorized(true);
  }, [allowedRoles, router]);

  if (!authorized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-teal-600" />
          <p className="text-sm font-medium text-slate-600">Verifying session...</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
