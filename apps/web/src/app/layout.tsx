import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SiteBrandingLoader } from '@/components/SiteBrandingLoader';
import { IdleSessionGuard } from '@/components/IdleSessionGuard';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

async function fetchPublicBranding(): Promise<{
  siteName?: string;
  faviconDataUrl?: string;
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${API_BASE}/branding/public`, {
      next: { revalidate: 60 },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const branding = await fetchPublicBranding();
  const title = branding.siteName?.trim() || 'Clinic Management System';
  const favicon = branding.faviconDataUrl?.trim();

  return {
    title,
    description: 'Doctor Channeling & Complete Clinic Management Platform',
    manifest: '/manifest.webmanifest',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title,
    },
    ...(favicon
      ? {
          icons: {
            icon: [{ url: favicon, type: 'image/png' }],
            shortcut: [favicon],
            apple: [favicon],
          },
        }
      : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#2f7f73',
};

const PREPAINT_BRANDING_SCRIPT = `
(function(){
  try {
    var raw = localStorage.getItem('cms_site_branding_v1');
    if (!raw) return;
    var b = JSON.parse(raw);
    if (b && b.siteName && b.siteName.trim()) {
      document.title = b.siteName.trim();
    }
    if (b && b.faviconDataUrl && b.faviconDataUrl.trim()) {
      var href = b.faviconDataUrl.trim();
      var links = document.querySelectorAll('link[rel*="icon"]');
      if (links.length > 0) {
        for (var i = 0; i < links.length; i++) {
          links[i].setAttribute('href', href);
          links[i].setAttribute('type', 'image/png');
        }
      } else {
        var link = document.createElement('link');
        link.rel = 'icon';
        link.type = 'image/png';
        link.href = href;
        link.setAttribute('data-cms-favicon', 'true');
        document.head.appendChild(link);
      }
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: PREPAINT_BRANDING_SCRIPT }} />
      </head>
      <body className="min-h-screen overflow-x-hidden antialiased">
        <SiteBrandingLoader />
        <IdleSessionGuard />
        {children}
      </body>
    </html>
  );
}
