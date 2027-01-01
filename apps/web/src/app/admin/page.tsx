'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  CalendarDays,
  DollarSign,
  Globe,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Pill,
  Settings,
  Stethoscope,
  Tv,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiFetch,
  getActiveTenantId,
  getStoredUser,
  logoutSession,
  setActiveTenantId,
} from '@/lib/api';
import { AuthGuard } from '@/components/AuthGuard';
import { AdminOverviewTab } from '@/components/admin/AdminOverviewTab';
import { TenantsTab } from '@/components/admin/TenantsTab';
import { BranchesTab } from '@/components/admin/BranchesTab';
import { StaffUsersTab } from '@/components/admin/StaffUsersTab';
import { DoctorsSchedulesTab } from '@/components/admin/DoctorsSchedulesTab';
import { FinancesTab } from '@/components/admin/FinancesTab';
import { SettlementsTab } from '@/components/admin/SettlementsTab';
import { DailyClosingTab } from '@/components/admin/DailyClosingTab';
import { SettingsAuditTab } from '@/components/admin/SettingsAuditTab';
import { InventoryTab } from '@/components/admin/InventoryTab';
import { PharmacyTab } from '@/components/admin/PharmacyTab';

type TabId =
  | 'overview'
  | 'tenants'
  | 'branches'
  | 'users'
  | 'doctors'
  | 'inventory'
  | 'pharmacy'
  | 'finances'
  | 'settlements'
  | 'closing'
  | 'settings'
  | 'audit';

interface NavItem {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: string[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'tenants', label: 'Tenants (SaaS)', icon: Globe, roles: ['SUPER_ADMIN'] },
  { id: 'branches', label: 'Branches', icon: Building2, roles: ['SUPER_ADMIN', 'CLINIC_OWNER'] },
  { id: 'users', label: 'Staff & Roles', icon: Users, roles: ['SUPER_ADMIN', 'CLINIC_OWNER'] },
  {
    id: 'doctors',
    label: 'Doctors & Schedules',
    icon: CalendarDays,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER'],
  },
  {
    id: 'inventory',
    label: 'Inventory & Stock',
    icon: Package,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER', 'PHARMACIST', 'RECEPTIONIST'],
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy Billing & Reports',
    icon: Pill,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER', 'PHARMACIST'],
  },
  {
    id: 'finances',
    label: 'Finances & Refunds',
    icon: DollarSign,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER'],
  },
  {
    id: 'settlements',
    label: 'Doctor Settlements',
    icon: Wallet,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER', 'DOCTOR'],
  },
  {
    id: 'closing',
    label: 'Daily Closing',
    icon: Lock,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER', 'RECEPTIONIST'],
  },
  {
    id: 'settings',
    label: 'Settings & Printers',
    icon: Settings,
    roles: ['SUPER_ADMIN', 'CLINIC_OWNER'],
  },
  { id: 'audit', label: 'Audit Logs', icon: History, roles: ['SUPER_ADMIN', 'CLINIC_OWNER'] },
];

