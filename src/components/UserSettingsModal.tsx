import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, ShieldCheck, User, X } from 'lucide-react';
import { AuthUser } from '../types/portal';
import { changeOwnPassword, updateOwnProfile } from '../utils/authApi';

interface UserSettingsModalProps {
  open: boolean;
  user: AuthUser;
  initialTab?: 'profile' | 'password';
  onClose: () => void;
  onProfileUpdated: (user: AuthUser, message: string) => void;
  onPasswordUpdated: (message: string) => void;
}

export function UserSettingsModal({
  open,
  user,
  initialTab = 'profile',
  onClose,
  onProfileUpdated,
  onPasswordUpdated,
}: UserSettingsModalProps) {
  const [tab, setTab] = useState<'profile' | 'password'>(initialTab);
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setFullName(user.fullName);
    setEmail(user.email);
    setProfileError('');
    setPwError('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  }, [open, initialTab, user.fullName, user.email]);

  if (!open) return null;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError('');
    const nextName = fullName.trim();
    const nextEmail = email.trim().toLowerCase();
    if (nextName.length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setProfileError('Please enter a valid email address.');
      return;
    }
    setProfileSaving(true);
    try {
      const res = await updateOwnProfile({ fullName: nextName, email: nextEmail });
      onProfileUpdated(res.user, res.message);
      onClose();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to update your account details.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError('');
    if (!currentPassword) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await changeOwnPassword(currentPassword, newPassword);
      onPasswordUpdated(res.message);
      onClose();
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Account settings</h2>
            <p className="text-xs text-slate-500">Update your personal details and password</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account settings"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`pb-2.5 font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'profile'
                ? 'border-[#0B3B8C] text-[#0B3B8C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            Profile details
          </button>
          <button
            type="button"
            onClick={() => setTab('password')}
            className={`pb-2.5 font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'password'
                ? 'border-[#0B3B8C] text-[#0B3B8C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Password
          </button>
        </div>

        {tab === 'profile' ? (
          <form onSubmit={handleSaveProfile} className="p-5 space-y-4">
            {profileError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {profileError}
              </p>
            )}
            <div>
              <label htmlFor="acct-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                Full name
              </label>
              <input
                id="acct-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <div>
              <label htmlFor="acct-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email address
              </label>
              <input
                id="acct-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Assigned role</span>
                <span className="font-semibold text-slate-900">{user.roleName || user.role}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Account status</span>
                <span className="font-medium text-emerald-700">Active</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={profileSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082D6B] disabled:opacity-60"
              >
                {profileSaving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="p-5 space-y-4">
            {pwError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {pwError}
              </p>
            )}
            <div>
              <label htmlFor="acct-cur-pw" className="block text-xs font-medium text-slate-700 mb-1">
                Current password
              </label>
              <div className="relative">
                <input
                  id="acct-cur-pw"
                  type={showPasswords ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-9 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="acct-new-pw" className="block text-xs font-medium text-slate-700 mb-1">
                New password (min 8 characters)
              </label>
              <input
                id="acct-new-pw"
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <div>
              <label htmlFor="acct-cfm-pw" className="block text-xs font-medium text-slate-700 mb-1">
                Confirm new password
              </label>
              <input
                id="acct-cfm-pw"
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Changing your password automatically signs out your other active devices.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082D6B] disabled:opacity-60"
              >
                {pwSaving ? 'Updating...' : 'Update password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
