import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SiteBrandingLoader } from '@/components/SiteBrandingLoader';

export const metadata: Metadata = {
  title: 'Lanka Care CMS — Doctor Channeling & Clinic Management',
  description: 'Multi-tenant Doctor Channeling & Complete Clinic Management Platform',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#2f7f73',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen overflow-x-hidden antialiased">
        <SiteBrandingLoader />
        {children}
      </body>
    </html>
  );
}