function AdminPortalContent() {
  const [user, setUser] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [visitedTabs, setVisitedTabs] = useState<Set<TabId>>(() => new Set(['overview']));
  const [tenants, setTenants] = useState<any[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [entitlements, setEntitlements] = useState<any>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function selectTab(tab: TabId) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }

  useEffect(() => {
    const stored = getStoredUser();
    setUser(stored);
    const savedTenant = getActiveTenantId();
    if (savedTenant) setSelectedTenantId(savedTenant);
    const urlTab = new URLSearchParams(window.location.search).get('tab') as TabId | null;
    if (urlTab && NAV_ITEMS.some((item) => item.id === urlTab)) {
      selectTab(urlTab);
    } else if ((stored?.roles || []).includes('PHARMACIST')) {
      selectTab('pharmacy');
    }
  }, []);

  const roles: string[] = user?.roles || [];
  const isSuperAdmin = roles.includes('SUPER_ADMIN');

  async function refreshTenants() {
    if (!isSuperAdmin) return;
    try {
      const list = await apiFetch<any[]>('/tenants');
      setTenants(list);
      if (list.length > 0 && !getActiveTenantId()) {
        setActiveTenantId(list[0].id);
        setSelectedTenantId(list[0].id);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (isSuperAdmin) {
      refreshTenants();
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    apiFetch('/inventory/entitlements')
      .then(setEntitlements)
      .catch(() => setEntitlements(null));
  }, [selectedTenantId]);

  const visibleNav = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (item.roles && !roles.some((r) => item.roles!.includes(r))) {
        return false;
      }
      if (!isSuperAdmin && entitlements) {
        if (item.id === 'pharmacy' && !entitlements.pharmacyEnabled) return false;
        if (
          item.id === 'inventory' &&
          roles.includes('RECEPTIONIST') &&
          !roles.includes('CLINIC_OWNER') &&
          !entitlements.receptionStockViewEnabled &&
          !entitlements.receptionStockUpdateEnabled
        ) {
          return false;
        }
      }
      return true;
    });
  }, [roles, isSuperAdmin, entitlements]);

  function handleSelectTenant(tenantId: string) {
    setActiveTenantId(tenantId);
    setSelectedTenantId(tenantId);
  }

  const tenantKey = selectedTenantId || user?.tenantId || 'default';
  const canOpenReception = roles.some((r) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER', 'RECEPTIONIST'].includes(r),
  );
  const canOpenDoctor = roles.some((r) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER', 'DOCTOR'].includes(r),
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white">
            <Stethoscope className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">Clinic Admin</div>
            <div className="text-[11px] text-slate-500">All-Role Control Portal</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {!(roles.includes('PHARMACIST') && !isSuperAdmin && !roles.includes('CLINIC_OWNER')) && (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Operations
              </div>
              {canOpenReception && (
                <Link
                  href="/reception"
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Users className="h-4 w-4 text-teal-600" /> Reception Desk
                </Link>
              )}
              {canOpenDoctor && (
                <Link
                  href="/doctor"
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Stethoscope className="h-4 w-4 text-teal-600" /> Doctor Console
                </Link>
              )}
              <Link
                href="/tv"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Tv className="h-4 w-4 text-teal-600" /> Waiting Room TV
              </Link>
              <Link
                href="/"
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CalendarDays className="h-4 w-4 text-teal-600" /> Patient Booking
              </Link>
            </div>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <div className="font-semibold text-slate-900 truncate">{user?.fullName}</div>
            <div className="text-[11px] text-slate-500 truncate">{roles.join(', ')}</div>
          </div>
          <Link
            href="/login"
            onClick={() => {
              void logoutSession();
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" /> Logout
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-3 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {visibleNav.find((n) => n.id === activeTab)?.label || 'Admin Portal'}
              </h1>
              <p className="truncate text-[11px] text-slate-500 sm:text-xs">
                {user?.tenant?.name || 'Platform Administration'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && tenants.length > 0 && (
              <div className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs">
                <Globe className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
                <select
                  value={selectedTenantId || ''}
                  onChange={(e) => handleSelectTenant(e.target.value)}
                  className="max-w-[140px] bg-transparent font-semibold text-indigo-900 focus:outline-none sm:max-w-none"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Link
              href="/login"
              onClick={() => {
                void logoutSession();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white md:hidden"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </Link>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 md:hidden">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === item.id
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Mobile Slide-Over Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-slate-900/45"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white">
                    <Stethoscope className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Clinic Admin</div>
                    <div className="text-[11px] text-slate-500">All-Role Control Portal</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <nav className="flex-1 space-y-1 overflow-y-auto p-3">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                        active
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                {!(roles.includes('PHARMACIST') && !isSuperAdmin && !roles.includes('CLINIC_OWNER')) && (
                  <div className="mt-4 border-t border-slate-200 pt-3">
                    <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Operations
                    </div>
                    {canOpenReception && (
                      <Link
                        href="/reception"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Users className="h-4 w-4 text-teal-600" /> Reception Desk
                      </Link>
                    )}
                    {canOpenDoctor && (
                      <Link
                        href="/doctor"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Stethoscope className="h-4 w-4 text-teal-600" /> Doctor Console
                      </Link>
                    )}
                    <Link
                      href="/tv"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Tv className="h-4 w-4 text-teal-600" /> Waiting Room TV
                    </Link>
                    <Link
                      href="/"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <CalendarDays className="h-4 w-4 text-teal-600" /> Patient Booking
                    </Link>
                  </div>
                )}
              </nav>

              <div className="border-t border-slate-200 p-3">
                <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <div className="truncate font-semibold text-slate-900">{user?.fullName}</div>
                  <div className="truncate text-[11px] text-slate-500">{roles.join(', ')}</div>
                </div>
                <Link
                  href="/login"
                  onClick={() => {
                    void logoutSession();
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" /> Logout
                </Link>
              </div>
            </aside>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-5 lg:p-6">
          {visitedTabs.has('overview') && (
            <div className={activeTab === 'overview' ? '' : 'hidden'}>
              <AdminOverviewTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {isSuperAdmin && visitedTabs.has('tenants') && (
            <div className={activeTab === 'tenants' ? '' : 'hidden'}>
              <TenantsTab
                activeTenantId={selectedTenantId}
                onSelectTenant={handleSelectTenant}
                onTenantsChanged={refreshTenants}
              />
            </div>
          )}
          {visitedTabs.has('branches') && (
            <div className={activeTab === 'branches' ? '' : 'hidden'}>
              <BranchesTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('users') && (
            <div className={activeTab === 'users' ? '' : 'hidden'}>
              <StaffUsersTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('doctors') && (
            <div className={activeTab === 'doctors' ? '' : 'hidden'}>
              <DoctorsSchedulesTab tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('inventory') && (
            <div className={activeTab === 'inventory' ? '' : 'hidden'}>
              <InventoryTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('pharmacy') && (
            <div className={activeTab === 'pharmacy' ? '' : 'hidden'}>
              <PharmacyTab tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('finances') && (
            <div className={activeTab === 'finances' ? '' : 'hidden'}>
              <FinancesTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('settlements') && (
            <div className={activeTab === 'settlements' ? '' : 'hidden'}>
              <SettlementsTab user={user} tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('closing') && (
            <div className={activeTab === 'closing' ? '' : 'hidden'}>
              <DailyClosingTab tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('settings') && (
            <div className={activeTab === 'settings' ? '' : 'hidden'}>
              <SettingsAuditTab mode="settings" tenantKey={tenantKey} />
            </div>
          )}
          {visitedTabs.has('audit') && (
            <div className={activeTab === 'audit' ? '' : 'hidden'}>
              <SettingsAuditTab mode="audit" tenantKey={tenantKey} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function AdminPortalPage() {
  return (
    <AuthGuard allowedRoles={['SUPER_ADMIN', 'CLINIC_OWNER', 'RECEPTIONIST', 'DOCTOR', 'PHARMACIST']}>
      <AdminPortalContent />
    </AuthGuard>
  );
}
