'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Plus,
  Save,
  Trash2,
  UserRound,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

export interface LandingDoctorCard {
  doctorId?: string;
  name: string;
  specialty: string;
  bio: string;
  photoDataUrl: string;
  hidden?: boolean;
}

export interface LandingStepItem {
  title: string;
  description: string;
}

export interface LandingPageConfig {
  heroTitle: string;
  heroSubtitle: string;
  doctorsCount: number;
  doctorsLabel: string;
  patientsCount: number;
  patientsLabel: string;
  doctorsHeading: string;
  doctorsSubheading: string;
  doctorProfiles: LandingDoctorCard[];
  stepsHeading: string;
  steps: LandingStepItem[];
  trackHeading: string;
  trackSubheading: string;
  visitHeading: string;
  clinicAddress: string;
  clinicPhone: string;
  clinicHours: string;
  clinicEmail: string;
  footerTagline: string;
  designerName: string;
  designerUrl: string;
}

interface ClinicDoctorOption {
  id: string;
  fullName: string;
  slmcNumber: string;
  specialty: string;
}

function resizeImageToSquareDataUrl(file: File, maxDim = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = Math.min(maxDim, Math.max(img.width, img.height));
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        // Center-crop square
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.fillStyle = '#e3f1ed';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function CustomizeWebsiteTab({ tenantKey }: { tenantKey: string }) {
  const [config, setConfig] = useState<LandingPageConfig | null>(null);
  const [clinicDoctors, setClinicDoctors] = useState<ClinicDoctorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  async function loadConfig() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        config: LandingPageConfig;
        clinicDoctors: ClinicDoctorOption[];
      }>('/branding/landing');

      const docs = res.clinicDoctors || [];
      setClinicDoctors(docs);

      // Merge clinic doctors into doctorProfiles so every clinic doctor is ready to edit
      const existing = res.config.doctorProfiles || [];
      const mergedProfiles: LandingDoctorCard[] = [...existing];
      for (const d of docs) {
        const found = mergedProfiles.some(
          (p) => p.doctorId === d.id || p.name.toLowerCase() === d.fullName.toLowerCase(),
        );
        if (!found) {
          mergedProfiles.push({
            doctorId: d.id,
            name: d.fullName,
            specialty: d.specialty,
            bio: '',
            photoDataUrl: '',
            hidden: false,
          });
        }
      }

      setConfig({
        ...res.config,
        doctorProfiles: mergedProfiles,
      });
    } catch (err: any) {
      setError(err.message || 'Could not load website settings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantKey]);

  async function handleSave() {
    if (!config) return;
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const saved = await apiFetch<LandingPageConfig>('/branding/landing', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
      setConfig(saved);
      try {
        window.localStorage.setItem('cms_landing_config_v1', JSON.stringify(saved));
      } catch {
        // ignore
      }
      setSavedMsg('Website settings saved! Live home page updated.');
    } catch (err: any) {
      setError(err.message || 'Failed to save website settings');
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoUpload(index: number, file: File | null) {
    if (!file || !config) return;
    try {
      const dataUrl = await resizeImageToSquareDataUrl(file, 420);
      const next = [...config.doctorProfiles];
      next[index] = { ...next[index], photoDataUrl: dataUrl };
      setConfig({ ...config, doctorProfiles: next });
      setSavedMsg('');
    } catch (err: any) {
      setError(err.message || 'Failed to process photo');
    }
  }

  if (loading || !config) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading website customization settings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Customize Website (Landing Page)</h2>
          <p className="text-xs text-slate-500">
            Edit hero text, doctor photos &amp; bios, stats counters, clinic contact details, and
            footer links shown on the public home page.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Preview Site
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Website Changes'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {savedMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {savedMsg}
        </div>
      )}

      {/* 1. Doctors Photos & Profiles */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Doctors Section — Photos, Specialties &amp; Bios
            </h3>
            <p className="text-xs text-slate-500">
              Upload square photos and enter qualifications, experience, languages, and session
              days for each doctor shown on the landing page.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setConfig({
                ...config,
                doctorProfiles: [
                  ...config.doctorProfiles,
                  {
                    name: '',
                    specialty: 'Consultant Physician',
                    bio: '',
                    photoDataUrl: '',
                    hidden: false,
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Custom Doctor Card
          </button>
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Section Heading
            </label>
            <input
              type="text"
              value={config.doctorsHeading}
              onChange={(e) => setConfig({ ...config, doctorsHeading: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Section Subheading
            </label>
            <input
              type="text"
              value={config.doctorsSubheading}
              onChange={(e) => setConfig({ ...config, doctorsSubheading: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {config.doctorProfiles.map((doc, idx) => (
            <div
              key={doc.doctorId || `doc-${idx}`}
              className={`rounded-2xl border p-4 ${
                doc.hidden ? 'border-slate-200 bg-slate-50 opacity-70' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex gap-3">
                {/* Photo Preview + Upload */}
                <div className="flex w-24 shrink-0 flex-col items-center gap-2">
                  <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-[#e3f1ed]">
                    {doc.photoDataUrl ? (
                      <img
                        src={doc.photoDataUrl}
                        alt={doc.name || 'Doctor'}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserRound className="h-10 w-10 text-teal-700/50" />
                    )}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800">
                    <ImagePlus className="h-3 w-3" />
                    {doc.photoDataUrl ? 'Change' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handlePhotoUpload(idx, e.target.files?.[0] || null)}
                    />
                  </label>
                  {doc.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...config.doctorProfiles];
                        next[idx] = { ...next[idx], photoDataUrl: '' };
                        setConfig({ ...config, doctorProfiles: next });
                      }}
                      className="text-[11px] font-semibold text-red-600 hover:underline"
                    >
                      Remove photo
                    </button>
                  )}
                </div>

                {/* Doctor Fields */}
                <div className="flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={doc.doctorId || ''}
                      onChange={(e) => {
                        const selected = clinicDoctors.find((c) => c.id === e.target.value);
                        const next = [...config.doctorProfiles];
                        next[idx] = {
                          ...next[idx],
                          doctorId: e.target.value || undefined,
                          ...(selected
                            ? { name: selected.fullName, specialty: selected.specialty }
                            : {}),
                        };
                        setConfig({ ...config, doctorProfiles: next });
                      }}
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700"
                    >
                      <option value="">Custom card (not linked)</option>
                      {clinicDoctors.map((cd) => (
                        <option key={cd.id} value={cd.id}>
                          Link to: {cd.fullName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title="Delete card"
                      onClick={() => {
                        const next = config.doctorProfiles.filter((_, i) => i !== idx);
                        setConfig({ ...config, doctorProfiles: next });
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <input
                    type="text"
                    placeholder="Doctor name (e.g. Dr. ABC Pereira)"
                    value={doc.name}
                    onChange={(e) => {
                      const next = [...config.doctorProfiles];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setConfig({ ...config, doctorProfiles: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-semibold"
                  />

                  <input
                    type="text"
                    placeholder="Specialty (e.g. Consultant Physician)"
                    value={doc.specialty}
                    onChange={(e) => {
                      const next = [...config.doctorProfiles];
                      next[idx] = { ...next[idx], specialty: e.target.value };
                      setConfig({ ...config, doctorProfiles: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />

                  <textarea
                    rows={2}
                    placeholder="Qualifications, experience, languages & session days (e.g. MBBS, MD · 12 yrs · Sinhala/English · Mon, Wed, Sat)"
                    value={doc.bio}
                    onChange={(e) => {
                      const next = [...config.doctorProfiles];
                      next[idx] = { ...next[idx], bio: e.target.value };
                      setConfig({ ...config, doctorProfiles: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />

                  <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={Boolean(doc.hidden)}
                      onChange={(e) => {
                        const next = [...config.doctorProfiles];
                        next[idx] = { ...next[idx], hidden: e.target.checked };
                        setConfig({ ...config, doctorProfiles: next });
                      }}
                    />
                    Hide this card from public landing page
                  </label>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Hero & Stats */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Hero Banner</h3>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Main Headline</label>
            <input
              type="text"
              value={config.heroTitle}
              onChange={(e) => setConfig({ ...config, heroTitle: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Subtitle</label>
            <textarea
              rows={3}
              value={config.heroSubtitle}
              onChange={(e) => setConfig({ ...config, heroSubtitle: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Green Stats Counter Band</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Doctors Count (+)
              </label>
              <input
                type="number"
                min={0}
                value={config.doctorsCount}
                onChange={(e) =>
                  setConfig({ ...config, doctorsCount: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Doctors Label
              </label>
              <input
                type="text"
                value={config.doctorsLabel}
                onChange={(e) => setConfig({ ...config, doctorsLabel: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Patients Count (+)
              </label>
              <input
                type="number"
                min={0}
                value={config.patientsCount}
                onChange={(e) =>
                  setConfig({ ...config, patientsCount: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Patients Label
              </label>
              <input
                type="text"
                value={config.patientsLabel}
                onChange={(e) => setConfig({ ...config, patientsLabel: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. Visit Us, Contact & Footer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-slate-900">Visit Us, Contact &amp; Footer</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Clinic Address</label>
            <input
              type="text"
              value={config.clinicAddress}
              onChange={(e) => setConfig({ ...config, clinicAddress: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Phone Number</label>
            <input
              type="text"
              value={config.clinicPhone}
              onChange={(e) => setConfig({ ...config, clinicPhone: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Opening Hours</label>
            <input
              type="text"
              value={config.clinicHours}
              onChange={(e) => setConfig({ ...config, clinicHours: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email Address</label>
            <input
              type="text"
              value={config.clinicEmail}
              onChange={(e) => setConfig({ ...config, clinicEmail: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Footer Tagline</label>
            <input
              type="text"
              value={config.footerTagline}
              onChange={(e) => setConfig({ ...config, footerTagline: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Designer Credit Name
            </label>
            <input
              type="text"
              value={config.designerName}
              onChange={(e) => setConfig({ ...config, designerName: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>
      </section>

      {/* 4. Three Calm Steps */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="max-w-sm">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            How It Works Heading
          </label>
          <input
            type="text"
            value={config.stepsHeading}
            onChange={(e) => setConfig({ ...config, stepsHeading: e.target.value })}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold"
          />
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {config.steps.map((step, idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-bold text-teal-700">Step {idx + 1}</div>
              <input
                type="text"
                value={step.title}
                onChange={(e) => {
                  const next = [...config.steps];
                  next[idx] = { ...next[idx], title: e.target.value };
                  setConfig({ ...config, steps: next });
                }}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-semibold"
              />
              <textarea
                rows={2}
                value={step.description}
                onChange={(e) => {
                  const next = [...config.steps];
                  next[idx] = { ...next[idx], description: e.target.value };
                  setConfig({ ...config, steps: next });
                }}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
