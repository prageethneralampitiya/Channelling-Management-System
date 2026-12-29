'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function OwnerRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin');
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-teal-600" />
        <p className="text-sm font-medium text-slate-600">Redirecting to Admin Portal...</p>
      </div>
    </div>
  );
}
