'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { SiteBranding } from '@/components/SiteBrandingLoader';

export default function PrivacyNoticePage() {
  const [siteName, setSiteName] = useState('Sethsa Channeling Center');

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('cms_site_branding_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as SiteBranding;
        if (parsed?.siteName?.trim()) setSiteName(parsed.siteName.trim());
      }
    } catch {
      // ignore
    }

    apiFetch<SiteBranding>('/branding/public')
      .then((b) => {
        if (b?.siteName?.trim()) setSiteName(b.siteName.trim());
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-[#f4f7f7] px-4 py-8 text-[#0f172a]">
      <div className="mx-auto max-w-3xl rounded-2xl border border-[#e2e8f0] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f766e] text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#0f172a]">Patient Privacy Notice</h1>
              <p className="text-xs text-[#64748b]">
                {siteName} · Sri Lanka Personal Data Protection Act (PDPA No. 9 of 2022)
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] px-3 py-2 text-xs font-semibold text-[#334155] hover:bg-[#f8fafc]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Booking
          </Link>
        </div>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#334155]">
          <section>
            <h2 className="text-base font-bold text-[#0f172a]">1. Data We Collect</h2>
            <p className="mt-1">
              When you book a doctor appointment or visit {siteName}, we collect only the details
              required to manage your consultation safely: your full name, mobile number, optional
              appointment notes, queue number, visit history, and payment receipt records.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-[#0f172a]">2. Why We Use Your Data</h2>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Scheduling doctor sessions and assigning queue numbers.</li>
              <li>Sending booking confirmation, doctor arrival, and session cancellation SMS alerts.</li>
              <li>Issuing payment receipts and maintaining accurate clinical and accounting records.</li>
              <li>Verifying online bookings via one-time mobile verification (OTP) to prevent misuse.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-bold text-[#0f172a]">3. How We Protect Your Privacy</h2>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                All connections are encrypted with HTTPS, and stored records are encrypted at rest.
              </li>
              <li>
                Strict role-based access ensures receptionists, doctors, pharmacists, and clinic
                owners only see the records needed for their role. Doctors can only access their
                own patients&apos; history.
              </li>
              <li>
                Waiting room displays show only queue numbers—never patient names or phone numbers.
              </li>
              <li>
                Public mobile-number booking lookups mask personal details and hide QR tokens.
              </li>
              <li>
                Staff access and record views are logged in an audit trail, and inactive staff
                sessions automatically sign out after 30 minutes.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-bold text-[#0f172a]">4. Data Sharing &amp; Retention</h2>
            <p className="mt-1">
              We do not sell or share patient data with third-party marketers. Data is processed
              only by our authorized hosting and SMS delivery providers strictly to operate clinic
              bookings and notifications. Records are retained only as long as required for patient
              care and applicable Sri Lankan healthcare and accounting regulations.
            </p>
          </section>

          <section>
            <h2 className="text-base font-bold text-[#0f172a]">5. Your Rights</h2>
            <p className="mt-1">
              Under Sri Lanka&apos;s Personal Data Protection Act, you have the right to request
              access to your personal records, ask for corrections to inaccurate details, or raise
              a privacy concern. Please contact our clinic reception desk directly with proof of
              identity for any data request.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
