import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lanka Care CMS — Doctor Channeling & Clinic Management',
  description: 'Multi-tenant Doctor Channeling & Complete Clinic Management Platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}

