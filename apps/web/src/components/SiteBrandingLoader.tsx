'use client';

import { useEffect } from 'react';
import { apiFetch } from '@/lib/api';

const BRANDING_CACHE_KEY = 'cms_site_branding_v1';

export interface SiteBranding {
  siteName?: string;
  faviconDataUrl?: string;
  loginSubtitle?: string;
  hideFastLogin?: boolean;
  showDemoQuickFill?: boolean;
}

function applyBrandingToDocument(branding: SiteBranding) {
  if (typeof document === 'undefined') return;
  if (branding.siteName && branding.siteName.trim()) {
    document.title = branding.siteName.trim();
  }
  if (branding.faviconDataUrl && branding.faviconDataUrl.trim()) {
    const href = branding.faviconDataUrl.trim();
    // Update existing icon links IN-PLACE without removing React-managed <head> nodes
    // (removing React-managed <link> elements breaks Next.js App Router soft navigation!)
    const existing = document.querySelectorAll<HTMLLinkElement>('link[rel*="icon"]');
    if (existing.length > 0) {
      existing.forEach((el) => {
        el.type = 'image/png';
        el.href = href;
      });
    } else {
      const iconLink = document.createElement('link');
      iconLink.rel = 'icon';
      iconLink.type = 'image/png';
      iconLink.href = href;
      iconLink.setAttribute('data-cms-favicon', 'true');
      document.head.appendChild(iconLink);
    }
  }
}

export function notifySiteBrandingUpdated(branding: SiteBranding) {
  try {
    window.localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(branding));
  } catch {
    // ignore
  }
  applyBrandingToDocument(branding);
  window.dispatchEvent(new CustomEvent('cms:branding-updated', { detail: branding }));
}

export function SiteBrandingLoader() {
  useEffect(() => {
    // 1. Apply cached branding immediately for zero flicker
    try {
      const cached = window.localStorage.getItem(BRANDING_CACHE_KEY);
      if (cached) {
        applyBrandingToDocument(JSON.parse(cached));
      }
    } catch {
      // ignore
    }

    // 2. Refresh live branding from API
    apiFetch<SiteBranding>('/branding/public')
      .then((data) => {
        if (!data) return;
        try {
          window.localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(data));
        } catch {
          // ignore
        }
        applyBrandingToDocument(data);
      })
      .catch(() => {});

    // 3. Listen for instant updates saved by Super Admin
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<SiteBranding>).detail;
      if (detail) applyBrandingToDocument(detail);
    };
    window.addEventListener('cms:branding-updated', onUpdated);
    return () => window.removeEventListener('cms:branding-updated', onUpdated);
  }, []);

  return null;
}
