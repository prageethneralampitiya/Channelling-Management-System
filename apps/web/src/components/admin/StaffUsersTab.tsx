'use client';

import { useEffect, useState } from 'react';
import { Pencil, Plus, Users, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

const ALL_ROLES = ['CLINIC_OWNER', 'RECEPTIONIST', 'DOCTOR'];

export function StaffUsersTab({ user, tenantKey }: Props) {
  const [users, setUsers] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const isSuperAdmin = (user?.roles || []).includes('SUPER_ADMIN');
  const isOwner = (user?.roles || []).includes('CLINIC_OWNER') || isSuperAdmin;
  const assignableRoles = isSuperAdmin
    ? ['SUPER_ADMIN', ...ALL_ROLES, 'PHARMACIST']
    : isOwner
      ? ALL_ROLES
      : ALL_ROLES.filter((r) => r !== 'CLINIC_OWNER');

  const emptyForm = {
    fullName: '',
    email: '',
    mobile: '',
    password: '',
    roleCode: 'RECEPTIONIST',
    branchId: '',
    isActive: true,
  };
  const [form, setForm] = useState(emptyForm);

  async function loadAll() {
    try {
      const [u, b] = await Promise.all([
        apiFetch<any[]>('/users'),
        apiFetch<any[]>('/branches'),
      ]);
      setUsers(u);
      setBranches(b);
    } catch (err: any) {
      setError(err.message || 'Failed to load users');
    }
  }

  useEffect(() => {
    loadAll();
  }, [tenantKey]);

  function openCreate() {
    setEditingId(null);
    setForm({ ...emptyForm, branchId: branches[0]?.id || '' });
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(u: any) {
    setEditingId(u.id);
    setForm({
      fullName: u.fullName || '',
      email: u.email || '',
      mobile: u.mobile || '',
      password: '',
      roleCode: u.userRoles?.[0]?.role?.code || 'RECEPTIONIST',
      branchId: u.userRoles?.[0]?.branch?.id || '',
      isActive: Boolean(u.isActive),
    });
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (editingId) {
        await apiFetch(`/users/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: form.fullName,
            email: form.email,
            mobile: form.mobile,
            password: form.password || undefined,
            roleCode: form.roleCode,
            branchId: form.branchId || null,
            isActive: form.isActive,
          }),
        });
        setSuccess(`User "${form.fullName}" updated.`);
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: form.fullName,
            email: form.email,
            mobile: form.mobile || undefined,
            password: form.password,
            roleCode: form.roleCode,
            branchId: form.branchId || undefined,
          }),
        });
        setSuccess(`User "${form.fullName}" created with role ${form.roleCode}.`);
      }
      setShowForm(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to save user');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Users className="h-5 w-5 text-teal-600" /> Staff &amp; Role Management
          </h2>
          <p className="text-xs text-slate-500">
            Create accounts, assign roles &amp; branches, reset passwords, or deactivate staff.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Add Staff User
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {success}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Staff User' : 'New Staff User'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Full Name *</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mobile</label>
              <input
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Role *</label>
              <select
                value={form.roleCode}
                onChange={(e) => setForm({ ...form, roleCode: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Branch Restriction</label>
              <select
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                {editingId ? 'New Password (blank = keep)' : 'Password (min 6) *'}
              </label>
              <input
                type="password"
                required={!editingId}
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            {editingId && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="accent-teal-600"
                />
                Account Active
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Update User' : 'Create User'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role &amp; Branch</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Login</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{u.fullName}</div>
                  <div className="text-slate-500">
                    {u.email} {u.mobile ? `· ${u.mobile}` : ''}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(u.userRoles || []).map((ur: any) => (
                      <span
                        key={ur.id}
                        className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800"
                      >
                        {ur.role?.code}
                        {ur.branch ? ` @ ${ur.branch.code}` : ''}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      u.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {u.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-500">
                  {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => openEdit(u)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
