import React, { useState } from 'react';
import {
  LayoutDashboard,
  BookOpen,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Sparkles,
  BarChart3,
  CalendarDays,
  Megaphone,
  MessageSquare,
  Users,
  Wallet,
  Camera,
  HelpCircle,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  BellRing,
} from 'lucide-react';
import type { NavTab, NotificationItem, UserProfile, UserRole } from '../types/lms';
import { IthutengCrestLogo } from './Illustrations';
import { PWAInstallButton } from './PWAInstallControls';

interface AppShellProps {
  profile: UserProfile;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  notifications: NotificationItem[];
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

function getNotificationTimeMs(n: NotificationItem): number {
  const c = n.createdAt as { toMillis?: () => number; seconds?: number } | string | undefined;
  if (c && typeof c === 'object') {
    if (typeof c.toMillis === 'function') return c.toMillis();
    if (typeof c.seconds === 'number') return c.seconds * 1000;
  }
  if (typeof c === 'string') {
    const parsed = Date.parse(c);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const match = n.id.match(/(\d{10,13})/);
  return match ? Number(match[1]) : 0;
}

function formatNotifTime(n: NotificationItem): string {
  const ms = getNotificationTimeMs(n);
  if (!ms) return '';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'subjects', label: 'Lessons & Library', icon: BookOpen, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'assessments', label: 'Quizzes & Tests', icon: ClipboardCheck, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'timetable', label: 'Timetable & Schedule', icon: Clock, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'curriculum', label: 'CAPS Curriculum', icon: GraduationCap, roles: ['admin'] },
  { id: 'ai_center', label: 'Gemini AI Hub', icon: Sparkles, roles: ['admin', 'teacher', 'learner'] },
  { id: 'analytics', label: 'Analytics & Ranks', icon: BarChart3, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'announcements', label: 'Announcements', icon: Megaphone, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'chat', label: 'Messages', icon: MessageSquare, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'people', label: 'People & Groups', icon: Users, roles: ['admin', 'teacher'] },
  { id: 'fees', label: 'Fees & Reminders', icon: Wallet, roles: ['admin', 'learner', 'parent'] },
  { id: 'community', label: 'Lawley 2 Gallery', icon: Camera, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'help', label: 'Help Centre', icon: HelpCircle, roles: ['admin', 'teacher', 'learner', 'parent'] },
  { id: 'settings', label: 'Settings', icon: Settings, roles: ['admin', 'teacher', 'learner', 'parent'] },
];

export function AppShell({
  profile,
  activeTab,
  onSelectTab,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const handleEnableDeviceAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // Ignore permission prompt errors
    }
  };

