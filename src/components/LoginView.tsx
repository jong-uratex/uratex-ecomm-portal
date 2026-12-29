import { FormEvent, useState } from 'react';
import {
  Boxes,
  Eye,
  EyeOff,
  MessageSquareText,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import loginBackdrop from '../assets/images/login_backdrop_1798537611116.jpg';
import { STORE_DOMAIN } from '../data/seedData';

const REMEMBERED_EMAIL_KEY = 'uratex_remembered_email';

interface LoginViewProps {
  onLogin: (email: string, password: string) => Promise<void>;
  notice?: string | null;
}

const PORTAL_HIGHLIGHTS = [
  {
    icon: PackageCheck,
    title: 'Orders & Fulfillment',
    description: 'Manage Shopify orders, dispatch manifests, and live tracking.',
  },
  {
    icon: MessageSquareText,
    title: 'Customer Support Desk',
    description: 'Coordinate inquiries, SLA timers, and canned replies.',
  },
  {
    icon: RotateCcw,
    title: 'Returns & Warranty RMA',
    description: 'Review claims, approvals, and replacement dispatches.',
  },
  {
    icon: Boxes,
    title: 'Inventory & Hub Transfers',
    description: 'Monitor SKUs, stock adjustments, and cycle count audits.',
  },
];

function readRememberedEmail(): string {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

export function LoginView({ onLogin, notice }: LoginViewProps) {
  const initialEmail = readRememberedEmail();
  const [email, setEmail] = useState(initialEmail);
  const [rememberMe, setRememberMe] = useState(Boolean(initialEmail));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    setError(null);
    setSubmitting(true);
    try {
      try {
        if (rememberMe && trimmedEmail) {
          localStorage.setItem(REMEMBERED_EMAIL_KEY, trimmedEmail);
        } else {
          localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        }
      } catch {
        // Ignore storage errors in restricted browser contexts.
      }
      await onLogin(trimmedEmail, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-white text-slate-900">
      {/* Left: Sign-in form */}
      <div className="flex flex-col justify-center items-center px-6 sm:px-10 py-12 bg-[#FAFAFA]">
        <div className="w-full max-w-[380px]">
          <div className="text-center">
            <div className="inline-flex items-center gap-2.5 text-[#0B3B8C]">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#0B3B8C] text-white shadow-xs">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <span className="font-display text-xl font-bold tracking-tight">
                Uratex Ecomm
              </span>
            </div>

            <h1 className="mt-8 text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900">
              Welcome back
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Please enter your details.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              className="mt-6 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs"
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-6 px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
            >
              {error}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-7 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                autoFocus={!initialEmail}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@uratex.com.ph"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C] transition-colors"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  autoFocus={Boolean(initialEmail)}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-[#0B3B8C] focus:ring-[#0B3B8C]/25"
                />
                Remember me
              </label>

              <button
                type="button"
                onClick={() => setShowForgotHelp((prev) => !prev)}
                className="text-xs font-medium text-slate-700 underline underline-offset-2 hover:text-[#0B3B8C] transition-colors"
              >
                Forgot password
              </button>
            </div>

            {showForgotHelp && (
              <div
                role="note"
                className="px-3.5 py-2.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700 leading-relaxed"
              >
                Password resets are handled by your portal administrator under{' '}
                <span className="font-medium text-slate-900">Users &amp; Roles</span>. Reach out to your
                team admin for a temporary password.
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg shadow-xs transition-colors disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed mt-1"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-500">
            Don&apos;t have an account?{' '}
            <span className="font-medium text-slate-700">Contact your portal admin</span>
          </p>
          <p className="mt-2 text-center text-[11px] font-mono text-slate-400">
            {STORE_DOMAIN}
          </p>
        </div>
      </div>

      {/* Right: Atmospheric showcase panel */}
      <div className="hidden lg:flex relative overflow-hidden bg-slate-950">
        <img
          src={loginBackdrop}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center scale-[1.04] blur-[3px] brightness-[0.82]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-slate-950/30 via-slate-950/60 to-slate-950/92"
        />

        <div className="relative z-10 w-full flex flex-col justify-center px-12 xl:px-16 py-12">
          <div className="max-w-md w-full mx-auto divide-y divide-white/12">
            {PORTAL_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-center gap-4 py-5 first:pt-0 last:pb-0">
                  <div className="w-11 h-11 rounded-lg bg-white/12 border border-white/15 backdrop-blur-sm flex items-center justify-center text-white shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white tracking-tight">
                      {item.title}
                    </p>
                    <p className="text-xs text-white/70 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
