import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDriveUpload,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { authFetch, generateStrongPassword } from '../lib/firebase';
import { parseApiJson } from '../lib/apiClient';
import {
  refreshBackendJwt,
  subscribeBackendSession,
  type BackendSessionInfo,
} from '../lib/apiSession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallControls';
import firebaseConfig from '../lib/firebaseProjectConfig';
import type { DemoStateConfig, UserProfile, UserRole } from '../types/lms';
import type { WorkspaceBackupPayload } from '../services/migrationService';

interface SettingsViewProps {
  profile: UserProfile;
  hasPasswordLogin: boolean;
  customOnlyMode?: boolean;
  demoState: DemoStateConfig | null;
  counts: {
    subjects: number;
    users: number;
    lessons: number;
    tasks: number;
    timetableSlots: number;
    chatRooms: number;
  };
  onLoadDemoData: () => Promise<string>;
  onRemoveDemoData: (includeCapsCatalog: boolean) => Promise<string>;
  onExportBackup: () => Promise<{ payload: WorkspaceBackupPayload; totalDocs: number }>;
  onImportBackup: (payload: WorkspaceBackupPayload) => Promise<string>;
  onChangeAccountPassword: (newPassword: string, currentPassword?: string) => Promise<'updated' | 'linked'>;
}

