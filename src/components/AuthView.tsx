import { useState, type FormEvent } from 'react';
import { ShieldCheck, ArrowRight, AlertCircle, KeyRound } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { ACADEMIC_YEARS, type DepartmentItem, type PublicUser } from '../../shared/types.ts';

interface PublicConfig {
  institution: string;
  departments: DepartmentItem[];
  settings: {
    allowedEmailDomains: string[];
    requireAdminApprovalForPosts: boolean;
  };
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
}

interface AuthViewProps {
  config: PublicConfig;
  onAuthenticated: (user: PublicUser) => void;
  onConfigReload: () => void;
}

export function AuthView({ config, onAuthenticated, onConfigReload }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'admin-setup'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration fields
  const [name, setName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState(config.departments[0]?.name || '');
  const [academicYear, setAcademicYear] = useState<string>(ACADEMIC_YEARS[0]);
  const [password, setPassword] = useState('');
  const [registerAsAdmin, setRegisterAsAdmin] = useState(false);
  const [adminPasscode, setAdminPasscode] = useState('');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload = {
        name,
        regNumber,
        email,
        department: department || config.departments[0]?.name || 'General',
        academicYear,
        password,
        role: registerAsAdmin ? 'admin' : 'student',
        adminPasscode: registerAsAdmin ? adminPasscode : undefined,
      };
      const data = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: any) {
      setError(err?.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: PublicUser }>(
        '/api/auth/bootstrap-admin',
        {
          method: 'POST',
          body: JSON.stringify({
            name,
            regNumber: regNumber || 'ADMIN-001',
            email,
            department: department || 'Administration',
            password,
          }),
        }
      );
      setAuthToken(data.token);
      onConfigReload();
      onAuthenticated(data.user);
    } catch (err: any) {
      setError(err?.message || 'Failed to claim initial administrator account.');
    } finally {
      setLoading(false);
    }
  };

  const showBootstrapTab = !config.hasAdmin && !config.adminPasscodeConfigured;

  return (
    <div className="min-h-screen bg-[#080B12] text-[#F5F7FA] flex flex-col lg:flex-row">
      {/* Left Institutional Brand Column */}
      <div className="lg:w-[46%] bg-[#101622] border-b lg:border-b-0 lg:border-r border-white/8 p-8 lg:p-14 flex flex-col justify-between">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#00D4FF]/12 border border-[#00D4FF]/30 text-[#00D4FF]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-[#F5F7FA]">
                Sathyabama CampusRecover
              </div>
              <div className="text-xs text-[#94A3B8]">
                Sathyabama Institute of Science and Technology
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4 lg:pt-10 max-w-md">
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-[#F5F7FA] text-balance">
              Lost Something? Find It on Campus.
            </h1>
            <p className="text-sm lg:text-base leading-relaxed text-[#94A3B8]">
              Report lost belongings, register found items with campus map coordinates, review
              transparent match suggestions, and coordinate secure handovers with fellow students.
            </p>
          </div>

          <div className="space-y-4 border-t border-white/8 pt-6 text-sm text-[#94A3B8] max-w-md">
            <div className="flex items-start gap-3">
              <span className="font-mono text-xs text-[#00D4FF] mt-0.5">01</span>
              <span>Pinpoint lost or found locations directly on the campus map.</span>
            </div>
            <div className="flex items-start gap-3">
              <span className="font-mono text-xs text-[#00D4FF] mt-0.5">02</span>
              <span>Private in-app messaging without exposing personal contact details.</span>
            </div>
            <div className="flex items-start gap-3">
              <span className="font-mono text-xs text-[#00D4FF] mt-0.5">03</span>
              <span>Verified ownership claim workflow from request to safe handover.</span>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs leading-relaxed text-[#94A3B8]/80 max-w-md">
          Campus recovery utility built for Sathyabama Institute of Science and Technology,
          Chennai. Independent platform unless explicitly authorized by university administration.
        </p>
      </div>

      {/* Right Auth Form Column */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md space-y-6">
          {/* Segmented Mode Switch */}
          <div className="flex items-center gap-1 rounded-lg bg-[#101622] p-1 border border-white/8">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Student Register
            </button>
            {showBootstrapTab && (
              <button
                type="button"
                onClick={() => {
                  setMode('admin-setup');
                  setError('');
                }}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'admin-setup'
                    ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                    : 'text-[#94A3B8] hover:text-[#F5F7FA]'
                }`}
              >
                Admin Setup
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3.5 text-xs text-[#F5F7FA]">
              <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4 rounded-xl bg-[#121B2A] border border-white/8 p-6 sm:p-7">
              <div>
                <h2 className="text-xl font-semibold text-[#F5F7FA]">Sign in to your account</h2>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Access your lost & found reports, claims, and campus messages.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Institutional Email
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="name@campus-domain"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">Password</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#00D4FF] px-4 py-2.5 text-sm font-semibold text-[#080B12] hover:bg-[#33DDFF] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4 rounded-xl bg-[#121B2A] border border-white/8 p-6 sm:p-7">
              <div>
                <h2 className="text-xl font-semibold text-[#F5F7FA]">Create Student Account</h2>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Register to report items, verify claims, and message finders.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#94A3B8]">Student Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#94A3B8]">
                    Registration Number
                  </label>
                  <input
                    type="text"
                    required
                    value={regNumber}
                    onChange={(e) => setRegNumber(e.target.value)}
                    placeholder="Register ID"
                    className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm font-mono text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Institutional Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@campus-domain"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                />
                {config.settings.allowedEmailDomains.length > 0 && (
                  <p className="text-[11px] text-[#94A3B8]">
                    Allowed domains: {config.settings.allowedEmailDomains.join(', ')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#94A3B8]">Department</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                  >
                    {config.departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#94A3B8]">Academic Year</label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                  >
                    {ACADEMIC_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              {config.adminPasscodeConfigured && (
                <div className="space-y-2 border-t border-white/8 pt-3">
                  <label className="flex items-center gap-2 text-xs text-[#94A3B8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={registerAsAdmin}
                      onChange={(e) => setRegisterAsAdmin(e.target.checked)}
                      className="rounded border-white/20 bg-[#080B12] text-[#00D4FF]"
                    />
                    <span>Register as authorized Administrator</span>
                  </label>
                  {registerAsAdmin && (
                    <input
                      type="password"
                      required
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      placeholder="Enter administrator passcode"
                      className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                    />
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#00D4FF] px-4 py-2.5 text-sm font-semibold text-[#080B12] hover:bg-[#33DDFF] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <span>{loading ? 'Creating account...' : 'Create Account'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {mode === 'admin-setup' && showBootstrapTab && (
            <form
              onSubmit={handleBootstrapAdmin}
              className="space-y-4 rounded-xl bg-[#121B2A] border border-white/8 p-6 sm:p-7"
            >
              <div className="flex items-start gap-3">
                <KeyRound className="h-5 w-5 text-[#00D4FF] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-lg font-semibold text-[#F5F7FA]">
                    First-Run Administrator Setup
                  </h2>
                  <p className="mt-1 text-xs text-[#94A3B8]">
                    No administrator exists yet. Claim the initial admin account to manage campus
                    zones, departments, and moderation. This option locks automatically once claimed.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Administrator Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Administrator Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@campus-domain"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#94A3B8]">
                  Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create administrator password"
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#00D4FF] px-4 py-2.5 text-sm font-semibold text-[#080B12] hover:bg-[#33DDFF] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Setting up...' : 'Claim Administrator Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
