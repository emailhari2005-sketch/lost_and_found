import { useState, type FormEvent } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import { ACADEMIC_YEARS, type DepartmentItem, type PublicUser } from '../../shared/types.ts';

interface ProfileViewProps {
  user: PublicUser;
  departments: DepartmentItem[];
  onUpdated: (user: PublicUser) => void;
}

export function ProfileView({ user, departments, onUpdated }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [department, setDepartment] = useState(user.department);
  const [academicYear, setAcademicYear] = useState(user.academicYear);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const payload: Record<string, string> = { name, department, academicYear };
      if (newPassword.trim()) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setSuccess('Profile updated successfully.');
    } catch (err: any) {
      setError(err?.message || 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Account Summary Card */}
      <div className="rounded-xl border border-white/8 bg-[#121B2A] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-white/8">
          <div>
            <h2 className="text-lg font-semibold text-[#F5F7FA]">{user.name}</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              {user.department} · {user.academicYear}
            </p>
          </div>
          <div className="text-xs font-mono text-[#00D4FF] uppercase tracking-wider">
            {user.role === 'admin' ? 'Administrator Account' : 'Student Account'}
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 text-xs">
          <div>
            <dt className="text-[#94A3B8]">Registration Number</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[#F5F7FA] tabular-nums">
              {user.regNumber || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[#94A3B8]">Institutional Email</dt>
            <dd className="mt-1 text-sm font-medium text-[#F5F7FA] truncate">
              {user.email || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[#94A3B8]">Member Since</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[#F5F7FA] tabular-nums">
              {formatDateShort(user.createdAt)}
            </dd>
          </div>
        </dl>
      </div>

      {/* Edit Profile Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-white/8 bg-[#121B2A] p-6 space-y-5"
      >
        <h3 className="text-sm font-semibold text-[#F5F7FA]">Update Profile & Password</h3>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3 text-xs text-[#F5F7FA]">
            <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="flex items-center gap-2 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 p-3 text-xs text-[#F5F7FA]">
            <CheckCircle2 className="h-4 w-4 text-[#00D4FF] shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">Department</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
              {!departments.some((d) => d.name === department) && (
                <option value={department}>{department}</option>
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">Academic Year</label>
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
            >
              {ACADEMIC_YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-t border-white/8 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">
              Current Password (only if changing password)
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">
              New Password (min 8 chars)
            </label>
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#00D4FF] px-5 py-2.5 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] disabled:opacity-50 cursor-pointer"
        >
          {saving ? 'Saving Changes...' : 'Save Profile'}
        </button>
      </form>
    </div>
  );
}