  const lockedRole = profile.role;
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(lockedRole));
  const sortedNotifications = React.useMemo(
    () =>
      [...notifications].sort(
        (a, b) => getNotificationTimeMs(b) - getNotificationTimeMs(a)
      ),
    [notifications]
  );
  const unreadCount = sortedNotifications.filter((n) => !n.read).length;

  const roleLabels: Record<UserRole, string> = {
    admin: 'Administrator',
    teacher: 'Teacher',
    learner: 'Learner',
    parent: 'Parent',
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] text-[#26334A] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
          <IthutengCrestLogo className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <p className="font-display font-bold text-sm text-[#2457A6] truncate">
              Ithuteng LMS
            </p>
            <p className="text-[11px] text-slate-500 truncate">Lawley 2 · 1824</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#2457A6] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#26334A]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Profile & Sign Out (Strictly locked to provisioned role) */}
        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#26334A] truncate">{profile.fullName}</p>
            <p className="text-xs text-slate-500 truncate">
              {roleLabels[lockedRole]}
              {profile.grade ? ` · ${profile.grade}` : ''}
              {profile.schoolPhase ? ` (${profile.schoolPhase})` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col z-10 border-r border-slate-200">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <IthutengCrestLogo className="w-9 h-9" />
                <span className="font-display font-bold text-sm text-[#2457A6]">
                  Ithuteng LMS
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#2457A6] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-100 space-y-2.5">
              <p className="text-xs text-slate-500 truncate">
                {profile.fullName} · {roleLabels[lockedRole]}
              </p>
              <div className="flex flex-wrap gap-2">
                <PWAInstallButton compact variant="teal" showFallbackGuide />
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="font-display font-semibold text-base text-[#26334A] truncate">
                {visibleNav.find((n) => n.id === activeTab)?.label ?? 'Dashboard'}
              </p>
              <p className="text-xs text-slate-500 hidden sm:block truncate">
                Ithuteng Extra Lessons · {roleLabels[lockedRole]} Portal
                {profile.grade ? ` · ${profile.grade}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact variant="teal" showFallbackGuide />
            {/* Account indicator (Read-only, no role switching allowed) */}
            <div className="hidden md:block text-right pr-2">
              <p className="text-xs font-semibold text-[#26334A]">{profile.fullName}</p>
              <p className="text-[11px] text-slate-500">
                {roleLabels[lockedRole]}
                {profile.schoolPhase ? ` · ${profile.schoolPhase} Phase` : ''}
              </p>
            </div>

            {/* Notifications Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFC857] text-[#26334A] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg p-4 z-40">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 gap-2">
                    <h3 className="font-display font-semibold text-sm text-[#26334A]">
                      Notifications ({unreadCount} unread)
                    </h3>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {unreadCount > 0 && onMarkAllNotificationsRead && (
                        <button
                          type="button"
                          onClick={() => void onMarkAllNotificationsRead()}
                          className="text-[11px] font-semibold text-[#2457A6] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                      {notifPermission === 'granted' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                          <BellRing className="w-3 h-3" />
                          Alerts On
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  {notifPermission === 'default' && (
                    <div className="mt-2.5 rounded-xl bg-[#EBF2FC] border border-blue-200 px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#2457A6] font-medium">
                        Turn on device alerts for new lessons, messages &amp; fees.
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleEnableDeviceAlerts()}
                        className="px-2.5 py-1 rounded-lg bg-[#2457A6] text-white text-[11px] font-semibold hover:bg-[#1D4687] shrink-0 cursor-pointer"
                      >
                        Enable Alerts
                      </button>
                    </div>
                  )}
                  {notifPermission === 'denied' && (
                    <div className="mt-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                      Device notifications are blocked in browser settings.
                    </div>
                  )}
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 mt-1">
                    {sortedNotifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        You are all caught up.
                      </p>
                    ) : (
                      sortedNotifications.slice(0, 25).map((n) => {
                        const targetTab = visibleNav.some((item) => item.id === n.linkTab)
                          ? (n.linkTab as NavTab)
                          : null;
                        const timeStr = formatNotifTime(n);
                        return (
                          <div key={n.id} className="py-3 flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                if (!n.read) void onMarkNotificationRead(n.id);
                                if (targetTab) {
                                  onSelectTab(targetTab);
                                  setNotifOpen(false);
                                }
                              }}
                              className="min-w-0 text-left flex-1 cursor-pointer group"
                            >
                              <div className="flex items-center gap-1.5">
                                {!n.read && (
                                  <span className="w-2 h-2 rounded-full bg-[#2457A6] shrink-0" />
                                )}
                                <p
                                  className={`text-xs font-semibold group-hover:text-[#2457A6] transition-colors ${
                                    n.read ? 'text-slate-600' : 'text-[#26334A]'
                                  }`}
                                >
                                  {n.title}
                                </p>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>
                              {timeStr && (
                                <p className="text-[10px] text-slate-400 mt-1 tabular-nums">
                                  {timeStr}
                                </p>
                              )}
                            </button>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={() => void onMarkNotificationRead(n.id)}
                                className="text-[11px] font-medium text-[#2457A6] hover:underline shrink-0 cursor-pointer"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 px-2 py-1.5 flex items-center justify-around z-30">
        {[
          { id: 'dashboard' as NavTab, label: 'Home', icon: LayoutDashboard },
          { id: 'subjects' as NavTab, label: 'Lessons', icon: BookOpen },
          { id: 'timetable' as NavTab, label: 'Schedule', icon: Clock },
          { id: 'assessments' as NavTab, label: 'Quizzes', icon: ClipboardCheck },
          lockedRole === 'parent'
            ? { id: 'analytics' as NavTab, label: 'Progress', icon: BarChart3 }
            : { id: 'ai_center' as NavTab, label: 'AI Hub', icon: Sparkles },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                active ? 'text-[#2457A6]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