export function SettingsView({
  profile,
  hasPasswordLogin,
  customOnlyMode = false,
  demoState,
  counts,
  onLoadDemoData,
  onRemoveDemoData,
  onExportBackup,
  onImportBackup,
  onChangeAccountPassword,
}: SettingsViewProps) {
  const isAdmin = profile.role === 'admin';
  const isStaff = profile.role === 'admin' || profile.role === 'teacher';
  const { isInstalled } = usePWAInstall();

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);

  // Demo Data Controls State
  const [demoBusy, setDemoBusy] = useState<'load' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [includeCapsCatalog, setIncludeCapsCatalog] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  // Backup / Migration State
  const [migrationBusy, setMigrationBusy] = useState<'export' | 'import' | null>(null);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  // Supabase Storage Status
  const [storageStatus, setStorageStatus] = useState<{
    loading: boolean;
    configured: boolean;
    bucket: string;
    materialsBucket: string;
  }>({
    loading: isStaff,
    configured: false,
    bucket: 'ithuteng-videos',
    materialsBucket: 'ithuteng-materials',
  });

  // Node.js JWT Session State
  const [jwtSession, setJwtSession] = useState<BackendSessionInfo | null>(null);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [jwtNotice, setJwtNotice] = useState<string | null>(null);
  const [jwtError, setJwtError] = useState<string | null>(null);

  // Custom Backend Account Provisioning (Admin Only)
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [customRole, setCustomRole] = useState<UserRole>('teacher');
  const [customPasscode, setCustomPasscode] = useState('');
  const [savingCustomUser, setSavingCustomUser] = useState(false);

  // Account Password State
  const [currentPw, setCurrentPw] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [pinErr, setPinErr] = useState<string | null>(null);

  useEffect(() => {
    return subscribeBackendSession((session) => {
      setJwtSession(session);
    });
  }, []);

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await authFetch('/api/videos/storage-status');
        const data = await parseApiJson<{
          configured?: boolean;
          bucket?: string;
          videosBucket?: string;
          materialsBucket?: string;
          error?: string;
        }>(res, 'Unable to inspect video storage');
        if (!res.ok) throw new Error(data.error || 'Unable to inspect video storage');
        if (!cancelled) {
          setStorageStatus({
            loading: false,
            configured: Boolean(data.configured),
            bucket: data.videosBucket || data.bucket || 'ithuteng-videos',
            materialsBucket: data.materialsBucket || 'ithuteng-materials',
          });
        }
      } catch {
        if (!cancelled) {
          setStorageStatus((prev) => ({ ...prev, loading: false }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isStaff]);

  const handleRotateJwt = async () => {
    setRotatingToken(true);
    setJwtNotice(null);
    setJwtError(null);
    try {
      const next = await refreshBackendJwt();
      if (!next) {
        throw new Error('Sign in with Google, Email, or Custom Backend credentials to rotate JWT tokens.');
      }
      setJwtNotice('Node.js HS256 JWT access & refresh tokens rotated successfully.');
    } catch (err) {
      setJwtError(err instanceof Error ? err.message : 'Unable to rotate session token.');
    } finally {
      setRotatingToken(false);
    }
  };

  const handleProvisionCustomUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setJwtNotice(null);
    setJwtError(null);
    if (customPasscode.length < 8) {
      setJwtError('Custom backend passcode must be at least 8 characters long.');
      return;
    }
    setSavingCustomUser(true);
    try {
      const res = await authFetch('/api/auth/register-portal-user', {
        method: 'POST',
        body: JSON.stringify({
          email: customEmail.trim().toLowerCase(),
          fullName: customName.trim(),
          role: customRole,
          password: customPasscode,
        }),
      });
      const data = await parseApiJson<{ error?: string; email?: string; role?: string }>(
        res,
        'Failed to provision custom backend credentials.'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Failed to provision custom backend credentials.');
      }
      setJwtNotice(
        `Custom scrypt backend credentials provisioned for ${data.email} (${data.role}).`
      );
      setCustomEmail('');
      setCustomName('');
      setCustomPasscode('');
    } catch (err) {
      setJwtError(err instanceof Error ? err.message : 'Provisioning failed.');
    } finally {
      setSavingCustomUser(false);
    }
  };

  const handleLoadDemo = async () => {
    setDemoBusy('load');
    setDemoNotice(null);
    setDemoError(null);
    setConfirmRemove(false);
    try {
      const msg = await onLoadDemoData();
      setDemoNotice(msg);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Failed to load demo data.');
    } finally {
      setDemoBusy(null);
    }
  };

  const handleRemoveDemo = async () => {
    setDemoBusy('remove');
    setDemoNotice(null);
    setDemoError(null);
    try {
      const msg = await onRemoveDemoData(includeCapsCatalog);
      setDemoNotice(msg);
      setConfirmRemove(false);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Failed to remove demo data.');
    } finally {
      setDemoBusy(null);
    }
  };

  const handleExportJson = async () => {
    setMigrationBusy('export');
    setMigrationNotice(null);
    setMigrationError(null);
    try {
      const { payload, totalDocs } = await onExportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ithuteng-backup-${firebaseConfig.projectId}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMigrationNotice(`Exported ${totalDocs} documents from "${firebaseConfig.projectId}".`);
    } catch (err) {
      setMigrationError(err instanceof Error ? err.message : 'Failed to export database backup.');
    } finally {
      setMigrationBusy(null);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMigrationBusy('import');
    setMigrationNotice(null);
    setMigrationError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceBackupPayload;
      const msg = await onImportBackup(parsed);
      setMigrationNotice(msg);
    } catch (err) {
      setMigrationError(err instanceof Error ? err.message : 'Failed to import backup JSON.');
    } finally {
      setMigrationBusy(null);
    }
  };

  const sendLocalPushAlert = async (title: string, body: string) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const options: NotificationOptions = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    };
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(title, options);
          return;
        }
      } catch {
        // Fallback to Notification constructor
      }
    }
    new Notification(title, options);
  };

  const handleEnableNotifications = async () => {
    setNotifFeedback(null);
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      setNotifFeedback('This browser does not support device notifications.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        await sendLocalPushAlert(
          'Ithuteng Alerts Enabled',
          'You will receive notifications for new lessons, quizzes, group messages, and fees.'
        );
        setNotifFeedback('Device push notifications are enabled on this device.');
      } else if (perm === 'denied') {
        setNotifFeedback(
          'Notifications are blocked in your browser site settings. Allow notifications in browser permissions to enable alerts.'
        );
      }
    } catch {
      setNotifFeedback('Unable to request notification permission.');
    }
  };

  const handleTestNotification = async () => {
    setNotifFeedback(null);
    if (notifPermission !== 'granted') return;
    await sendLocalPushAlert(
      'Ithuteng Extra Lessons',
      'Test notification: your device is ready to receive instant updates.'
    );
    setNotifFeedback('Test alert sent to your device.');
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg(null);
    setPinErr(null);
    if (pin.length < 6) {
      setPinErr('Password must be at least 6 characters long.');
      return;
    }
    if (pin !== confirmPin) {
      setPinErr('Passwords do not match.');
      return;
    }
    setSavingPin(true);
    try {
      const outcome = await onChangeAccountPassword(pin, currentPw || undefined);
      setCurrentPw('');
      setPin('');
      setConfirmPin('');
      setPinMsg(
        outcome === 'linked'
          ? 'Email & Password sign-in has been linked to your account!'
          : 'Your login password has been updated.'
      );
    } catch (err) {
      setPinErr(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <p className="text-xs font-medium text-[#25A89A]">
          Ithuteng Extra Lessons · 1029 Kokotela ANC, Lawley 2, 1824
        </p>
        <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
          Portal Settings
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage your Node.js JWT session security, custom credentials, video storage status, and demonstration data controls.
        </p>
      </div>

      {/* Mobile App Installation (PWA) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-[#EBF2FC] text-[#2457A6] shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Mobile App Installation (Phone App Drawer)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              {isInstalled
                ? 'Ithuteng Extra Lessons is installed and running as a standalone mobile app on this device.'
                : 'Install Ithuteng Extra Lessons as a standalone mobile app so learners, parents, and teachers can open it straight from their phone’s app section or home screen.'}
            </p>
          </div>
        </div>
        {isInstalled ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold shrink-0">
            <CheckCircle2 className="w-4 h-4" />
            <span>Installed on Device</span>
          </span>
        ) : (
          <div className="shrink-0">
            <PWAInstallButton variant="teal" showFallbackGuide />
          </div>
        )}
      </div>

      {/* Device & Push Notifications */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#E8F7F5] text-[#25A89A] shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Device &amp; Push Notifications
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Receive instant alerts when new lessons or quizzes are added for your grade and subjects, when group messages arrive, or when tuition fee reminders are issued.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {notifPermission === 'granted' ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Alerts Enabled</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleTestNotification()}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#26334A] hover:bg-slate-50 cursor-pointer"
                >
                  Send Test Alert
                </button>
              </>
            ) : notifPermission === 'unsupported' ? (
              <span className="px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold">
                Not Supported
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void handleEnableNotifications()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-semibold hover:bg-[#1D4687] cursor-pointer"
              >
                <BellRing className="w-4 h-4" />
                <span>
                  {notifPermission === 'denied' ? 'Retry Notification Permission' : 'Enable Push Notifications'}
                </span>
              </button>
            )}
          </div>
        </div>
        {notifFeedback && (
          <p className="text-xs bg-[#F6F8FC] border border-slate-200 text-[#26334A] rounded-xl px-3.5 py-2.5">
            {notifFeedback}
          </p>
        )}
      </div>

      {/* Node.js Backend Security & JWT Session */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#E8F7F5] text-[#25A89A] shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Node.js Backend Security &amp; JWT Session
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                API requests are protected by server-signed HS256 JWT tokens stored strictly in memory with sliding-window rate limiting and scrypt credential hashing.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={rotatingToken || !jwtSession}
            onClick={() => void handleRotateJwt()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#26334A] hover:bg-slate-50 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotatingToken ? 'animate-spin' : ''}`} />
            <span>{rotatingToken ? 'Rotating...' : 'Rotate Session Token'}</span>
          </button>
        </div>

        {customOnlyMode && (
          <div className="bg-blue-50 border border-blue-200 text-[#2457A6] rounded-xl px-4 py-3 text-xs">
            Signed in via Custom Backend (JWT) session. Sign in with Google or Firebase Email anytime to connect live Firestore database synchronization.
          </div>
        )}

        {jwtNotice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{jwtNotice}</span>
          </div>
        )}

        {jwtError && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs">
            {jwtError}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-[#F6F8FC] rounded-xl p-3">
            <p className="text-[11px] text-slate-500">Token Verification</p>
            <p className="text-xs font-semibold text-emerald-700 mt-1">
              {jwtSession ? 'HS256 JWT Active' : 'Pending Exchange'}
            </p>
          </div>
          <div className="bg-[#F6F8FC] rounded-xl p-3">
            <p className="text-[11px] text-slate-500">Auth Method</p>
            <p className="text-xs font-semibold text-[#26334A] mt-1">
              {jwtSession?.authSource === 'custom_jwt' ? 'Custom Scrypt Auth' : 'Firebase + JWT'}
            </p>
          </div>
          <div className="bg-[#F6F8FC] rounded-xl p-3">
            <p className="text-[11px] text-slate-500">Backend Role</p>
            <p className="text-xs font-semibold text-[#2457A6] capitalize mt-1">
              {jwtSession?.role || profile.role}
            </p>
          </div>
          <div className="bg-[#F6F8FC] rounded-xl p-3">
            <p className="text-[11px] text-slate-500">Token Expires</p>
            <p className="text-xs font-mono font-medium text-[#26334A] mt-1">
              {jwtSession?.expiresAtIso
                ? new Date(jwtSession.expiresAtIso).toLocaleTimeString()
                : 'On next API call'}
            </p>
          </div>
        </div>

        {isAdmin && (
          <form
            onSubmit={(e) => void handleProvisionCustomUser(e)}
            className="border-t border-slate-100 pt-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#26334A]">
                Provision Custom Backend Login (Scrypt + JWT)
              </p>
              <button
                type="button"
                onClick={() => setCustomPasscode(generateStrongPassword(12))}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2457A6] hover:underline cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Generate Passcode</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="email"
                required
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
                placeholder="user@ithuteng.co.za"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Full Name"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <select
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value as UserRole)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                <option value="teacher">Teacher</option>
                <option value="learner">Learner</option>
                <option value="parent">Parent</option>
                <option value="admin">Admin</option>
              </select>
              <input
                type="text"
                required
                value={customPasscode}
                onChange={(e) => setCustomPasscode(e.target.value)}
                placeholder="Passcode (min 8 chars)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={savingCustomUser}
                className="px-4 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-semibold hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
              >
                {savingCustomUser ? 'Saving...' : 'Provision User'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Admin Demo Data Management */}
      {isAdmin && !customOnlyMode && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-[#EBF2FC] text-[#2457A6] shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-semibold text-lg text-[#26334A]">
                  Demo Users &amp; Demo Data
                </h2>
                <p className="text-xs text-slate-600 mt-1 max-w-2xl">
                  Load sample South African CAPS Grade R–12 learners, teachers, parents, study tasks, timetables, YouTube/Facebook demo video lessons, and conversations—or remove all demo records when preparing for live learners. Your own custom-created users, lessons, and subjects are preserved.
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                demoState?.demoRemovedByAdmin
                  ? 'bg-slate-100 text-slate-600'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {demoState?.demoRemovedByAdmin ? 'Demo Data Removed' : 'Demo Pack Active'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Subjects', val: counts.subjects },
              { label: 'Directory Users', val: counts.users },
              { label: 'Lessons & Videos', val: counts.lessons },
              { label: 'Student Tasks', val: counts.tasks },
              { label: 'Timetable Slots', val: counts.timetableSlots },
              { label: 'Chat Channels', val: counts.chatRooms },
            ].map((item) => (
              <div key={item.label} className="bg-[#F6F8FC] rounded-xl p-3">
                <p className="text-[11px] text-slate-500">{item.label}</p>
                <p className="font-display text-lg font-bold text-[#26334A] mt-0.5 tabular-nums">
                  {item.val}
                </p>
              </div>
            ))}
          </div>

          {demoNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{demoNotice}</span>
            </div>
          )}

          {demoError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
              {demoError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={demoBusy !== null}
              onClick={() => void handleLoadDemo()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] transition-colors cursor-pointer disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              <span>{demoBusy === 'load' ? 'Loading Demo Data...' : 'Load Demo Data'}</span>
            </button>

            {!confirmRemove ? (
              <button
                type="button"
                disabled={demoBusy !== null}
                onClick={() => setConfirmRemove(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm font-medium hover:bg-red-100 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-4 h-4" />
                <span>Remove Demo Data</span>
              </button>
            ) : (
              <div className="w-full bg-red-50/70 border border-red-200 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-red-900">
                  Confirm removing demo users and demo activity from Firestore?
                </p>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCapsCatalog}
                    onChange={(e) => setIncludeCapsCatalog(e.target.checked)}
                  />
                  <span>
                    Also remove seeded CAPS Grade R–12 subject catalog &amp; grade bundles (leave unchecked to keep CAPS subjects ready)
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={demoBusy !== null}
                    onClick={() => void handleRemoveDemo()}
                    className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer disabled:opacity-60"
                  >
                    {demoBusy === 'remove' ? 'Removing Demo Data...' : 'Yes, Remove Demo Data'}
                  </button>
                  <button
                    type="button"
                    disabled={demoBusy !== null}
                    onClick={() => setConfirmRemove(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Firebase Project & Data Migration */}
      {isAdmin && !customOnlyMode && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Connected Firebase Project &amp; Data Migration
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Export all current Firestore collections as a JSON backup before switching Firebase projects, or import a backup into the active Firestore database.
              </p>
            </div>
            <div className="text-right text-xs font-mono bg-[#F6F8FC] border border-slate-200 rounded-xl px-3.5 py-2 shrink-0">
              <div className="text-[#26334A] font-semibold">Project: {firebaseConfig.projectId}</div>
              <div className="text-slate-500">DB: {firebaseConfig.firestoreDatabaseId}</div>
            </div>
          </div>

          {migrationNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{migrationNotice}</span>
            </div>
          )}

          {migrationError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
              {migrationError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={migrationBusy !== null}
              onClick={() => void handleExportJson()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>{migrationBusy === 'export' ? 'Exporting Backup...' : 'Export All Data (.json)'}</span>
            </button>

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#25A89A] text-[#25A89A] bg-[#E8F7F5]/60 text-sm font-medium hover:bg-[#E8F7F5] cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{migrationBusy === 'import' ? 'Importing Backup...' : 'Import Backup (.json)'}</span>
              <input
                type="file"
                accept="application/json,.json"
                disabled={migrationBusy !== null}
                onChange={(e) => void handleImportJson(e)}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      )}

      {/* Video Storage Status (Supabase) for Teachers & Admins */}
      {isStaff && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-[#E8F7F5] text-[#25A89A] shrink-0">
                <HardDriveUpload className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Supabase Storage (Materials &amp; Videos)
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Teachers and administrators can paste YouTube/Facebook links anytime, or upload PDFs/images (bucket: <span className="font-mono">{storageStatus.materialsBucket}</span>) and MP4/WebM/MOV videos (bucket: <span className="font-mono">{storageStatus.bucket}</span>) directly to Supabase Storage.
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                storageStatus.loading
                  ? 'bg-slate-100 text-slate-500'
                  : storageStatus.configured
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {storageStatus.loading
                ? 'Checking...'
                : storageStatus.configured
                ? 'Supabase Connected'
                : 'Awaiting Supabase Secrets'}
            </span>
          </div>
          {!storageStatus.loading && !storageStatus.configured && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              To enable persistent database accounts and file uploads, set server environment variables{' '}
              <span className="font-mono font-semibold">SUPABASE_URL</span> and{' '}
              <span className="font-mono font-semibold">SUPABASE_SECRET_KEY</span> (or{' '}
              <span className="font-mono font-semibold">SUPABASE_SERVICE_ROLE_KEY</span>) and optional{' '}
              <span className="font-mono font-semibold">SUPABASE_MATERIALS_BUCKET</span> /{' '}
              <span className="font-mono font-semibold">SUPABASE_VIDEOS_BUCKET</span> on your backend server. YouTube and Facebook lesson links work immediately.
            </p>
          )}
        </div>
      )}

      {/* Account Profile & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-[#2457A6]" />
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Provisioned Account Details
            </h2>
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-slate-500">Full Name</span>
              <span className="font-medium text-[#26334A]">{profile.fullName}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-slate-500">Google Email</span>
              <span className="font-medium text-[#26334A]">{profile.email}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-slate-500">Assigned Role (Locked)</span>
              <span className="font-semibold text-[#2457A6] capitalize flex items-center gap-1">
                <ShieldCheck className="w-4 h-4" />
                {profile.role}
              </span>
            </div>
            {profile.grade && (
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-500">Grade / Phase</span>
                <span className="font-medium text-[#26334A]">
                  {profile.grade}
                  {profile.schoolPhase ? ` · ${profile.schoolPhase}` : ''}
                </span>
              </div>
            )}
          </div>
        </div>

        {!customOnlyMode ? (
          <form
            onSubmit={(e) => void handlePasscodeSubmit(e)}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#25A89A]" />
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  {hasPasswordLogin ? 'Change Login Password' : 'Create Email & Password Login'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  const generated = generateStrongPassword(12);
                  setPin(generated);
                  setConfirmPin(generated);
                  setShowPw(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#2457A6] text-[#2457A6] text-xs font-semibold hover:bg-[#EBF2FC] cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Generate Password</span>
              </button>
            </div>
            {pinMsg && (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {pinMsg}
              </p>
            )}
            {pinErr && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {pinErr}
              </p>
            )}
            {hasPasswordLogin && (
              <input
                type={showPw ? 'text' : 'password'}
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                placeholder="Current password (recommended)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            )}
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="New password (min 6 characters)"
                className="w-full rounded-xl border border-slate-200 pl-3.5 pr-10 py-2.5 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPw((p) => !p)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <input
              type={showPw ? 'text' : 'password'}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              placeholder="Confirm new password"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingPin}
                className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
              >
                {savingPin
                  ? 'Saving...'
                  : hasPasswordLogin
                  ? 'Update Password'
                  : 'Set Email & Password'}
              </button>
              {pin && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(pin);
                    setPinMsg('Generated password copied to clipboard.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:text-[#2457A6] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#25A89A]" />
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Custom Backend Credentials Active
              </h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your current session uses custom scrypt credentials verified by the Node.js backend and authorized via HS256 JWT tokens stored only in memory.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
