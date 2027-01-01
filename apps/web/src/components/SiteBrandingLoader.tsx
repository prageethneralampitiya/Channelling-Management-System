'use client';

import { useEffect } from 'react';
import { apiFetch } from '@/lib/api';

const BRANDING_CACHE_KEY = 'cms_site_branding_v1';

interface SiteBranding {
  siteName?: string;
  faviconDataUrl?: string;
}

function applyBrandingToDocument(branding: SiteBranding) {
  if (typeof document === 'undefined') return;
  if (branding.siteName && branding.siteName.trim()) {
    document.title = branding.siteName.trim();
  }
  if (branding.faviconDataUrl && branding.faviconDataUrl.trim()) {
    const href = branding.faviconDataUrl.trim();
    const rels = ['icon', 'shortcut icon', 'apple-touch-icon'];
    for (const rel of rels) {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.href = href;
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
