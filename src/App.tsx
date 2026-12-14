import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  authFetch,
  changeCurrentUserPassword,
  createBootstrapAdminAccount,
  db,
  handleFirestoreError,
  isBootstrapAdminEmail,
  logOut,
  OperationType,
  provisionEmailPasswordAccount,
  reloadCurrentUser,
  requestPasswordResetEmail,
  sendCurrentUserVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
  testConnection,
  updateUserPasswordWithCurrent,
} from './lib/firebase';
import firebaseConfig from './lib/firebaseProjectConfig';
import {
  exchangeFirebaseTokenForJwt,
  subscribeBackendSession,
  type BackendSessionInfo,
} from './lib/apiSession';
import {
  createImmutableDoc,
  fetchCollection,
  fetchDocument,
  makeSafeId,
  removeDocument,
  subscribeCollection,
  upsertDocument,
  where,
} from './services/firestoreService';
import { removeAllDemoData, seedDemoWorkspace, syncAllDemoData } from './data/seedData';
import {
  exportWorkspaceBackup,
  importWorkspaceBackup,
} from './services/migrationService';
import {
  CAPS_MASTER_SUBJECTS,
  createDefaultCurriculumConfig,
  createDefaultGradeStreams,
  getPhaseForGrade,
} from './data/capsCurriculum';
import type {
  AiReport,
  Announcement,
  AnswerEntry,
  Assessment,
  AttendanceRecord,
  AuditLog,
  CalendarEvent,
  ChatRoom,
  CurriculumConfig,
  DemoStateConfig,
  DirectoryMember,
  FeeRecord,
  GradeBundle,
  LeaderboardEntry,
  LearningGroup,
  Lesson,
  LessonProgress,
  ModerationConfig,
  NavTab,
  NotificationItem,
  ParentFeedback,
  StudyPlanItem,
  Subject,
  SubjectStream,
  Submission,
  TeacherSubjectAssignment,
  TimetableSlot,
  UserInvite,
  UserProfile,
  UserRole,
} from './types/lms';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { AppShell } from './components/AppShell';
import { IthutengCrestLogo } from './components/Illustrations';
import { RoleDashboards } from './components/RoleDashboards';
import { SubjectsAndVideosView } from './components/SubjectsAndVideosView';
import { AssessmentsView } from './components/AssessmentsView';
import { GeminiAiHub } from './components/GeminiAiHub';
import { AnalyticsAndLeaderboardView } from './components/AnalyticsAndLeaderboardView';
import { CalendarAndAnnouncementsView } from './components/CalendarAndAnnouncementsView';
import { ChatAndModerationView } from './components/ChatAndModerationView';
import { PeopleAndGroupsView } from './components/PeopleAndGroupsView';
import { FeesCommunityHelpView } from './components/FeesCommunityHelpView';
import { TimetableView } from './components/TimetableView';
import { CurriculumAdminView } from './components/CurriculumAdminView';
import { SettingsView } from './components/SettingsView';
import { OfflineIndicator } from './components/PWAInstallControls';

function emailToInviteId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

async function hashPasscode(pin: string): Promise<string> {
  const data = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function mergeById<T extends { id: string }>(...lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) {
    for (const item of list) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

async function dispatchBrowserNotification(title: string, body: string, tag?: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
  } catch {
    // Ignore browser notification errors in restricted iframes
  }
}

const TAB_TO_PATH: Record<NavTab, string> = {
  dashboard: '/dashboard',
  subjects: '/subjects',
  assessments: '/assessments',
  timetable: '/timetable',
  curriculum: '/curriculum',
  ai_center: '/ai-center',
  analytics: '/analytics',
  calendar: '/calendar',
  announcements: '/announcements',
  chat: '/chat',
  people: '/people',
  fees: '/fees',
  community: '/community',
  help: '/help',
  settings: '/settings',
};

const PATH_TO_TAB: Record<string, NavTab> = {
  '/dashboard': 'dashboard',
  '/subjects': 'subjects',
  '/videos': 'subjects',
  '/assessments': 'assessments',
  '/timetable': 'timetable',
  '/curriculum': 'curriculum',
  '/admin': 'curriculum',
  '/streams': 'curriculum',
  '/ai-center': 'ai_center',
  '/ai_center': 'ai_center',
  '/analytics': 'analytics',
  '/calendar': 'calendar',
  '/announcements': 'announcements',
  '/chat': 'chat',
  '/people': 'people',
  '/groups': 'people',
  '/fees': 'fees',
  '/community': 'community',
  '/help': 'help',
  '/settings': 'settings',
};

const ROLE_ALLOWED_TABS: Record<UserRole, NavTab[]> = {
  admin: [
    'dashboard',
    'subjects',
    'assessments',
    'timetable',
    'curriculum',
    'ai_center',
    'analytics',
    'calendar',
    'announcements',
    'chat',
    'people',
    'fees',
    'community',
    'help',
    'settings',
  ],
  teacher: [
    'dashboard',
    'subjects',
    'assessments',
    'timetable',
    'ai_center',
    'analytics',
    'calendar',
    'announcements',
    'chat',
    'people',
    'community',
    'help',
    'settings',
  ],
  learner: [
    'dashboard',
    'subjects',
    'assessments',
    'timetable',
    'ai_center',
    'analytics',
    'calendar',
    'announcements',
    'chat',
    'fees',
    'community',
    'help',
    'settings',
  ],
  parent: [
    'dashboard',
    'subjects',
    'assessments',
    'timetable',
    'analytics',
    'calendar',
    'announcements',
    'chat',
    'fees',
    'community',
    'help',
    'settings',
  ],
};

function normalizePath(pathname: string): string {
  const clean = pathname.trim().toLowerCase().replace(/\/+$/, '');
  return clean || '/';
}

function resolveTabFromPath(pathname: string): NavTab | null {
  const norm = normalizePath(pathname);
  if (PATH_TO_TAB[norm]) return PATH_TO_TAB[norm];
  if (norm.startsWith('/admin')) return 'curriculum';
  if (norm.startsWith('/curriculum')) return 'curriculum';
  if (norm.startsWith('/people')) return 'people';
  if (norm.startsWith('/settings')) return 'settings';
  return null;
}

function LMSWorkspace() {
  const initialPathname = typeof window !== 'undefined' ? normalizePath(window.location.pathname) : '/';
  const initialIsProtectedUrl = initialPathname !== '/' && initialPathname !== '/login';

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [customSession, setCustomSession] = useState<BackendSessionInfo | null>(null);
  const customSessionRef = useRef<BackendSessionInfo | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signInLoading, setSignInLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authView, setAuthView] = useState<'landing' | 'login'>(
    initialIsProtectedUrl ? 'login' : 'landing'
  );
  const [needsAdminVerification, setNeedsAdminVerification] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const loadedUidRef = useRef<string | null>(null);
  const loadingUidRef = useRef<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef<boolean>(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const activeTabRef = useRef<NavTab>('dashboard');
  activeTabRef.current = activeTab;
  const [routeAccessError, setRouteAccessError] = useState<string | null>(null);
  const pendingRequestedPathRef = useRef<string | null>(initialIsProtectedUrl ? initialPathname : null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);

  // Forced first-login passcode modal
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [savingPasscode, setSavingPasscode] = useState(false);

  // Data state
  const [demoState, setDemoState] = useState<DemoStateConfig | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [gradeBundles, setGradeBundles] = useState<GradeBundle[]>([]);
  const [subjectStreams, setSubjectStreams] = useState<SubjectStream[]>([]);
  const [curriculumConfig, setCurriculumConfig] = useState<CurriculumConfig | null>(null);
  const [timetableSlots, setTimetableSlots] = useState<TimetableSlot[]>([]);
  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [groups, setGroups] = useState<LearningGroup[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [lessonProgress, setLessonProgress] = useState<LessonProgress[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [fees, setFees] = useState<FeeRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [chatRooms, setChatRooms] = useState<ChatRoom[]>([]);
  const [moderationConfig, setModerationConfig] = useState<ModerationConfig | null>(null);
  const [aiReports, setAiReports] = useState<AiReport[]>([]);
  const [studyPlan, setStudyPlan] = useState<StudyPlanItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [parentFeedback, setParentFeedback] = useState<ParentFeedback[]>([]);
  const [liveNotifToast, setLiveNotifToast] = useState<NotificationItem | null>(null);
  const repairedAttendanceRef = useRef<Set<string>>(new Set());
  const repairedProgressRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void testConnection();
    return subscribeBackendSession((session) => {
      customSessionRef.current = session;
      setCustomSession(session);
    });
  }, []);

  const navigateToTab = useCallback(
    (tab: NavTab, subjId?: string) => {
      if (subjId) setSelectedSubjectId(subjId);
      if (profile && !ROLE_ALLOWED_TABS[profile.role].includes(tab)) {
        setRouteAccessError(
          `Access denied: your ${profile.role} account does not have permission to open "${tab}".`
        );
        setActiveTab('dashboard');
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', TAB_TO_PATH.dashboard);
        }
        return;
      }
      setRouteAccessError(null);
      setActiveTab(tab);
      if (typeof window !== 'undefined' && TAB_TO_PATH[tab]) {
        const targetPath = TAB_TO_PATH[tab];
        if (normalizePath(window.location.pathname) !== targetPath) {
          window.history.pushState({}, '', targetPath);
        }
      }
    },
    [profile]
  );

  // Enforce protected URL authorization on direct load, login, and browser back/forward
  useEffect(() => {
    const enforceCurrentRoute = () => {
      if (typeof window === 'undefined') return;
      const currentPath = normalizePath(window.location.pathname);

      if (!profile) {
        if (currentPath !== '/' && currentPath !== '/login') {
          pendingRequestedPathRef.current = currentPath;
          if (!authLoading) {
            setAuthError('Authentication required: please sign in to open that portal URL.');
            setAuthView('login');
          }
        }
        return;
      }

      const targetPath = pendingRequestedPathRef.current || currentPath;
      pendingRequestedPathRef.current = null;

      if (targetPath === '/' || targetPath === '/login') {
        if (activeTabRef.current !== 'dashboard') {
          setActiveTab('dashboard');
        }
        setRouteAccessError(null);
        window.history.replaceState({}, '', TAB_TO_PATH.dashboard);
        return;
      }

      const requestedTab = resolveTabFromPath(targetPath);
      if (!requestedTab) {
        setRouteAccessError('Page not found or restricted. Redirected to your dashboard.');
        if (activeTabRef.current !== 'dashboard') {
          setActiveTab('dashboard');
        }
        window.history.replaceState({}, '', TAB_TO_PATH.dashboard);
        return;
      }

      if (!ROLE_ALLOWED_TABS[profile.role].includes(requestedTab)) {
        setRouteAccessError(
          `Access denied: your ${profile.role} account is not authorized to open "${targetPath}".`
        );
        if (activeTabRef.current !== 'dashboard') {
          setActiveTab('dashboard');
        }
        window.history.replaceState({}, '', TAB_TO_PATH.dashboard);
        return;
      }

      setRouteAccessError(null);
      if (activeTabRef.current !== requestedTab) {
        setActiveTab(requestedTab);
      }
      if (currentPath !== TAB_TO_PATH[requestedTab]) {
        window.history.replaceState({}, '', TAB_TO_PATH[requestedTab]);
      }
    };

    enforceCurrentRoute();
    window.addEventListener('popstate', enforceCurrentRoute);
    return () => window.removeEventListener('popstate', enforceCurrentRoute);
  }, [profile?.uid, profile?.role, authLoading]);

  const loadWorkspaceData = useCallback(async (userProfile: UserProfile) => {
    const uid = userProfile.uid;
    const role = userProfile.role;

    const [
      subjList,
      bundleList,
      streamList,
      currCfg,
      slotList,
      modCfg,
      demoCfg,
      eventsList,
      annList,
      lbList,
    ] = await Promise.all([
      fetchCollection<Subject>('subjects', [], 200),
      fetchCollection<GradeBundle>('gradeBundles', [], 30),
      fetchCollection<SubjectStream>('subjectStreams', [], 100).catch(() => [] as SubjectStream[]),
      fetchDocument<CurriculumConfig>('curriculumConfig', 'global'),
      fetchCollection<TimetableSlot>('timetableSlots', [], 200),
      fetchDocument<ModerationConfig>('moderationConfig', 'global'),
      fetchDocument<DemoStateConfig>('appSettings', 'demoState').catch(() => null),
      fetchCollection<CalendarEvent>('calendarEvents'),
      fetchCollection<Announcement>('announcements'),
      fetchCollection<LeaderboardEntry>('leaderboardEntries'),
    ]);

    setSubjects(subjList);
    setGradeBundles(bundleList);
    setSubjectStreams(streamList);
    setCurriculumConfig(currCfg);
    setTimetableSlots(slotList);
    setModerationConfig(modCfg);
    setDemoState(demoCfg);
    setEvents(eventsList);
    setAnnouncements(annList);
    setLeaderboard(lbList);

    if (role === 'admin' && streamList.length === 0) {
      const defaults = createDefaultGradeStreams(uid);
      const batch = writeBatch(db);
      const now = serverTimestamp();
      const seededStreams: SubjectStream[] = [];
      for (const s of defaults) {
        batch.set(doc(db, 'subjectStreams', s.id), {
          ...s,
          createdAt: now,
          updatedAt: now,
        });
        seededStreams.push({ ...s });
      }
      batch.commit().then(() => {
        setSubjectStreams(seededStreams);
      }).catch(() => undefined);
    }

    if (role === 'admin') {
      const [
        dirList,
        grpList,
        lesList,
        progList,
        asmtList,
        subList,
        attList,
        feeList,
        notifList,
        roomList,
        repList,
        planList,
        logList,
        fbList,
      ] = await Promise.all([
        fetchCollection<DirectoryMember>('directory', [], 300),
        fetchCollection<LearningGroup>('groups'),
        fetchCollection<Lesson>('lessons', [], 200),
        fetchCollection<LessonProgress>('lessonProgress'),
        fetchCollection<Assessment>('assessments'),
        fetchCollection<Submission>('submissions'),
        fetchCollection<AttendanceRecord>('attendance'),
        fetchCollection<FeeRecord>('fees'),
        fetchCollection<NotificationItem>('notifications', [where('recipientUid', '==', uid)]),
        fetchCollection<ChatRoom>('chatRooms'),
        fetchCollection<AiReport>('aiReports'),
        fetchCollection<StudyPlanItem>('studyPlanner'),
        fetchCollection<AuditLog>('auditLogs'),
        fetchCollection<ParentFeedback>('parentFeedback'),
      ]);
      setDirectory(dirList);
      setGroups(grpList);
      setLessons(lesList);
      setLessonProgress(progList);
      setAssessments(asmtList);
      setSubmissions(subList);
      setAttendance(attList);
      setFees(feeList);
      setNotifications(notifList);
      setChatRooms(roomList);
      setAiReports(repList);
      setStudyPlan(planList);
      setAuditLogs(logList);
      setParentFeedback(fbList);
      void authFetch('/api/auth/sync-directory-roles', {
        method: 'POST',
        body: JSON.stringify({
          members: dirList.map((d) => ({
            uid: d.authUid || d.id,
            email: d.email,
            fullName: d.fullName,
            role: d.role,
            grade: d.grade,
            subjectIds: d.subjectIds,
            teachingAssignments: d.teachingAssignments,
            status: d.status,
          })),
        }),
      }).catch(() => undefined);
      return;
    }

    // Role-scoped queries compliant with Firestore Security Rules
    const [notifs, rooms] = await Promise.all([
      fetchCollection<NotificationItem>('notifications', [where('recipientUid', '==', uid)]),
      fetchCollection<ChatRoom>('chatRooms', [where('participantUids', 'array-contains', uid)]),
    ]);
    setNotifications(notifs);
    setChatRooms(rooms);
    setAuditLogs([]);

    if (role === 'teacher') {
      const [
        allDirs,
        grpList,
        pubLessons,
        ownLessons,
        progList,
        pubAsmt,
        ownAsmt,
        subList,
        attList,
        repList,
        fbList,
      ] = await Promise.all([
        fetchCollection<DirectoryMember>('directory', [], 300),
        fetchCollection<LearningGroup>('groups', [where('teacherIds', 'array-contains', uid)]),
        fetchCollection<Lesson>('lessons', [where('isPublished', '==', true)], 200),
        fetchCollection<Lesson>('lessons', [where('teacherUid', '==', uid)]),
        fetchCollection<LessonProgress>('lessonProgress'),
        fetchCollection<Assessment>('assessments', [where('status', '==', 'published')]),
        fetchCollection<Assessment>('assessments', [where('teacherUid', '==', uid)]),
        fetchCollection<Submission>('submissions'),
        fetchCollection<AttendanceRecord>('attendance'),
        fetchCollection<AiReport>('aiReports'),
        fetchCollection<ParentFeedback>('parentFeedback'),
      ]);
      setDirectory(allDirs);
      setGroups(grpList);
      setLessons(mergeById(pubLessons, ownLessons));
      setLessonProgress(progList);
      setAssessments(mergeById(pubAsmt, ownAsmt));
      setSubmissions(subList);
      setAttendance(attList);
      setFees([]);
      setAiReports(repList);
      setStudyPlan([]);
      setParentFeedback(fbList);
    } else if (role === 'parent') {
      const [
        staffDirs,
        childDirs,
        ownDirs,
        pubLessons,
        progList,
        pubAsmt,
        subList,
        attList,
        feeList,
        repList,
      ] = await Promise.all([
        fetchCollection<DirectoryMember>('directory', [where('role', 'in', ['teacher', 'admin'])]),
        fetchCollection<DirectoryMember>('directory', [where('parentIds', 'array-contains', uid)]),
        fetchCollection<DirectoryMember>('directory', [where('authUid', '==', uid)]),
        fetchCollection<Lesson>('lessons', [where('isPublished', '==', true)], 200),
        fetchCollection<LessonProgress>('lessonProgress', [where('parentUids', 'array-contains', uid)]),
        fetchCollection<Assessment>('assessments', [where('status', '==', 'published')]),
        fetchCollection<Submission>('submissions', [where('parentUids', 'array-contains', uid)]),
        fetchCollection<AttendanceRecord>('attendance', [where('parentUids', 'array-contains', uid)]),
        fetchCollection<FeeRecord>('fees', [where('parentUids', 'array-contains', uid)]),
        fetchCollection<AiReport>('aiReports', [
          where('parentUids', 'array-contains', uid),
          where('approvedForParent', '==', true),
        ]),
      ]);
      setDirectory(mergeById(staffDirs, childDirs, ownDirs));
      setGroups([]);
      setLessons(pubLessons);
      setLessonProgress(progList);
      setAssessments(pubAsmt);
      setSubmissions(subList);
      setAttendance(attList);
      setFees(feeList);
      setAiReports(repList);
      setStudyPlan([]);
    } else {
      // Learner
      const [
        staffDirs,
        ownDirs,
        grpList,
        pubLessons,
        progList,
        pubAsmt,
        subList,
        attList,
        feeList,
        repList,
        planList,
      ] = await Promise.all([
        fetchCollection<DirectoryMember>('directory', [where('role', 'in', ['teacher', 'admin'])]),
        fetchCollection<DirectoryMember>('directory', [where('authUid', '==', uid)]),
        fetchCollection<LearningGroup>('groups', [where('learnerIds', 'array-contains', uid)]),
        fetchCollection<Lesson>('lessons', [where('isPublished', '==', true)], 200),
        fetchCollection<LessonProgress>('lessonProgress', [where('learnerUid', '==', uid)]),
        fetchCollection<Assessment>('assessments', [where('status', '==', 'published')]),
        fetchCollection<Submission>('submissions', [where('learnerUid', '==', uid)]),
        fetchCollection<AttendanceRecord>('attendance', [where('learnerUid', '==', uid)]),
        fetchCollection<FeeRecord>('fees', [where('learnerUid', '==', uid)]),
        fetchCollection<AiReport>('aiReports', [where('targetUid', '==', uid)]),
        fetchCollection<StudyPlanItem>('studyPlanner', [where('learnerUid', '==', uid)]),
      ]);
      setDirectory(mergeById(staffDirs, ownDirs));
      setGroups(grpList);
      setLessons(pubLessons);
      setLessonProgress(progList);
      setAssessments(pubAsmt);
      setSubmissions(subList);
      setAttendance(attList);
      setFees(feeList);
      setAiReports(repList);
      setStudyPlan(planList);
    }
  }, []);

  // Real-time Firestore subscriptions across workspaces (instant live updates without refreshing)
  const isCustomJwtOnly = !authUser && customSession?.authSource === 'custom_jwt';
  useEffect(() => {
    if (!profile || profile.status !== 'active' || isCustomJwtOnly) {
      return;
    }
    const uid = profile.uid;
    const role = profile.role;
    const unsubs: Array<() => void> = [];
    notifInitializedRef.current = false;
    seenNotifIdsRef.current.clear();

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (!snap.exists()) return;
          const updated = { ...snap.data(), uid: snap.id } as UserProfile;
          setProfile((prev) => {
            if (!prev || prev.uid !== updated.uid) return prev;
            if (
              prev.grade === updated.grade &&
              prev.schoolPhase === updated.schoolPhase &&
              prev.homeLanguageId === updated.homeLanguageId &&
              prev.streamId === updated.streamId &&
              prev.status === updated.status &&
              prev.role === updated.role &&
              prev.fullName === updated.fullName &&
              JSON.stringify(prev.subjectIds ?? []) === JSON.stringify(updated.subjectIds ?? []) &&
              JSON.stringify(prev.teachingAssignments ?? []) ===
                JSON.stringify(updated.teachingAssignments ?? []) &&
              JSON.stringify(prev.linkedChildUids ?? []) ===
                JSON.stringify(updated.linkedChildUids ?? []) &&
              JSON.stringify(prev.linkedParentUids ?? []) ===
                JSON.stringify(updated.linkedParentUids ?? [])
            ) {
              return prev;
            }
            return { ...prev, ...updated };
          });
        },
        () => {
          // Ignore transient profile listener errors
        }
      ),
      subscribeCollection<Subject>('subjects', [], setSubjects, undefined, 200),
      subscribeCollection<SubjectStream>('subjectStreams', [], setSubjectStreams, undefined, 100),
      subscribeCollection<CalendarEvent>('calendarEvents', [], setEvents, undefined, 200),
      subscribeCollection<Announcement>('announcements', [], setAnnouncements, undefined, 150),
      subscribeCollection<TimetableSlot>('timetableSlots', [], setTimetableSlots, undefined, 200),
      subscribeCollection<LeaderboardEntry>('leaderboardEntries', [], setLeaderboard, undefined, 200),
      subscribeCollection<NotificationItem>(
        'notifications',
        [where('recipientUid', '==', uid)],
        (items) => {
          const mine = items.filter((n) => n.recipientUid === uid);
          if (!notifInitializedRef.current) {
            mine.forEach((n) => seenNotifIdsRef.current.add(n.id));
            notifInitializedRef.current = true;
          } else {
            for (const n of mine) {
              if (!seenNotifIdsRef.current.has(n.id)) {
                seenNotifIdsRef.current.add(n.id);
                if (!n.read) {
                  setLiveNotifToast(n);
                  void dispatchBrowserNotification(n.title, n.body, n.id);
                }
              }
            }
          }
          setNotifications(mine);
        },
        undefined,
        150
      )
    );

    if (role === 'admin') {
      unsubs.push(
        subscribeCollection<DirectoryMember>('directory', [], setDirectory, undefined, 300),
        subscribeCollection<LearningGroup>('groups', [], setGroups, undefined, 150),
        subscribeCollection<Lesson>('lessons', [], setLessons, undefined, 200),
        subscribeCollection<LessonProgress>('lessonProgress', [], setLessonProgress, undefined, 300),
        subscribeCollection<ChatRoom>('chatRooms', [], setChatRooms, undefined, 150),
        subscribeCollection<Assessment>('assessments', [], setAssessments, undefined, 150),
        subscribeCollection<Submission>('submissions', [], setSubmissions, undefined, 250),
        subscribeCollection<AttendanceRecord>('attendance', [], setAttendance, undefined, 300),
        subscribeCollection<FeeRecord>('fees', [], setFees, undefined, 250),
        subscribeCollection<AiReport>('aiReports', [], setAiReports, undefined, 150),
        subscribeCollection<ParentFeedback>('parentFeedback', [], setParentFeedback, undefined, 150)
      );
    } else if (role === 'teacher') {
      unsubs.push(
        subscribeCollection<DirectoryMember>('directory', [], setDirectory, undefined, 300),
        subscribeCollection<ParentFeedback>('parentFeedback', [], setParentFeedback, undefined, 150)
      );

      let pubLessons: Lesson[] = [];
      let ownLessons: Lesson[] = [];
      unsubs.push(
        subscribeCollection<Lesson>(
          'lessons',
          [where('isPublished', '==', true)],
          (items) => {
            pubLessons = items;
            setLessons(mergeById(pubLessons, ownLessons));
          },
          undefined,
          200
        ),
        subscribeCollection<Lesson>(
          'lessons',
          [where('teacherUid', '==', uid)],
          (items) => {
            ownLessons = items;
            setLessons(mergeById(pubLessons, ownLessons));
          },
          undefined,
          200
        ),
        subscribeCollection<LessonProgress>('lessonProgress', [], setLessonProgress, undefined, 300),
        subscribeCollection<AttendanceRecord>('attendance', [], setAttendance, undefined, 300),
        subscribeCollection<AiReport>('aiReports', [], setAiReports, undefined, 150)
      );

      let assignedGroups: LearningGroup[] = [];
      let createdGroups: LearningGroup[] = [];
      unsubs.push(
        subscribeCollection<LearningGroup>(
          'groups',
          [where('teacherIds', 'array-contains', uid)],
          (items) => {
            assignedGroups = items;
            setGroups(mergeById(assignedGroups, createdGroups));
          }
        ),
        subscribeCollection<LearningGroup>(
          'groups',
          [where('createdByUid', '==', uid)],
          (items) => {
            createdGroups = items;
            setGroups(mergeById(assignedGroups, createdGroups));
          }
        )
      );

      let participantRooms: ChatRoom[] = [];
      let createdRooms: ChatRoom[] = [];
      unsubs.push(
        subscribeCollection<ChatRoom>(
          'chatRooms',
          [where('participantUids', 'array-contains', uid)],
          (items) => {
            participantRooms = items;
            setChatRooms(mergeById(participantRooms, createdRooms));
          }
        ),
        subscribeCollection<ChatRoom>(
          'chatRooms',
          [where('createdByUid', '==', uid)],
          (items) => {
            createdRooms = items;
            setChatRooms(mergeById(participantRooms, createdRooms));
          }
        )
      );

      let pubAsmt: Assessment[] = [];
      let ownAsmt: Assessment[] = [];
      unsubs.push(
        subscribeCollection<Assessment>(
          'assessments',
          [where('status', '==', 'published')],
          (items) => {
            pubAsmt = items;
            setAssessments(mergeById(pubAsmt, ownAsmt));
          }
        ),
        subscribeCollection<Assessment>(
          'assessments',
          [where('teacherUid', '==', uid)],
          (items) => {
            ownAsmt = items;
            setAssessments(mergeById(pubAsmt, ownAsmt));
          }
        ),
        subscribeCollection<Submission>('submissions', [], setSubmissions, undefined, 250)
      );
    } else {
      unsubs.push(
        subscribeCollection<Lesson>(
          'lessons',
          [where('isPublished', '==', true)],
          setLessons,
          undefined,
          200
        ),
        subscribeCollection<ChatRoom>(
          'chatRooms',
          [where('participantUids', 'array-contains', uid)],
          setChatRooms
        ),
        subscribeCollection<Assessment>(
          'assessments',
          [where('status', '==', 'published')],
          setAssessments
        )
      );
      if (role === 'learner') {
        let staffDirs: DirectoryMember[] = [];
        let ownDirs: DirectoryMember[] = [];
        unsubs.push(
          subscribeCollection<DirectoryMember>(
            'directory',
            [where('role', 'in', ['teacher', 'admin'])],
            (items) => {
              staffDirs = items;
              setDirectory(mergeById(staffDirs, ownDirs));
            }
          ),
          subscribeCollection<DirectoryMember>(
            'directory',
            [where('authUid', '==', uid)],
            (items) => {
              ownDirs = items;
              setDirectory(mergeById(staffDirs, ownDirs));
            }
          ),
          subscribeCollection<LearningGroup>(
            'groups',
            [where('learnerIds', 'array-contains', uid)],
            setGroups
          ),
          subscribeCollection<LessonProgress>(
            'lessonProgress',
            [where('learnerUid', '==', uid)],
            setLessonProgress
          ),
          subscribeCollection<Submission>(
            'submissions',
            [where('learnerUid', '==', uid)],
            setSubmissions,
            undefined,
            250
          ),
          subscribeCollection<FeeRecord>(
            'fees',
            [where('learnerUid', '==', uid)],
            setFees,
            undefined,
            200
          ),
          subscribeCollection<AttendanceRecord>(
            'attendance',
            [where('learnerUid', '==', uid)],
            setAttendance,
            undefined,
            200
          ),
          subscribeCollection<AiReport>(
            'aiReports',
            [where('targetUid', '==', uid)],
            setAiReports,
            undefined,
            100
          ),
          subscribeCollection<StudyPlanItem>(
            'studyPlanner',
            [where('learnerUid', '==', uid)],
            setStudyPlan,
            undefined,
            150
          )
        );
      } else if (role === 'parent') {
        let staffDirs: DirectoryMember[] = [];
        let childDirs: DirectoryMember[] = [];
        let ownDirs: DirectoryMember[] = [];
        unsubs.push(
          subscribeCollection<DirectoryMember>(
            'directory',
            [where('role', 'in', ['teacher', 'admin'])],
            (items) => {
              staffDirs = items;
              setDirectory(mergeById(staffDirs, childDirs, ownDirs));
            }
          ),
          subscribeCollection<DirectoryMember>(
            'directory',
            [where('parentIds', 'array-contains', uid)],
            (items) => {
              childDirs = items;
              setDirectory(mergeById(staffDirs, childDirs, ownDirs));
            }
          ),
          subscribeCollection<DirectoryMember>(
            'directory',
            [where('authUid', '==', uid)],
            (items) => {
              ownDirs = items;
              setDirectory(mergeById(staffDirs, childDirs, ownDirs));
            }
          ),
          subscribeCollection<LessonProgress>(
            'lessonProgress',
            [where('parentUids', 'array-contains', uid)],
            setLessonProgress,
            undefined,
            300
          ),
          subscribeCollection<Submission>(
            'submissions',
            [where('parentUids', 'array-contains', uid)],
            setSubmissions,
            undefined,
            250
          ),
          subscribeCollection<FeeRecord>(
            'fees',
            [where('parentUids', 'array-contains', uid)],
            setFees,
            undefined,
            200
          ),
          subscribeCollection<AttendanceRecord>(
            'attendance',
            [where('parentUids', 'array-contains', uid)],
            setAttendance,
            undefined,
            200
          ),
          subscribeCollection<AiReport>(
            'aiReports',
            [where('parentUids', 'array-contains', uid), where('approvedForParent', '==', true)],
            setAiReports,
            undefined,
            100
          )
        );
      }
    }

    return () => {
      notifInitializedRef.current = false;
      seenNotifIdsRef.current.clear();
      unsubs.forEach((unsub) => {
        try {
          unsub();
        } catch {
          // ignore cleanup errors
        }
      });
    };
  }, [profile?.uid, profile?.role, profile?.status, authUser?.uid, isCustomJwtOnly]);

  // Migrate any legacy attendance records saved under directory doc IDs to the learner's Firebase authUid
  useEffect(() => {
    if (!profile || profile.role !== 'admin' || !authUser) return;
    if (directory.length === 0 || attendance.length === 0) return;

    const dirById = new Map(directory.filter((d) => d.role === 'learner').map((d) => [d.id, d]));
    const toMigrate = attendance
      .filter((att) => {
        if (repairedAttendanceRef.current.has(att.id)) return false;
        const member = dirById.get(att.learnerUid);
        return Boolean(member?.authUid && member.authUid !== att.learnerUid);
      })
      .slice(0, 20);

    if (toMigrate.length === 0) return;
    toMigrate.forEach((att) => repairedAttendanceRef.current.add(att.id));

    const batch = writeBatch(db);
    const replacements: AttendanceRecord[] = [];
    const removedIds = new Set<string>();
    const now = serverTimestamp();

    for (const att of toMigrate) {
      const member = dirById.get(att.learnerUid);
      if (!member?.authUid) continue;
      const newId = makeSafeId('att');
      const resolvedParents = Array.from(
        new Set(
          (member.parentIds ?? att.parentUids ?? []).flatMap((pid) => {
            const p = directory.find((d) => d.id === pid || d.authUid === pid);
            if (!p) return [pid];
            return p.authUid ? [p.authUid, p.id] : [p.id];
          })
        )
      ).filter(Boolean);
      const nextRec: AttendanceRecord = {
        id: newId,
        date: att.date,
        groupId: att.groupId ?? '',
        subjectId: att.subjectId,
        learnerUid: member.authUid,
        learnerName: att.learnerName || member.fullName,
        parentUids: resolvedParents,
        status: att.status,
        notes: att.notes ?? '',
        recordedByUid: profile.uid,
      };
      batch.set(doc(db, 'attendance', newId), {
        ...nextRec,
        createdAt: now,
      });
      batch.delete(doc(db, 'attendance', att.id));
      replacements.push(nextRec);
      removedIds.add(att.id);
    }

    if (replacements.length > 0) {
      batch
        .commit()
        .then(() => {
          setAttendance((prev) =>
            mergeById(
              prev.filter((a) => !removedIds.has(a.id)),
              replacements
            )
          );
        })
        .catch(() => undefined);
    }
  }, [profile, authUser, directory, attendance]);

  // Backfill parentUids onto lessonProgress docs so parents can read child completed lessons
  useEffect(() => {
    if (!profile || !authUser || (profile.role !== 'admin' && profile.role !== 'learner')) return;
    if (directory.length === 0 || lessonProgress.length === 0) return;

    const toRepair = lessonProgress
      .filter((lp) => {
        if (repairedProgressRef.current.has(lp.id)) return false;
        const member = directory.find(
          (d) => d.authUid === lp.learnerUid || d.id === lp.learnerUid
        );
        const expectedParents = Array.from(
          new Set(
            [
              ...(member?.parentIds ?? []),
              ...(profile.role === 'learner' && lp.learnerUid === profile.uid
                ? (profile.linkedParentUids ?? [])
                : []),
            ].flatMap((pid) => {
              const p = directory.find((d) => d.id === pid || d.authUid === pid);
              if (!p) return [pid];
              return p.authUid ? [p.authUid, p.id] : [p.id];
            })
          )
        ).filter(Boolean);
        if (expectedParents.length === 0) return false;
        const existing = new Set(lp.parentUids ?? []);
        return expectedParents.some((p) => !existing.has(p));
      })
      .slice(0, 20);

    if (toRepair.length === 0) return;
    toRepair.forEach((lp) => repairedProgressRef.current.add(lp.id));

    const batch = writeBatch(db);
    const updatedMap = new Map<string, string[]>();
    const now = serverTimestamp();

    for (const lp of toRepair) {
      const member = directory.find(
        (d) => d.authUid === lp.learnerUid || d.id === lp.learnerUid
      );
      const mergedParents = Array.from(
        new Set(
          [
            ...(lp.parentUids ?? []),
            ...(member?.parentIds ?? []),
            ...(profile.role === 'learner' && lp.learnerUid === profile.uid
              ? (profile.linkedParentUids ?? [])
              : []),
          ].flatMap((pid) => {
            const p = directory.find((d) => d.id === pid || d.authUid === pid);
            if (!p) return [pid];
            return p.authUid ? [p.authUid, p.id] : [p.id];
          })
        )
      ).filter(Boolean);
      batch.update(doc(db, 'lessonProgress', lp.id), {
        parentUids: mergedParents,
        updatedAt: now,
      });
      updatedMap.set(lp.id, mergedParents);
    }

    batch
      .commit()
      .then(() => {
        setLessonProgress((prev) =>
          prev.map((lp) =>
            updatedMap.has(lp.id) ? { ...lp, parentUids: updatedMap.get(lp.id) } : lp
          )
        );
      })
      .catch(() => undefined);
  }, [profile, authUser, directory, lessonProgress]);

  const ensureUserProfile = useCallback(async (user: User): Promise<UserProfile> => {
    const emailLower = (user.email || '').trim().toLowerCase();
    const isBootstrapAdmin = isBootstrapAdminEmail(emailLower);
    let adminDocExists = false;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      adminDocExists = adminSnap.exists();
    } catch {
      adminDocExists = false;
    }

    const adminFlag = isBootstrapAdmin || adminDocExists;

    if (isBootstrapAdmin && !adminDocExists) {
      try {
        await setDoc(doc(db, 'admins', user.uid), {
          uid: user.uid,
          email: user.email ?? ADMIN_BOOTSTRAP_EMAIL,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `admins/${user.uid}`);
      }
    }

    const userRef = doc(db, 'users', user.uid);
    let snap;
    try {
      snap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    if (snap.exists()) {
      const existing = { ...snap.data(), uid: snap.id } as UserProfile;
      if (adminFlag || existing.role === 'admin') {
        const adminDirId = `dir-admin-${user.uid}`.slice(0, 128);
        setDoc(
          doc(db, 'directory', adminDirId),
          {
            id: adminDirId,
            authUid: user.uid,
            email: existing.email || user.email || ADMIN_BOOTSTRAP_EMAIL,
            fullName: existing.fullName || user.displayName || 'Ithuteng Administrator',
            username: existing.username || 'admin',
            role: 'admin',
            grade: 'All',
            status: 'active',
            subjectIds: [],
            groupIds: [],
            teacherIds: [],
            parentIds: [],
            childIds: [],
            mustChangePasscode: false,
            streakDays: existing.streakDays ?? 1,
            badges: existing.badges ?? ['Lawley 2 Principal'],
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => undefined);
      }
      if (adminFlag && existing.role !== 'admin') {
        return { ...existing, role: 'admin', status: 'active' };
      }
      return existing;
    }

    if (adminFlag) {
      const displayName = user.displayName || user.email?.split('@')[0] || 'Ithuteng Administrator';
      const adminProfile: UserProfile = {
        uid: user.uid,
        email: user.email || ADMIN_BOOTSTRAP_EMAIL,
        fullName: displayName,
        username: (user.email?.split('@')[0] || 'admin').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40),
        role: 'admin',
        grade: 'All',
        status: 'active',
        mustChangePasscode: false,
        streakDays: 1,
        badges: ['Lawley 2 Principal'],
      };
      try {
        await setDoc(userRef, {
          ...adminProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const adminDirId = `dir-admin-${user.uid}`.slice(0, 128);
        await setDoc(doc(db, 'directory', adminDirId), {
          id: adminDirId,
          authUid: user.uid,
          email: adminProfile.email,
          fullName: adminProfile.fullName,
          username: adminProfile.username,
          role: 'admin',
          grade: 'All',
          status: 'active',
          subjectIds: [],
          groupIds: [],
          teacherIds: [],
          parentIds: [],
          childIds: [],
          mustChangePasscode: false,
          streakDays: 1,
          badges: ['Lawley 2 Principal'],
          createdByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      return adminProfile;
    }

    // Strict login-only gate: non-admin users MUST have an active invite provisioned by an Administrator
    if (!emailLower) {
      await logOut();
      throw new Error('A verified Google email is required to sign in to Ithuteng Extra Lessons.');
    }

    const inviteId = emailToInviteId(emailLower);
    let inviteSnap;
    try {
      inviteSnap = await getDoc(doc(db, 'userInvites', inviteId));
    } catch {
      await logOut();
      throw new Error(
        'This account has not been provisioned yet. Self-registration is disabled — please ask the Ithuteng Administrator at Lawley 2 to add your Google email.'
      );
    }

    if (!inviteSnap.exists()) {
      await logOut();
      throw new Error(
        'This account has not been provisioned yet. Self-registration is disabled — please ask the Ithuteng Administrator at Lawley 2 to add your Google email.'
      );
    }

    const invite = inviteSnap.data() as UserInvite;
    if (invite.status !== 'active') {
      await logOut();
      throw new Error(
        `Your Ithuteng account is currently ${invite.status}. Please speak with the school administrator.`
      );
    }

    const newProfile: UserProfile = {
      uid: user.uid,
      email: emailLower,
      fullName: invite.fullName || user.displayName || emailLower.split('@')[0],
      username: invite.username || emailLower.split('@')[0].slice(0, 40),
      role: invite.role,
      ...(invite.schoolPhase ? { schoolPhase: invite.schoolPhase } : {}),
      ...(invite.grade ? { grade: invite.grade } : {}),
      ...(invite.streamId ? { streamId: invite.streamId } : {}),
      ...(invite.streamName ? { streamName: invite.streamName } : {}),
      ...(invite.homeLanguageId ? { homeLanguageId: invite.homeLanguageId } : {}),
      status: 'active',
      mustChangePasscode:
        invite.role !== 'admin' && !user.providerData.some((p) => p.providerId === 'password'),
      subjectIds: invite.subjectIds ?? [],
      ...(invite.teachingAssignments ? { teachingAssignments: invite.teachingAssignments } : {}),
      groupIds: invite.groupIds ?? [],
      streakDays: 1,
      badges: ['Lawley 2 Member'],
    };

    try {
      await setDoc(
        userRef,
        stripUndefined({
          ...newProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
    }

    return newProfile;
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        loadedUidRef.current = null;
        loadingUidRef.current = null;
        if (!customSessionRef.current || customSessionRef.current.authSource !== 'custom_jwt') {
          setProfile(null);
        }
        setNeedsAdminVerification(false);
        setAuthLoading(false);
        return;
      }
      const emailLower = (user.email || '').trim().toLowerCase();
      if (isBootstrapAdminEmail(emailLower) && !user.emailVerified) {
        loadedUidRef.current = null;
        loadingUidRef.current = null;
        setProfile(null);
        setNeedsAdminVerification(true);
        setAuthLoading(false);
        return;
      }
      setNeedsAdminVerification(false);

      const isPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
      if (!user.emailVerified && !isPasswordProvider) {
        setAuthError('Please verify your Google account email before accessing Ithuteng LMS.');
        setAuthLoading(false);
        return;
      }

      if (loadedUidRef.current === user.uid || loadingUidRef.current === user.uid) {
        setAuthLoading(false);
        return;
      }

      loadingUidRef.current = user.uid;
      try {
        const prof = await ensureUserProfile(user);
        setAuthError(null);
        setProfile(prof);

        if (prof.status !== 'active') {
          setAuthLoading(false);
          return;
        }

        try {
          const idToken = await user.getIdToken();
          await exchangeFirebaseTokenForJwt(idToken);
        } catch {
          // Fallback to direct Firebase ID tokens if exchange endpoint is temporarily unavailable
        }

        if (prof.role === 'admin') {
          await seedDemoWorkspace(user.uid, prof.fullName);
        }

        await loadWorkspaceData(prof);
        loadedUidRef.current = user.uid;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load workspace.';
        if (msg.includes('Missing or insufficient permissions')) {
          setAuthError(
            `Firestore permission denied on project "${firebaseConfig.projectId}". Make sure Cloud Firestore is created and the contents of firestore.rules are published under Firebase Console -> Firestore -> Rules.`
          );
        } else {
          setAuthError(msg);
        }
      } finally {
        if (loadingUidRef.current === user.uid) {
          loadingUidRef.current = null;
        }
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [ensureUserProfile, loadWorkspaceData]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSignInLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setSignInLoading(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setSignInLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Email & password sign-in failed.');
    } finally {
      setSignInLoading(false);
    }
  };

  const handleSendPasswordReset = async (email: string) => {
    await requestPasswordResetEmail(email);
  };

  const handleSignOut = async () => {
    await logOut();
    loadedUidRef.current = null;
    loadingUidRef.current = null;
    customSessionRef.current = null;
    pendingRequestedPathRef.current = null;
    setCustomSession(null);
    setProfile(null);
    setParentFeedback([]);
    setRouteAccessError(null);
    setActiveTab('dashboard');
    setAuthView('landing');
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
    }
  };

  const refreshData = async () => {
    if (!profile) return;
    await loadWorkspaceData(profile);
  };

  const logAudit = async (action: string, target: string, details = '') => {
    if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) return;
    const id = makeSafeId('log');
    await createImmutableDoc('auditLogs', id, {
      actorUid: profile.uid,
      actorName: profile.fullName,
      action,
      target,
      details,
    });
    if (profile.role === 'admin') {
      const logs = await fetchCollection<AuditLog>('auditLogs');
      setAuditLogs(logs);
    }
  };

  const sendNotification = async (
    recipientUid: string,
    title: string,
    body: string,
    type: NotificationItem['type'],
    linkTab = 'dashboard'
  ) => {
    if (!profile || !recipientUid) return;
    await createImmutableDoc('notifications', makeSafeId('notif'), {
      recipientUid,
      title: title.slice(0, 150),
      body: body.slice(0, 480),
      type,
      read: false,
      linkTab,
      createdByUid: profile.uid,
    });
  };

  const sendNotificationsBatch = async (
    recipientUids: string[],
    title: string,
    body: string,
    type: NotificationItem['type'],
    linkTab = 'dashboard'
  ) => {
    if (!profile) return;
    const uniqueUids = Array.from(
      new Set(recipientUids.filter((u) => Boolean(u) && u !== profile.uid))
    ).slice(0, 120);
    if (uniqueUids.length === 0) return;
    await Promise.allSettled(
      uniqueUids.map((uid) => sendNotification(uid, title, body, type, linkTab))
    );
  };

  const notifyLearnersForSubjectAndGrade = async (
    subjectId: string,
    grade: string | undefined,
    title: string,
    body: string,
    type: NotificationItem['type'],
    linkTab: string,
    includeParents = true
  ) => {
    if (!profile) return;
    const recipientSet = new Set<string>();
    const addParentsForMember = (member?: DirectoryMember) => {
      if (!includeParents || !member) return;
      for (const pid of member.parentIds ?? []) {
        const parentMember = directory.find((d) => d.id === pid || d.authUid === pid);
        const parentTarget = parentMember?.authUid || pid;
        if (parentTarget && parentTarget !== profile.uid) {
          recipientSet.add(parentTarget);
        }
      }
    };

    for (const member of directory) {
      if (member.role !== 'learner' || member.status !== 'active') continue;
      const targetUid = member.authUid || member.id;
      if (!targetUid || targetUid === profile.uid) continue;
      const matchesGrade = !grade || grade === 'All' || !member.grade || member.grade === grade;
      const memberSubjects = new Set<string>([
        ...(member.subjectIds ?? []),
        ...(member.homeLanguageId ? [member.homeLanguageId] : []),
      ]);
      const matchesSubject =
        !subjectId || memberSubjects.size === 0 || memberSubjects.has(subjectId);
      if (matchesGrade && matchesSubject) {
        recipientSet.add(targetUid);
        addParentsForMember(member);
      }
    }
    for (const grp of groups) {
      const matchesGrade = !grade || grade === 'All' || grp.grade === grade;
      const matchesSubj = !subjectId || (grp.subjectIds ?? []).includes(subjectId);
      if (matchesGrade && matchesSubj) {
        for (const lid of grp.learnerIds ?? []) {
          const dirMember = directory.find((d) => d.id === lid || d.authUid === lid);
          const targetUid = dirMember?.authUid || lid;
          if (targetUid && targetUid !== profile.uid) {
            recipientSet.add(targetUid);
            addParentsForMember(dirMember);
          }
        }
      }
    }
    await sendNotificationsBatch(Array.from(recipientSet), title, body, type, linkTab);
  };

  const notifyRoomParticipants = async (room: ChatRoom, senderName: string, text: string) => {
    if (!profile) return;
    const recipients = Array.from(
      new Set([...(room.participantUids ?? []), room.createdByUid].filter(Boolean))
    )
      .filter((uid) => uid !== profile.uid)
      .slice(0, 50);
    if (recipients.length === 0) return;
    const preview = text.trim().slice(0, 120) || 'Sent an attachment';
    await Promise.allSettled(
      recipients.map((uid) =>
        sendNotification(uid, `New message in ${room.name}`, `${senderName}: ${preview}`, 'chat', 'chat')
      )
    );
  };

  const syncInviteForMember = async (
    memberId: string,
    memberData: {
      authUid?: string;
      email?: string;
      fullName: string;
      username: string;
      role: DirectoryMember['role'];
      schoolPhase?: DirectoryMember['schoolPhase'];
      grade?: string;
      streamId?: string;
      streamName?: string;
      homeLanguageId?: string;
      status: DirectoryMember['status'];
      subjectIds?: string[];
      teachingAssignments?: TeacherSubjectAssignment[];
      groupIds?: string[];
    }
  ) => {
    if (!profile || profile.role !== 'admin') return;
    const cleanEmail = (memberData.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return;

    const inviteId = emailToInviteId(cleanEmail);
    const inviteRef = doc(db, 'userInvites', inviteId);
    try {
      const existingInvite = await getDoc(inviteRef);
      const baseFields = stripUndefined({
        id: inviteId,
        authUid: memberData.authUid,
        email: cleanEmail,
        fullName: memberData.fullName,
        username: memberData.username,
        role: memberData.role,
        schoolPhase: memberData.schoolPhase,
        grade: memberData.grade,
        streamId: memberData.streamId,
        streamName: memberData.streamName,
        homeLanguageId: memberData.homeLanguageId,
        status: memberData.status,
        subjectIds: memberData.subjectIds ?? [],
        teachingAssignments: memberData.teachingAssignments,
        groupIds: memberData.groupIds ?? [],
        directoryId: memberId,
      });

      if (existingInvite.exists()) {
        const prev = existingInvite.data();
        if (prev.createdAt && prev.createdByUid) {
          await updateDoc(inviteRef, {
            ...baseFields,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(inviteRef, {
            ...baseFields,
            createdByUid: prev.createdByUid ?? profile.uid,
            createdAt: prev.createdAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await setDoc(inviteRef, {
          ...baseFields,
          createdByUid: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `userInvites/${inviteId}`);
    }
  };

  const handleLoadDemoData = async (): Promise<string> => {
    if (!profile) return 'Please sign in first.';
    const { added } = await syncAllDemoData(profile.uid, profile.fullName);
    await logAudit('Loaded Demo Data', 'Ithuteng Workspace', `${added} records added`);
    await refreshData();
    return added > 0
      ? `Loaded demo users and demo data (${added} records added across CAPS subjects, users, schedules, tasks, video lessons, and messages).`
      : 'All demo users and demo data are already present in Firestore.';
  };

  const handleRemoveDemoData = async (includeCapsCatalog: boolean): Promise<string> => {
    if (!profile) return 'Please sign in first.';
    const { removed } = await removeAllDemoData(profile.uid, {
      removeCapsCatalog: includeCapsCatalog,
    });
    await logAudit(
      'Removed Demo Data',
      'Ithuteng Workspace',
      `${removed} demo records removed (CAPS catalog ${includeCapsCatalog ? 'included' : 'preserved'})`
    );
    if (includeCapsCatalog) {
      setSelectedSubjectId(null);
    }
    await refreshData();
    return `Removed ${removed} demo record(s) from Firestore.${includeCapsCatalog ? ' CAPS subject catalog was also cleared.' : ' CAPS Grade R–12 subjects remain ready for live learners.'}`;
  };

  const handleChangePasscode = async (pin: string): Promise<void> => {
    if (!profile) return;
    const hashed = await hashPasscode(pin);
    await updateDoc(doc(db, 'users', profile.uid), {
      mustChangePasscode: false,
      passcodeHash: hashed,
      updatedAt: serverTimestamp(),
    });
    setProfile({ ...profile, mustChangePasscode: false, passcodeHash: hashed });
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (newPasscode.length < 4) {
      setPasscodeError('Passcode must be at least 4 characters.');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setPasscodeError('Passcodes do not match.');
      return;
    }
    setSavingPasscode(true);
    setPasscodeError(null);
    try {
      const hashed = await hashPasscode(newPasscode);
      await updateDoc(doc(db, 'users', profile.uid), {
        mustChangePasscode: false,
        passcodeHash: hashed,
        updatedAt: serverTimestamp(),
      });
      setProfile({ ...profile, mustChangePasscode: false, passcodeHash: hashed });
      setNewPasscode('');
      setConfirmPasscode('');
    } catch (err) {
      setPasscodeError(err instanceof Error ? err.message : 'Failed to update passcode.');
    } finally {
      setSavingPasscode(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-8 py-6 text-center space-y-2">
          <p className="font-display font-bold text-lg text-[#2457A6]">Ithuteng Extra Lessons</p>
          <p className="text-sm text-slate-500">Loading your learning workspace...</p>
        </div>
      </div>
    );
  }

  if (authUser && needsAdminVerification && !profile) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-8 text-center space-y-4">
          <IthutengCrestLogo className="w-20 h-20 mx-auto" />
          <p className="text-xs font-semibold uppercase tracking-wide text-[#25A89A]">
            Administrator Verification
          </p>
          <h1 className="font-display text-xl font-bold text-[#26334A]">
            Verify {authUser.email}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your administrator login was created! Please open the verification link sent to{' '}
            <span className="font-semibold text-[#26334A]">{authUser.email}</span> (check Spam/Junk too), then click{' '}
            <span className="font-semibold">I&apos;ve Verified — Continue</span>.
          </p>
          {verificationMsg && (
            <p className="text-xs bg-[#EBF2FC] text-[#2457A6] border border-blue-200 rounded-xl px-3 py-2">
              {verificationMsg}
            </p>
          )}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={async () => {
                setVerificationBusy(true);
                setVerificationMsg(null);
                try {
                  const reloaded = await reloadCurrentUser();
                  if (!reloaded || !reloaded.emailVerified) {
                    setVerificationMsg(
                      'Email is not marked verified yet. Click the link in your inbox and try again, or sign in with Google.'
                    );
                    return;
                  }
                  setNeedsAdminVerification(false);
                  const prof = await ensureUserProfile(reloaded);
                  setProfile(prof);
                  if (prof.role === 'admin') {
                    await seedDemoWorkspace(reloaded.uid, prof.fullName);
                  }
                  await loadWorkspaceData(prof);
                } catch (err) {
                  setVerificationMsg(
                    err instanceof Error ? err.message : 'Unable to complete verification.'
                  );
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
            >
              {verificationBusy ? 'Checking Verification...' : "I've Verified — Continue"}
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={async () => {
                setVerificationBusy(true);
                setVerificationMsg(null);
                try {
                  await sendCurrentUserVerificationEmail();
                  setVerificationMsg(`Verification email resent to ${authUser.email}.`);
                } catch (err) {
                  setVerificationMsg(
                    err instanceof Error ? err.message : 'Could not resend verification email.'
                  );
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="w-full py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={() => {
                setVerificationMsg(null);
                void handleSignOut();
              }}
              className="w-full py-2 text-xs text-slate-500 hover:text-[#2457A6] cursor-pointer"
            >
              Sign Out &amp; Use Google Sign-In Instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  if ((!authUser && !customSession) || !profile) {
    if (authView === 'landing' && !authError) {
      return (
        <LandingPage
          onGoToLogin={() => {
            setAuthError(null);
            setAuthView('login');
          }}
        />
      );
    }

    return (
      <AuthScreen
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onSendPasswordReset={handleSendPasswordReset}
        onCreateBootstrapAdmin={createBootstrapAdminAccount}
        loading={signInLoading}
        error={authError}
        onBackToOverview={() => {
          setAuthError(null);
          setAuthView('landing');
        }}
      />
    );
  }

  if (profile.status !== 'active') {
    return (
      <div className="min-h-screen bg-[#F6F8FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-8 text-center space-y-4">
          <IthutengCrestLogo className="w-20 h-20 mx-auto" />
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
            Account {profile.status}
          </p>
          <h1 className="font-display text-xl font-bold text-[#26334A]">
            Access Temporarily Unavailable
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your Ithuteng Extra Lessons portal account ({profile.email}) is currently marked as{' '}
            <span className="font-semibold">{profile.status}</span>. Please contact the Administrator at 1029 Kokotela ANC, Lawley 2 for assistance.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Forced First-Login Institutional Passcode Modal */}
      {profile.mustChangePasscode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePasscode}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div>
              <p className="text-xs font-medium text-[#25A89A]">Account Security Setup</p>
              <h2 className="font-display text-xl font-bold text-[#26334A] mt-1">
                Set Your Personal Learning Passcode
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                For your protection at Ithuteng Extra Lessons, please set a new personal passcode before entering your portal.
              </p>
            </div>
            {passcodeError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {passcodeError}
              </p>
            )}
            <input
              type="password"
              required
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder="New personal passcode (min 4 characters)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <input
              type="password"
              required
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              placeholder="Confirm passcode"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={savingPasscode}
              className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
            >
              {savingPasscode ? 'Saving Passcode...' : 'Save & Enter Portal'}
            </button>
          </form>
        </div>
      )}

      <AppShell
        profile={profile}
        activeTab={activeTab}
        onSelectTab={(tab) => navigateToTab(tab)}
        notifications={notifications}
        onMarkNotificationRead={async (id) => {
          try {
            await updateDoc(doc(db, 'notifications', id), { read: true });
            setNotifications((prev) =>
              prev.map((n) => (n.id === id ? { ...n, read: true } : n))
            );
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
          }
        }}
        onMarkAllNotificationsRead={async () => {
          const unread = notifications.filter((n) => !n.read);
          if (unread.length === 0) return;
          const batch = writeBatch(db);
          unread.slice(0, 50).forEach((n) => {
            batch.update(doc(db, 'notifications', n.id), { read: true });
          });
          try {
            await batch.commit();
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'notifications/mark-all');
          }
        }}
        onSignOut={handleSignOut}
      >
        {liveNotifToast && (
          <div className="mb-4 bg-[#EBF2FC] border border-blue-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#26334A] shadow-sm">
            <div className="min-w-0">
              <p className="font-semibold text-xs text-[#2457A6]">New Notification</p>
              <p className="font-medium truncate">{liveNotifToast.title}</p>
              <p className="text-xs text-slate-600 line-clamp-2">{liveNotifToast.body}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {liveNotifToast.linkTab && (
                <button
                  type="button"
                  onClick={() => {
                    const targetTab = (liveNotifToast.linkTab || 'dashboard') as NavTab;
                    setLiveNotifToast(null);
                    navigateToTab(targetTab);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] cursor-pointer"
                >
                  Open
                </button>
              )}
              <button
                type="button"
                onClick={() => setLiveNotifToast(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {routeAccessError && (
          <div className="mb-4 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-sm text-red-800">
            <span>{routeAccessError}</span>
            <button
              type="button"
              onClick={() => setRouteAccessError(null)}
              className="text-xs font-semibold text-red-700 hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {activeTab === 'dashboard' && (
          <RoleDashboards
            profile={profile}
            subjects={subjects}
            directory={directory}
            groups={groups}
            lessons={lessons}
            lessonProgress={lessonProgress}
            assessments={assessments}
            submissions={submissions}
            attendance={attendance}
            events={events}
            announcements={announcements}
            fees={fees}
            aiReports={aiReports}
            studyPlan={studyPlan}
            leaderboard={leaderboard}
            auditLogs={auditLogs}
            parentFeedback={parentFeedback}
            timetableSlots={timetableSlots}
            curriculumConfig={curriculumConfig}
            subjectStreams={subjectStreams}
            onNavigate={(tab, subjId) => navigateToTab(tab, subjId)}
            onAddStudyTask={async (title, subjectId, dueDate, targetLearnerUid) => {
              const id = makeSafeId('plan');
              const payload = {
                learnerUid: targetLearnerUid || profile.uid,
                title,
                subjectId,
                dueDate,
                priority: 'normal' as const,
                completed: false,
              };
              await createImmutableDoc('studyPlanner', id, payload);
              setStudyPlan((prev) => mergeById(prev, [{ ...payload, id }]));
            }}
            onToggleStudyTask={async (item) => {
              try {
                await updateDoc(doc(db, 'studyPlanner', item.id), {
                  completed: !item.completed,
                });
                setStudyPlan((prev) =>
                  prev.map((p) => (p.id === item.id ? { ...p, completed: !p.completed } : p))
                );
              } catch (err) {
                handleFirestoreError(err, OperationType.UPDATE, `studyPlanner/${item.id}`);
              }
            }}
            onDeleteStudyTask={async (id) => {
              await removeDocument('studyPlanner', id);
              setStudyPlan((prev) => prev.filter((p) => p.id !== id));
            }}
            onSubmitParentFeedback={async (childUid, childName, satisfaction, comment) => {
              const id = makeSafeId('pfb');
              await createImmutableDoc('parentFeedback', id, {
                parentUid: profile.uid,
                parentName: profile.fullName,
                childUid,
                childName,
                satisfaction,
                comment,
              });

              const satisfactionLabelMap: Record<string, string> = {
                very_happy: 'Very Happy',
                satisfied: 'Satisfied',
                needs_improvement: 'Not Happy · Needs Improvement',
                speak_to_teacher: 'Urgent · Requested Teacher Call',
              };
              const satLabel = satisfactionLabelMap[satisfaction] || satisfaction;
              const isUnhappy =
                satisfaction === 'needs_improvement' || satisfaction === 'speak_to_teacher';

              const childMember = directory.find(
                (d) => d.authUid === childUid || d.id === childUid
              );
              const childSubjects = new Set<string>([
                ...(childMember?.subjectIds ?? []),
                ...(childMember?.homeLanguageId ? [childMember.homeLanguageId] : []),
              ]);

              const adminRecipients = directory
                .filter((d) => d.role === 'admin' && d.status !== 'inactive')
                .map((d) => {
                  if (d.authUid) return d.authUid;
                  return d.id.startsWith('dir-admin-') ? d.id.slice('dir-admin-'.length) : d.id;
                })
                .filter(Boolean);

              const resolvedAdminRecipients =
                adminRecipients.length > 0
                  ? adminRecipients
                  : [curriculumConfig?.updatedByUid, subjectStreams[0]?.createdByUid].filter(
                      (v): v is string => Boolean(v)
                    );

              const activeTeachers = directory.filter(
                (d) => d.role === 'teacher' && d.status === 'active'
              );
              const childTeacherRecipients = activeTeachers
                .filter((t) => {
                  if (!childMember) return true;
                  const assignmentMatch = (t.teachingAssignments ?? []).some(
                    (a) =>
                      (!childMember.grade || a.grade === childMember.grade) &&
                      (childSubjects.size === 0 || childSubjects.has(a.subjectId))
                  );
                  const subjMatch = (t.subjectIds ?? []).some((sid) => childSubjects.has(sid));
                  const gradeMatch = childMember.grade && t.grade === childMember.grade;
                  const explicitMatch = (childMember.teacherIds ?? []).some(
                    (tid) => tid === t.id || tid === t.authUid
                  );
                  return assignmentMatch || subjMatch || gradeMatch || explicitMatch;
                })
                .map((t) => t.authUid || t.id);

              const fallbackTeachers =
                childTeacherRecipients.length > 0
                  ? childTeacherRecipients
                  : activeTeachers.map((t) => t.authUid || t.id);

              const allRecipients = [...resolvedAdminRecipients, ...fallbackTeachers];
              await sendNotificationsBatch(
                allRecipients,
                isUnhappy
                  ? `Parent Concern Alert (${satLabel}): ${childName}`
                  : `Parent Feedback (${satLabel}): ${childName}`,
                `${profile.fullName} submitted feedback for ${childName}: ${
                  comment?.trim() ? comment.trim() : satLabel
                }`,
                'feedback',
                'dashboard'
              );
            }}
          />
        )}

        {activeTab === 'subjects' && (
          <SubjectsAndVideosView
            profile={profile}
            subjects={subjects}
            directory={directory}
            selectedSubjectId={selectedSubjectId}
            onSelectSubject={setSelectedSubjectId}
            lessons={lessons}
            lessonProgress={lessonProgress}
            assessments={assessments}
            submissions={submissions}
            calendarEvents={events}
            onNavigate={(tab) => navigateToTab(tab)}
            onCreateLesson={async (payload) => {
              const id = makeSafeId('les');
              await upsertDocument(
                'lessons',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>),
                true
              );
              setLessons((prev) => mergeById(prev, [{ ...payload, id } as Lesson]));
              await logAudit('Uploaded Study Material', payload.title, payload.materialType);
              if (payload.isPublished !== false) {
                const subjName =
                  subjects.find((s) => s.id === payload.subjectId)?.name || 'Your subject';
                void notifyLearnersForSubjectAndGrade(
                  payload.subjectId,
                  payload.grade,
                  `New Study Material: ${payload.title}`,
                  `${subjName} (${payload.grade}) material uploaded by ${payload.teacherName}.`,
                  'lesson',
                  'subjects'
                );
              }
            }}
            onUpdateLesson={async (id, updates) => {
              await upsertDocument(
                'lessons',
                id,
                stripUndefined(updates as unknown as Record<string, unknown>),
                false
              );
              setLessons((prev) =>
                prev.map((l) => (l.id === id ? { ...l, ...updates } : l))
              );
              await logAudit('Updated Study Material', updates.title || id, updates.materialType || '');
            }}
            onReorderLesson={async (lesson, direction) => {
              const sameSubject = lessons
                .filter((l) => l.subjectId === lesson.subjectId)
                .sort((a, b) => a.orderIndex - b.orderIndex);
              const idx = sameSubject.findIndex((l) => l.id === lesson.id);
              const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
              if (idx < 0 || swapIdx < 0 || swapIdx >= sameSubject.length) return;
              const neighbor = sameSubject[swapIdx];
              await Promise.all([
                upsertDocument('lessons', lesson.id, { orderIndex: neighbor.orderIndex }, false),
                upsertDocument('lessons', neighbor.id, { orderIndex: lesson.orderIndex }, false),
              ]);
              setLessons((prev) =>
                prev.map((l) =>
                  l.id === lesson.id
                    ? { ...l, orderIndex: neighbor.orderIndex }
                    : l.id === neighbor.id
                    ? { ...l, orderIndex: lesson.orderIndex }
                    : l
                )
              );
            }}
            onDeleteLesson={async (id) => {
              await removeDocument('lessons', id);
              setLessons((prev) => prev.filter((l) => l.id !== id));
              await logAudit('Deleted Study Material', id);
            }}
            onToggleLessonComplete={async (lesson, completed) => {
              const progId = `${lesson.id}_${profile.uid}`.replace(/[^a-zA-Z0-9_-]/g, '');
              const ownDir = directory.find(
                (d) => d.authUid === profile.uid || d.id === profile.uid
              );
              const resolvedParentUids = Array.from(
                new Set(
                  [...(profile.linkedParentUids ?? []), ...(ownDir?.parentIds ?? [])].flatMap(
                    (pid) => {
                      const p = directory.find((d) => d.id === pid || d.authUid === pid);
                      if (!p) return [pid];
                      return p.authUid ? [p.authUid, p.id] : [p.id];
                    }
                  )
                )
              ).filter(Boolean);
              try {
                await setDoc(doc(db, 'lessonProgress', progId), {
                  id: progId,
                  lessonId: lesson.id,
                  subjectId: lesson.subjectId,
                  learnerUid: profile.uid,
                  parentUids: resolvedParentUids,
                  completed,
                  progressPercent: completed ? 100 : 0,
                  updatedAt: serverTimestamp(),
                });
                setLessonProgress((prev) =>
                  mergeById(prev, [
                    {
                      id: progId,
                      lessonId: lesson.id,
                      subjectId: lesson.subjectId,
                      learnerUid: profile.uid,
                      parentUids: resolvedParentUids,
                      completed,
                      progressPercent: completed ? 100 : 0,
                    },
                  ])
                );
              } catch (err) {
                handleFirestoreError(err, OperationType.WRITE, `lessonProgress/${progId}`);
              }
            }}
          />
        )}

        {activeTab === 'timetable' && (
          <TimetableView
            profile={profile}
            subjects={subjects}
            directory={directory}
            timetableSlots={timetableSlots}
            curriculumConfig={curriculumConfig}
            onCreateSlot={async (slot) => {
              const id = makeSafeId('slot');
              const payload = stripUndefined({
                ...slot,
                createdByUid: profile.uid,
              });
              await createImmutableDoc('timetableSlots', id, payload);
              setTimetableSlots((prev) =>
                mergeById(prev, [{ ...slot, id, createdByUid: profile.uid }])
              );
              await logAudit(
                'Added Timetable Slot',
                slot.subjectName || slot.subjectId,
                `${slot.grade} · ${slot.dayOfWeek} ${slot.startTime}`
              );
              const subjName =
                slot.subjectName ||
                subjects.find((s) => s.id === slot.subjectId)?.name ||
                slot.subjectId;
              void notifyLearnersForSubjectAndGrade(
                slot.subjectId,
                slot.grade,
                `Timetable Scheduled: ${slot.grade} ${subjName} · ${slot.startTime}`,
                `${slot.dayOfWeek} ${slot.startTime}–${slot.endTime} in ${
                  slot.roomOrLink || 'Lawley 2'
                }${slot.teacherName ? ` (${slot.teacherName})` : ''}.${
                  slot.instructions ? ` Instructions: ${slot.instructions}` : ''
                }`,
                'lesson',
                'timetable'
              );
            }}
            onUpdateSlot={async (id, updates) => {
              await upsertDocument(
                'timetableSlots',
                id,
                stripUndefined(updates as unknown as Record<string, unknown>),
                false
              );
              setTimetableSlots((prev) =>
                prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
              );
              const existing = timetableSlots.find((s) => s.id === id);
              const merged = { ...existing, ...updates } as TimetableSlot;
              const subjName =
                merged.subjectName ||
                subjects.find((s) => s.id === merged.subjectId)?.name ||
                merged.subjectId;
              await logAudit(
                'Updated Timetable Slot',
                subjName,
                `${merged.grade} · ${merged.dayOfWeek} ${merged.startTime}`
              );
              void notifyLearnersForSubjectAndGrade(
                merged.subjectId,
                merged.grade,
                `Timetable Updated: ${merged.grade} ${subjName} · ${merged.startTime}`,
                `${merged.dayOfWeek} ${merged.startTime}–${merged.endTime} in ${
                  merged.roomOrLink || 'Lawley 2'
                }${merged.teacherName ? ` (${merged.teacherName})` : ''}.${
                  merged.instructions ? ` Instructions: ${merged.instructions}` : ''
                }`,
                'lesson',
                'timetable'
              );
            }}
            onDeleteSlot={async (id) => {
              await removeDocument('timetableSlots', id);
              setTimetableSlots((prev) => prev.filter((s) => s.id !== id));
              await logAudit('Removed Timetable Slot', id);
            }}
          />
        )}

        {activeTab === 'curriculum' && profile.role === 'admin' && (
          <CurriculumAdminView
            profile={profile}
            subjects={subjects}
            gradeBundles={gradeBundles}
            subjectStreams={subjectStreams}
            curriculumConfig={curriculumConfig}
            directory={directory}
            onSaveSubject={async (subj, isNew) => {
              await upsertDocument(
                'subjects',
                subj.id,
                stripUndefined(subj as unknown as Record<string, unknown>),
                isNew
              );
              setSubjects((prev) =>
                isNew
                  ? mergeById(prev, [subj])
                  : prev.map((s) => (s.id === subj.id ? subj : s))
              );
              await logAudit(isNew ? 'Created CAPS Subject' : 'Updated CAPS Subject', subj.name, subj.code);
            }}
            onDeleteSubject={async (id) => {
              await removeDocument('subjects', id);
              setSubjects((prev) => prev.filter((s) => s.id !== id));
              await logAudit('Deleted CAPS Subject', id);
            }}
            onSaveGradeBundle={async (bundle) => {
              try {
                await setDoc(doc(db, 'gradeBundles', bundle.id), {
                  id: bundle.id,
                  grade: bundle.grade,
                  phase: bundle.phase,
                  autoSubjectIds: bundle.autoSubjectIds,
                  updatedByUid: profile.uid,
                  updatedAt: serverTimestamp(),
                });
                setGradeBundles((prev) =>
                  prev.some((b) => b.id === bundle.id)
                    ? prev.map((b) => (b.id === bundle.id ? bundle : b))
                    : [...prev, bundle]
                );
                await logAudit('Updated Grade Subject Bundle', bundle.grade);
              } catch (err) {
                handleFirestoreError(err, OperationType.WRITE, `gradeBundles/${bundle.id}`);
              }
            }}
            onSaveStream={async (stream, isNew) => {
              await upsertDocument(
                'subjectStreams',
                stream.id,
                stripUndefined(stream as unknown as Record<string, unknown>),
                isNew
              );
              setSubjectStreams((prev) =>
                isNew
                  ? mergeById(prev, [stream])
                  : prev.map((s) => (s.id === stream.id ? stream : s))
              );
              await logAudit(
                isNew ? 'Created Academic Stream' : 'Updated Academic Stream',
                stream.name,
                stream.grade
              );
            }}
            onDeleteStream={async (id) => {
              await removeDocument('subjectStreams', id);
              setSubjectStreams((prev) => prev.filter((s) => s.id !== id));
              await logAudit('Deleted Academic Stream', id);
            }}
            onSaveCurriculumConfig={async (config) => {
              try {
                await setDoc(doc(db, 'curriculumConfig', 'global'), {
                  id: 'global',
                  activeTerm: config.activeTerm,
                  terms: config.terms,
                  enabledLanguages: config.enabledLanguages,
                  updatedByUid: profile.uid,
                  updatedAt: serverTimestamp(),
                });
                setCurriculumConfig(config);
                await logAudit('Updated CAPS Terms & Languages', config.activeTerm);
              } catch (err) {
                handleFirestoreError(err, OperationType.WRITE, 'curriculumConfig/global');
              }
            }}
            onUpdateMemberSubjects={async (memberId, updates) => {
              const member = directory.find((m) => m.id === memberId);
              await upsertDocument(
                'directory',
                memberId,
                stripUndefined({
                  grade: updates.grade,
                  schoolPhase: updates.schoolPhase,
                  streamId: updates.streamId,
                  streamName: updates.streamName,
                  homeLanguageId: updates.homeLanguageId,
                  subjectIds: updates.subjectIds,
                }),
                false
              );
              if (member?.authUid) {
                try {
                  await updateDoc(
                    doc(db, 'users', member.authUid),
                    stripUndefined({
                      grade: updates.grade,
                      schoolPhase: updates.schoolPhase,
                      streamId: updates.streamId,
                      streamName: updates.streamName,
                      homeLanguageId: updates.homeLanguageId,
                      subjectIds: updates.subjectIds,
                      updatedAt: serverTimestamp(),
                    })
                  );
                } catch {
                  // Ignore if auth user hasn't signed in yet
                }
              }
              if (member?.email) {
                await syncInviteForMember(memberId, {
                  ...member,
                  grade: updates.grade,
                  schoolPhase: updates.schoolPhase,
                  streamId: updates.streamId,
                  streamName: updates.streamName,
                  homeLanguageId: updates.homeLanguageId,
                  subjectIds: updates.subjectIds,
                });
              }
              setDirectory((prev) =>
                prev.map((m) =>
                  m.id === memberId
                    ? {
                        ...m,
                        grade: updates.grade,
                        schoolPhase: updates.schoolPhase,
                        streamId: updates.streamId,
                        streamName: updates.streamName,
                        homeLanguageId: updates.homeLanguageId,
                        subjectIds: updates.subjectIds,
                      }
                    : m
                )
              );
              await logAudit('Updated Learner Subject Combination', member?.fullName || memberId, updates.grade);
            }}
          />
        )}

        {activeTab === 'assessments' && (
          <AssessmentsView
            profile={profile}
            subjects={subjects}
            directory={directory}
            assessments={assessments}
            submissions={submissions}
            onCreateAssessment={async (payload) => {
              const id = makeSafeId('asmt');
              await upsertDocument(
                'assessments',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>),
                true
              );
              setAssessments((prev) => mergeById(prev, [{ ...payload, id } as Assessment]));
              await logAudit('Created Assessment', payload.title, payload.status);
              if (payload.status === 'published') {
                const subjName =
                  subjects.find((s) => s.id === payload.subjectId)?.name || 'Your subject';
                void notifyLearnersForSubjectAndGrade(
                  payload.subjectId,
                  payload.grade,
                  `New ${payload.type.toUpperCase()}: ${payload.title}`,
                  `${subjName} (${payload.grade || 'CAPS'}) assessment is now open.`,
                  'assessment',
                  'assessments'
                );
              }
            }}
            onUpdateAssessment={async (id, updates) => {
              const existingAsmt = assessments.find((a) => a.id === id);
              const {
                id: _ignoreId,
                teacherUid: _ignoreTeacherUid,
                teacherName: _ignoreTeacherName,
                createdAt: _ignoreCreatedAt,
                ...mutableUpdates
              } = updates;
              await upsertDocument(
                'assessments',
                id,
                stripUndefined(mutableUpdates as unknown as Record<string, unknown>),
                false
              );
              setAssessments((prev) =>
                prev.map((a) => (a.id === id ? { ...a, ...mutableUpdates } : a))
              );
              await logAudit('Updated Assessment', updates.title || id, updates.status || 'edited');
              if (updates.status === 'published' && existingAsmt?.status !== 'published') {
                const subjId = updates.subjectId || existingAsmt?.subjectId || '';
                const targetGrade = updates.grade || existingAsmt?.grade;
                const subjName = subjects.find((s) => s.id === subjId)?.name || 'Your subject';
                void notifyLearnersForSubjectAndGrade(
                  subjId,
                  targetGrade,
                  `Published Assessment: ${updates.title || existingAsmt?.title || 'Quiz'}`,
                  `${subjName} (${targetGrade || 'CAPS'}) is now available to take.`,
                  'assessment',
                  'assessments'
                );
              }
            }}
            onPublishAssessment={async (id) => {
              const existingAsmt = assessments.find((a) => a.id === id);
              await upsertDocument('assessments', id, { status: 'published' }, false);
              setAssessments((prev) =>
                prev.map((a) => (a.id === id ? { ...a, status: 'published' } : a))
              );
              await logAudit('Published Assessment', id);
              if (existingAsmt) {
                const subjName =
                  subjects.find((s) => s.id === existingAsmt.subjectId)?.name || 'Your subject';
                void notifyLearnersForSubjectAndGrade(
                  existingAsmt.subjectId,
                  existingAsmt.grade,
                  `Published Assessment: ${existingAsmt.title}`,
                  `${subjName} (${existingAsmt.grade || 'CAPS'}) is now available to take.`,
                  'assessment',
                  'assessments'
                );
              }
            }}
            onSubmitAttempt={async (
              assessment,
              answers: AnswerEntry[],
              autoScore,
              percentage,
              fullscreenExitCount = 0
            ) => {
              const existingSub = submissions.find(
                (s) => s.assessmentId === assessment.id && s.learnerUid === profile.uid
              );
              const deterministicId = `sub-${assessment.id}-${profile.uid}`
                .replace(/[^a-zA-Z0-9_-]/g, '')
                .slice(0, 120);
              const subId = existingSub?.id || deterministicId;
              const hasWritten = assessment.questions.some(
                (q) => q.type === 'short_answer' || q.type === 'long_answer' || q.type === 'math'
              );
              const status: Submission['status'] = hasWritten ? 'submitted' : 'marked';
              const clampedAuto = Math.max(0, Math.min(assessment.totalMarks, autoScore));
              const clampedPct =
                assessment.totalMarks > 0
                  ? Math.round((clampedAuto / assessment.totalMarks) * 100)
                  : Math.max(0, Math.min(100, percentage));
              const ownDir = directory.find(
                (d) => d.authUid === profile.uid || d.id === profile.uid
              );
              const resolvedParentUids = Array.from(
                new Set([...(profile.linkedParentUids ?? []), ...(ownDir?.parentIds ?? [])])
              ).filter(Boolean);
              const updatedSubmission: Submission = {
                id: subId,
                assessmentId: assessment.id,
                assessmentTitle: assessment.title,
                subjectId: assessment.subjectId,
                learnerUid: profile.uid,
                learnerName: profile.fullName,
                parentUids: resolvedParentUids,
                answers,
                autoScore: clampedAuto,
                finalScore: clampedAuto,
                totalMarks: assessment.totalMarks,
                percentage: clampedPct,
                fullscreenExitCount,
                integrityFlagged: fullscreenExitCount > 0,
                status,
                teacherFeedback: '',
                gradedByUid: '',
              };
              try {
                const subRef = doc(db, 'submissions', subId);
                const snap = existingSub ? null : await getDoc(subRef);
                if (existingSub || snap?.exists()) {
                  await updateDoc(subRef, {
                    answers,
                    autoScore: clampedAuto,
                    finalScore: clampedAuto,
                    totalMarks: assessment.totalMarks,
                    percentage: clampedPct,
                    fullscreenExitCount,
                    integrityFlagged: fullscreenExitCount > 0,
                    status,
                    teacherFeedback: '',
                    gradedByUid: '',
                    updatedAt: serverTimestamp(),
                  });
                } else {
                  await setDoc(subRef, {
                    ...updatedSubmission,
                    submittedAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                }
                setSubmissions((prev) =>
                  prev.some((s) => s.id === subId)
                    ? prev.map((s) => (s.id === subId ? updatedSubmission : s))
                    : [...prev, updatedSubmission]
                );
              } catch (err) {
                handleFirestoreError(
                  err,
                  existingSub ? OperationType.UPDATE : OperationType.CREATE,
                  `submissions/${subId}`
                );
              }
            }}
            onMarkSubmission={async (submission, finalScore, feedback) => {
              if (
                Number.isNaN(finalScore) ||
                finalScore < 0 ||
                finalScore > submission.totalMarks
              ) {
                throw new Error(
                  `Final score (${finalScore}) must be between 0 and ${submission.totalMarks}.`
                );
              }
              const pct =
                submission.totalMarks > 0
                  ? Math.round((finalScore / submission.totalMarks) * 100)
                  : 0;
              await upsertDocument(
                'submissions',
                submission.id,
                {
                  finalScore,
                  percentage: pct,
                  status: 'marked',
                  teacherFeedback: feedback,
                  gradedByUid: profile.uid,
                },
                false
              );
              const nextSub: Submission = {
                ...submission,
                finalScore,
                percentage: pct,
                status: 'marked',
                teacherFeedback: feedback,
                gradedByUid: profile.uid,
              };
              setSubmissions((prev) =>
                prev.map((s) => (s.id === submission.id ? nextSub : s))
              );

              // Keep subject leaderboard entry synced cleanly for learner/teacher views
              const learnerMember = directory.find(
                (d) => d.authUid === submission.learnerUid || d.id === submission.learnerUid
              );
              const learnerIdAliases = new Set<string>(
                [submission.learnerUid, learnerMember?.id, learnerMember?.authUid].filter(
                  (v): v is string => Boolean(v)
                )
              );
              const learnerSubs = submissions
                .map((s) => (s.id === submission.id ? nextSub : s))
                .filter(
                  (s) =>
                    learnerIdAliases.has(s.learnerUid) &&
                    s.subjectId === submission.subjectId &&
                    s.status !== 'in_progress'
                );
              if (learnerSubs.length > 0) {
                const avg = Math.round(
                  learnerSubs.reduce((sum, s) => sum + (s.percentage ?? 0), 0) / learnerSubs.length
                );
                const canonicalUid = learnerMember?.authUid || submission.learnerUid;
                const linkedAsmt = assessments.find((a) => a.id === submission.assessmentId);
                const lbId = `lb-${submission.subjectId}-${canonicalUid}`
                  .replace(/[^a-zA-Z0-9_-]/g, '')
                  .slice(0, 120);
                const nameParts = (submission.learnerName || 'Learner').trim().split(/\s+/);
                const maskedName =
                  nameParts.length >= 2
                    ? `${nameParts[0][0]}. ${nameParts[nameParts.length - 1]}`
                    : `${submission.learnerName.slice(0, 3)}***`;
                const nextLbEntry: LeaderboardEntry = {
                  id: lbId,
                  subjectId: submission.subjectId,
                  grade: learnerMember?.grade || linkedAsmt?.grade || 'All',
                  learnerUid: canonicalUid,
                  maskedName,
                  averageScore: Math.max(0, Math.min(100, avg)),
                  assessmentsCount: learnerSubs.length,
                };
                setLeaderboard((prev) => mergeById(prev, [nextLbEntry]));
                await setDoc(doc(db, 'leaderboardEntries', lbId), {
                  ...nextLbEntry,
                  updatedAt: serverTimestamp(),
                }).catch(() => undefined);
              }

              await sendNotification(
                submission.learnerUid,
                `Assessment Marked: ${submission.assessmentTitle || 'Quiz'}`,
                `Score: ${finalScore}/${submission.totalMarks} (${pct}%).${feedback ? ` ${feedback}` : ''}`,
                'feedback',
                'assessments'
              );
            }}
          />
        )}

        {activeTab === 'ai_center' && profile.role !== 'parent' && (
          <GeminiAiHub
            profile={profile}
            subjects={subjects}
            directory={directory}
            submissions={submissions}
            attendance={attendance}
            lessonProgress={lessonProgress}
            aiReports={aiReports}
            moderationConfig={moderationConfig}
            onSaveAiReport={async (report) => {
              const id = makeSafeId('airep');
              await upsertDocument(
                'aiReports',
                id,
                stripUndefined(report as unknown as Record<string, unknown>),
                true
              );
              setAiReports((prev) => mergeById(prev, [{ ...report, id } as AiReport]));
              await logAudit('Generated AI Report', report.targetName, report.statusLabel);
            }}
            onApproveAiReport={async (reportId, approved) => {
              await upsertDocument('aiReports', reportId, { approvedForParent: approved }, false);
              setAiReports((prev) =>
                prev.map((r) => (r.id === reportId ? { ...r, approvedForParent: approved } : r))
              );
              await logAudit(
                approved ? 'Approved Parent AI Report' : 'Revoked Parent AI Report',
                reportId
              );
              if (approved) {
                const rep = aiReports.find((r) => r.id === reportId);
                if (rep) {
                  await sendNotificationsBatch(
                    [rep.targetUid, ...(rep.parentUids ?? [])],
                    `AI Progress Report Ready: ${rep.targetName}`,
                    `${rep.statusLabel} — View your approved report in the AI Hub.`,
                    'ai_report',
                    'ai_center'
                  );
                }
              }
            }}
            onUpdateConfig={async (partial) => {
              const next: ModerationConfig = {
                allowAiAnalysis: moderationConfig?.allowAiAnalysis ?? true,
                enableTeacherAiReports: moderationConfig?.enableTeacherAiReports ?? true,
                enableLearnerAiInsights: moderationConfig?.enableLearnerAiInsights ?? true,
                enableParentAiReports: moderationConfig?.enableParentAiReports ?? true,
                requireAdminApprovalForParentAi:
                  moderationConfig?.requireAdminApprovalForParentAi ?? true,
                enableAiChatModeration: moderationConfig?.enableAiChatModeration ?? true,
                enableLeaderboards: moderationConfig?.enableLeaderboards ?? true,
                allowLearnerChatImages: moderationConfig?.allowLearnerChatImages ?? false,
                blockedWords: moderationConfig?.blockedWords ?? ['stupid', 'idiot', 'cheat'],
                ...partial,
                updatedByUid: profile.uid,
              };
              try {
                await setDoc(doc(db, 'moderationConfig', 'global'), {
                  ...next,
                  updatedAt: serverTimestamp(),
                });
                setModerationConfig(next);
                await logAudit('Updated AI/Moderation Settings', 'global');
              } catch (err) {
                handleFirestoreError(err, OperationType.UPDATE, 'moderationConfig/global');
              }
            }}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsAndLeaderboardView
            profile={profile}
            activeRole={profile.role}
            subjects={subjects}
            lessons={lessons}
            lessonProgress={lessonProgress}
            assessments={assessments}
            submissions={submissions}
            attendance={attendance}
            directory={directory}
            leaderboard={leaderboard}
            moderationConfig={moderationConfig}
          />
        )}

        {(activeTab === 'calendar' || activeTab === 'announcements') && (
          <CalendarAndAnnouncementsView
            mode={activeTab}
            profile={profile}
            activeRole={profile.role}
            subjects={subjects}
            events={events}
            announcements={announcements}
            onCreateEvent={async (payload) => {
              const id = makeSafeId('evt');
              await createImmutableDoc(
                'calendarEvents',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>)
              );
              setEvents((prev) => mergeById(prev, [{ ...payload, id } as CalendarEvent]));
              await logAudit('Scheduled Calendar Event', payload.title, payload.startDate);
              const eventTargets = directory
                .filter((d) => {
                  if (d.status !== 'active') return false;
                  if (payload.audience === 'all') return true;
                  if (payload.audience === 'learners') return d.role === 'learner';
                  if (payload.audience === 'parents') return d.role === 'parent';
                  if (payload.audience === 'teachers') return d.role === 'teacher';
                  if (payload.audience === 'group') {
                    const targetGroupIds = new Set(payload.groupIds ?? []);
                    return (d.groupIds ?? []).some((gid) => targetGroupIds.has(gid));
                  }
                  return false;
                })
                .map((d) => d.authUid || d.id);
              void sendNotificationsBatch(
                eventTargets,
                `Calendar Event: ${payload.title}`,
                `${payload.eventType.toUpperCase()} on ${payload.startDate}${
                  payload.description ? ` — ${payload.description}` : ''
                }`,
                'announcement',
                'calendar'
              );
            }}
            onDeleteEvent={async (id) => {
              await removeDocument('calendarEvents', id);
              setEvents((prev) => prev.filter((e) => e.id !== id));
            }}
            onCreateAnnouncement={async (payload) => {
              const id = makeSafeId('ann');
              await createImmutableDoc(
                'announcements',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>)
              );
              setAnnouncements((prev) => mergeById(prev, [{ ...payload, id } as Announcement]));
              await logAudit('Published Announcement', payload.title, payload.category);
              const annTargets = directory
                .filter((d) => {
                  if (d.status !== 'active') return false;
                  if (payload.targetAudience === 'all') return true;
                  if (payload.targetAudience === 'learners') return d.role === 'learner';
                  if (payload.targetAudience === 'parents') return d.role === 'parent';
                  if (payload.targetAudience === 'teachers') return d.role === 'teacher';
                  if (payload.targetAudience === 'group') {
                    const targetGroupIds = new Set(payload.groupIds ?? []);
                    return (d.groupIds ?? []).some((gid) => targetGroupIds.has(gid));
                  }
                  return false;
                })
                .map((d) => d.authUid || d.id);
              void sendNotificationsBatch(
                annTargets,
                `Announcement: ${payload.title}`,
                payload.body,
                'announcement',
                'announcements'
              );
            }}
            onDeleteAnnouncement={async (id) => {
              await removeDocument('announcements', id);
              setAnnouncements((prev) => prev.filter((a) => a.id !== id));
            }}
          />
        )}

        {activeTab === 'chat' && (
          <ChatAndModerationView
            profile={profile}
            activeRole={profile.role}
            isActualAdmin={profile.role === 'admin'}
            subjects={subjects}
            directory={directory}
            chatRooms={chatRooms}
            moderationConfig={moderationConfig}
            onCreateRoom={async (payload) => {
              const id = makeSafeId('room');
              await upsertDocument(
                'chatRooms',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>),
                true
              );
              setChatRooms((prev) => mergeById(prev, [{ ...payload, id } as ChatRoom]));
              await logAudit('Created Chat Channel', payload.name, payload.type);
            }}
            onToggleRoomLock={async (room) => {
              await upsertDocument('chatRooms', room.id, { isLocked: !room.isLocked }, false);
              setChatRooms((prev) =>
                prev.map((r) => (r.id === room.id ? { ...r, isLocked: !r.isLocked } : r))
              );
              await logAudit(room.isLocked ? 'Unlocked Chat Channel' : 'Locked Chat Channel', room.name);
            }}
            onUpdateRoomMembers={async (roomId, participantUids) => {
              await upsertDocument('chatRooms', roomId, { participantUids }, false);
              setChatRooms((prev) =>
                prev.map((r) => (r.id === roomId ? { ...r, participantUids } : r))
              );
              await logAudit('Updated Chat Channel Members', roomId, `${participantUids.length} members`);
            }}
            onUpdateModerationConfig={async (partial) => {
              const next: ModerationConfig = {
                allowAiAnalysis: moderationConfig?.allowAiAnalysis ?? true,
                enableTeacherAiReports: moderationConfig?.enableTeacherAiReports ?? true,
                enableLearnerAiInsights: moderationConfig?.enableLearnerAiInsights ?? true,
                enableParentAiReports: moderationConfig?.enableParentAiReports ?? true,
                requireAdminApprovalForParentAi:
                  moderationConfig?.requireAdminApprovalForParentAi ?? true,
                enableAiChatModeration: moderationConfig?.enableAiChatModeration ?? true,
                enableLeaderboards: moderationConfig?.enableLeaderboards ?? true,
                allowLearnerChatImages: moderationConfig?.allowLearnerChatImages ?? false,
                blockedWords: moderationConfig?.blockedWords ?? ['stupid', 'idiot', 'cheat'],
                ...partial,
                updatedByUid: profile.uid,
              };
              try {
                await setDoc(doc(db, 'moderationConfig', 'global'), {
                  ...next,
                  updatedAt: serverTimestamp(),
                });
                setModerationConfig(next);
              } catch (err) {
                handleFirestoreError(err, OperationType.UPDATE, 'moderationConfig/global');
              }
            }}
            onLogAudit={logAudit}
            onNotifyRoomMessage={async (room, text) => {
              await notifyRoomParticipants(room, profile.fullName, text);
            }}
          />
        )}

        {activeTab === 'people' && (profile.role === 'admin' || profile.role === 'teacher') && (
          <PeopleAndGroupsView
            profile={profile}
            subjects={subjects}
            gradeBundles={gradeBundles}
            subjectStreams={subjectStreams}
            directory={directory}
            groups={groups}
            attendance={attendance}
            onCreateDirectoryMember={async (payload, initialPassword) => {
              const id = makeSafeId(
                payload.role === 'teacher' ? 'teacher' : payload.role === 'parent' ? 'parent' : 'learner'
              );
              let provisionedUid = payload.authUid || '';
              if (payload.email && initialPassword) {
                const createdAuth = await provisionEmailPasswordAccount(payload.email, initialPassword);
                provisionedUid = createdAuth.uid;
                void authFetch('/api/auth/register-portal-user', {
                  method: 'POST',
                  body: JSON.stringify({
                    uid: provisionedUid,
                    email: payload.email,
                    fullName: payload.fullName,
                    role: payload.role,
                    grade: payload.grade,
                    subjectIds: payload.subjectIds,
                    teachingAssignments: payload.teachingAssignments,
                    password: initialPassword,
                  }),
                }).catch(() => undefined);
              }
              const recordPayload = {
                ...payload,
                authUid: provisionedUid,
                mustChangePasscode: initialPassword ? false : payload.mustChangePasscode,
              };
              await upsertDocument(
                'directory',
                id,
                stripUndefined(recordPayload as unknown as Record<string, unknown>),
                true
              );
              const createdMember: DirectoryMember = { ...recordPayload, id } as DirectoryMember;
              setDirectory((prev) => mergeById(prev, [createdMember]));
              await syncInviteForMember(id, recordPayload);

              if (createdMember.role === 'learner' && (createdMember.parentIds?.length ?? 0) > 0) {
                const learnerKeys = [id, provisionedUid].filter(Boolean);
                const matchingParents = directory.filter(
                  (d) =>
                    d.role === 'parent' &&
                    ((createdMember.parentIds ?? []).includes(d.id) ||
                      (d.authUid ? (createdMember.parentIds ?? []).includes(d.authUid) : false))
                );
                for (const p of matchingParents) {
                  const nextChildIds = Array.from(new Set([...(p.childIds ?? []), ...learnerKeys]));
                  await upsertDocument('directory', p.id, { childIds: nextChildIds }, false).catch(() => undefined);
                  if (p.authUid) {
                    await updateDoc(doc(db, 'users', p.authUid), {
                      linkedChildUids: nextChildIds,
                      updatedAt: serverTimestamp(),
                    }).catch(() => undefined);
                  }
                }
                setDirectory((prev) =>
                  prev.map((d) =>
                    matchingParents.some((mp) => mp.id === d.id)
                      ? { ...d, childIds: Array.from(new Set([...(d.childIds ?? []), ...learnerKeys])) }
                      : d
                  )
                );
              } else if (createdMember.role === 'parent' && (createdMember.childIds?.length ?? 0) > 0) {
                const parentKeys = [id, provisionedUid].filter(Boolean);
                const matchingChildren = directory.filter(
                  (d) =>
                    d.role === 'learner' &&
                    ((createdMember.childIds ?? []).includes(d.id) ||
                      (d.authUid ? (createdMember.childIds ?? []).includes(d.authUid) : false))
                );
                for (const child of matchingChildren) {
                  const nextParentIds = Array.from(new Set([...(child.parentIds ?? []), ...parentKeys]));
                  await upsertDocument('directory', child.id, { parentIds: nextParentIds }, false).catch(() => undefined);
                  if (child.authUid) {
                    await updateDoc(doc(db, 'users', child.authUid), {
                      linkedParentUids: nextParentIds,
                      updatedAt: serverTimestamp(),
                    }).catch(() => undefined);
                  }
                }
                setDirectory((prev) =>
                  prev.map((d) =>
                    matchingChildren.some((mc) => mc.id === d.id)
                      ? { ...d, parentIds: Array.from(new Set([...(d.parentIds ?? []), ...parentKeys])) }
                      : d
                  )
                );
              }

              await logAudit('Created Account', payload.fullName, `${payload.role} · ${payload.username}`);
            }}
            onProvisionUserPassword={async (memberId, memberEmail, password) => {
              const { uid } = await provisionEmailPasswordAccount(memberEmail, password);
              const existingMember = directory.find((d) => d.id === memberId);
              const cleanEmail = memberEmail.trim().toLowerCase();
              void authFetch('/api/auth/register-portal-user', {
                method: 'POST',
                body: JSON.stringify({
                  uid,
                  email: cleanEmail,
                  fullName: existingMember?.fullName || cleanEmail.split('@')[0],
                  role: existingMember?.role || 'learner',
                  grade: existingMember?.grade,
                  subjectIds: existingMember?.subjectIds,
                  teachingAssignments: existingMember?.teachingAssignments,
                  password,
                }),
              }).catch(() => undefined);
              await upsertDocument(
                'directory',
                memberId,
                {
                  authUid: uid,
                  email: cleanEmail,
                  mustChangePasscode: false,
                },
                false
              );
              setDirectory((prev) =>
                prev.map((d) =>
                  d.id === memberId
                    ? { ...d, authUid: uid, email: cleanEmail, mustChangePasscode: false }
                    : d
                )
              );
              if (existingMember) {
                await syncInviteForMember(memberId, {
                  ...existingMember,
                  authUid: uid,
                  email: cleanEmail,
                });
              }
              await logAudit('Created User Login Password', existingMember?.fullName || cleanEmail, cleanEmail);
            }}
            onAdminChangeUserPassword={async (memberId, memberEmail, currentPassword, newPassword) => {
              await updateUserPasswordWithCurrent(memberEmail, currentPassword, newPassword);
              const existingMember = directory.find((d) => d.id === memberId);
              await logAudit('Changed User Login Password', existingMember?.fullName || memberEmail, memberEmail);
            }}
            onSendUserPasswordReset={async (memberEmail) => {
              await requestPasswordResetEmail(memberEmail);
              await logAudit('Sent Password Reset Email', memberEmail);
            }}
            onBulkImportLearners={async (rows) => {
              const batch = writeBatch(db);
              const now = serverTimestamp();
              rows.forEach((row) => {
                const id = makeSafeId('learner');
                const parts = row.fullName.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
                const gr = row.grade.toLowerCase().includes('r')
                  ? 'r'
                  : row.grade.replace(/[^0-9]/g, '') || '11';
                const username = `${parts[0]?.[0] ?? 'l'}${parts[parts.length - 1] ?? 'user'}.gr${gr}`;
                const matchedParent = directory.find(
                  (d) => d.role === 'parent' && d.username === row.parentHint
                );
                batch.set(doc(db, 'directory', id), {
                  id,
                  authUid: '',
                  fullName: row.fullName,
                  username,
                  role: 'learner',
                  schoolPhase: getPhaseForGrade(row.grade),
                  grade: row.grade,
                  homeLanguageId: row.homeLanguageId ?? '',
                  status: 'active',
                  subjectIds: row.subjectIds,
                  groupIds: [],
                  teacherIds: [],
                  parentIds: matchedParent ? [matchedParent.id] : [],
                  childIds: [],
                  mustChangePasscode: true,
                  tempPasscodeHint: `Lawley#${Math.floor(1000 + Math.random() * 9000)}`,
                  streakDays: 0,
                  badges: [],
                  createdByUid: profile.uid,
                  createdAt: now,
                  updatedAt: now,
                });
              });
              try {
                await batch.commit();
                await logAudit('Bulk CSV Imported Learners', `${rows.length} learners`);
                await refreshData();
                return rows.length;
              } catch (err) {
                handleFirestoreError(err, OperationType.WRITE, 'directory/bulk-import');
              }
            }}
            onUpdateDirectoryMember={async (id, partial) => {
              const existingMember = directory.find((d) => d.id === id);
              await upsertDocument('directory', id, stripUndefined(partial as Record<string, unknown>), false);
              const merged = existingMember ? { ...existingMember, ...partial } : null;
              if (merged) {
                await syncInviteForMember(id, merged);
                if (merged.authUid) {
                  try {
                    await updateDoc(
                      doc(db, 'users', merged.authUid),
                      stripUndefined({
                        fullName: merged.fullName,
                        role: merged.role,
                        schoolPhase: merged.schoolPhase,
                        grade: merged.grade,
                        streamId: merged.streamId,
                        streamName: merged.streamName,
                        homeLanguageId: merged.homeLanguageId,
                        subjectIds: merged.subjectIds,
                        teachingAssignments: merged.teachingAssignments,
                        linkedParentUids: merged.parentIds ?? [],
                        linkedChildUids: merged.childIds ?? [],
                        status: merged.status,
                        mustChangePasscode: merged.mustChangePasscode,
                        updatedAt: serverTimestamp(),
                      })
                    );
                  } catch {
                    // User profile may not exist yet before first login
                  }
                }

                // Bidirectional Parent-Child Directory & User sync
                if (merged.role === 'learner' && partial.parentIds !== undefined) {
                  const learnerKeys = [merged.id, ...(merged.authUid ? [merged.authUid] : [])];
                  const nextParentSet = new Set(partial.parentIds);
                  const allParents = directory.filter((d) => d.role === 'parent');
                  const updatedParents = new Map<string, string[]>();
                  for (const p of allParents) {
                    const isLinked =
                      nextParentSet.has(p.id) || (p.authUid ? nextParentSet.has(p.authUid) : false);
                    const cur = p.childIds ?? [];
                    const hadLearner = learnerKeys.some((k) => cur.includes(k));
                    if (isLinked && !hadLearner) {
                      const next = Array.from(new Set([...cur, ...learnerKeys]));
                      updatedParents.set(p.id, next);
                      await upsertDocument('directory', p.id, { childIds: next }, false).catch(() => undefined);
                      if (p.authUid) {
                        await updateDoc(doc(db, 'users', p.authUid), {
                          linkedChildUids: next,
                          updatedAt: serverTimestamp(),
                        }).catch(() => undefined);
                      }
                    } else if (!isLinked && hadLearner) {
                      const next = cur.filter((cid) => !learnerKeys.includes(cid));
                      updatedParents.set(p.id, next);
                      await upsertDocument('directory', p.id, { childIds: next }, false).catch(() => undefined);
                      if (p.authUid) {
                        await updateDoc(doc(db, 'users', p.authUid), {
                          linkedChildUids: next,
                          updatedAt: serverTimestamp(),
                        }).catch(() => undefined);
                      }
                    }
                  }
                  if (updatedParents.size > 0) {
                    setDirectory((prev) =>
                      prev.map((d) =>
                        updatedParents.has(d.id) ? { ...d, childIds: updatedParents.get(d.id)! } : d
                      )
                    );
                  }
                } else if (merged.role === 'parent' && partial.childIds !== undefined) {
                  const parentKeys = [merged.id, ...(merged.authUid ? [merged.authUid] : [])];
                  const nextChildSet = new Set(partial.childIds);
                  const allLearners = directory.filter((d) => d.role === 'learner');
                  const updatedLearners = new Map<string, string[]>();
                  for (const child of allLearners) {
                    const isLinked =
                      nextChildSet.has(child.id) || (child.authUid ? nextChildSet.has(child.authUid) : false);
                    const cur = child.parentIds ?? [];
                    const hadParent = parentKeys.some((k) => cur.includes(k));
                    if (isLinked && !hadParent) {
                      const next = Array.from(new Set([...cur, ...parentKeys]));
                      updatedLearners.set(child.id, next);
                      await upsertDocument('directory', child.id, { parentIds: next }, false).catch(() => undefined);
                      if (child.authUid) {
                        await updateDoc(doc(db, 'users', child.authUid), {
                          linkedParentUids: next,
                          updatedAt: serverTimestamp(),
                        }).catch(() => undefined);
                      }
                    } else if (!isLinked && hadParent) {
                      const next = cur.filter((pid) => !parentKeys.includes(pid));
                      updatedLearners.set(child.id, next);
                      await upsertDocument('directory', child.id, { parentIds: next }, false).catch(() => undefined);
                      if (child.authUid) {
                        await updateDoc(doc(db, 'users', child.authUid), {
                          linkedParentUids: next,
                          updatedAt: serverTimestamp(),
                        }).catch(() => undefined);
                      }
                    }
                  }
                  if (updatedLearners.size > 0) {
                    setDirectory((prev) =>
                      prev.map((d) =>
                        updatedLearners.has(d.id) ? { ...d, parentIds: updatedLearners.get(d.id)! } : d
                      )
                    );
                  }
                }
                if (merged.email) {
                  void authFetch('/api/auth/sync-directory-roles', {
                    method: 'POST',
                    body: JSON.stringify({
                      members: [
                        {
                          uid: merged.authUid || merged.id,
                          email: merged.email,
                          fullName: merged.fullName,
                          role: merged.role,
                          grade: merged.grade,
                          subjectIds: merged.subjectIds,
                          teachingAssignments: merged.teachingAssignments,
                          status: merged.status,
                        },
                      ],
                    }),
                  }).catch(() => undefined);
                }
              }
              setDirectory((prev) =>
                prev.map((d) => (d.id === id ? { ...d, ...partial } : d))
              );
              await logAudit('Updated Account', existingMember?.fullName || id, partial.status || 'edited');
            }}
            onDeleteDirectoryMember={async (id) => {
              const existingMember = directory.find((d) => d.id === id);
              await removeDocument('directory', id);
              if (existingMember?.email) {
                try {
                  await removeDocument('userInvites', emailToInviteId(existingMember.email));
                } catch {
                  // Ignore if no invite doc existed
                }
                void authFetch('/api/auth/sync-directory-roles', {
                  method: 'POST',
                  body: JSON.stringify({
                    members: [
                      {
                        uid: existingMember.authUid || existingMember.id,
                        email: existingMember.email,
                        fullName: existingMember.fullName,
                        role: existingMember.role,
                        status: 'inactive',
                      },
                    ],
                  }),
                }).catch(() => undefined);
              }
              setDirectory((prev) => prev.filter((d) => d.id !== id));
              await logAudit('Deleted Account', existingMember?.fullName || id);
            }}
            onCreateGroup={async (payload) => {
              const id = makeSafeId('grp');
              await upsertDocument(
                'groups',
                id,
                stripUndefined(payload as unknown as Record<string, unknown>),
                true
              );
              setGroups((prev) => mergeById(prev, [{ ...payload, id } as LearningGroup]));
              await logAudit('Created Study Group', payload.name, payload.grade);
            }}
            onUpdateGroup={async (id, partial) => {
              await upsertDocument('groups', id, stripUndefined(partial as Record<string, unknown>), false);
              setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...partial } : g)));
              await logAudit('Updated Study Group', id);
            }}
            onDeleteGroup={async (id) => {
              await removeDocument('groups', id);
              setGroups((prev) => prev.filter((g) => g.id !== id));
              await logAudit('Deleted Study Group', id);
            }}
            onRecordAttendance={async (records) => {
              const batch = writeBatch(db);
              const now = serverTimestamp();
              const createdRecords: AttendanceRecord[] = [];
              records.forEach((rec) => {
                const id = makeSafeId('att');
                const learnerMember = directory.find(
                  (d) => d.id === rec.learnerUid || d.authUid === rec.learnerUid
                );
                const resolvedLearnerUid = learnerMember?.authUid || rec.learnerUid;
                const resolvedParents = Array.from(
                  new Set(
                    [...(rec.parentUids ?? []), ...(learnerMember?.parentIds ?? [])].flatMap(
                      (pid) => {
                        const parentMember = directory.find(
                          (d) => d.id === pid || d.authUid === pid
                        );
                        if (!parentMember) return [pid];
                        return parentMember.authUid
                          ? [parentMember.authUid, parentMember.id]
                          : [parentMember.id];
                      }
                    )
                  )
                ).filter(Boolean);
                const fullRec: AttendanceRecord = {
                  id,
                  date: rec.date,
                  groupId: rec.groupId ?? '',
                  subjectId: rec.subjectId,
                  learnerUid: resolvedLearnerUid,
                  learnerName: rec.learnerName || learnerMember?.fullName || '',
                  parentUids: resolvedParents,
                  status: rec.status,
                  notes: rec.notes ?? '',
                  recordedByUid: rec.recordedByUid,
                };
                batch.set(doc(db, 'attendance', id), {
                  ...fullRec,
                  createdAt: now,
                });
                createdRecords.push(fullRec);
              });
              try {
                await batch.commit();
                setAttendance((prev) => mergeById(prev, createdRecords));
                await logAudit('Recorded Attendance', `${createdRecords.length} learners`);
              } catch (err) {
                handleFirestoreError(err, OperationType.WRITE, 'attendance/batch');
              }
            }}
          />
        )}

        {(activeTab === 'fees' || activeTab === 'community' || activeTab === 'help') && (
          <FeesCommunityHelpView
            mode={activeTab}
            profile={profile}
            activeRole={profile.role}
            directory={directory}
            fees={fees}
            onCreateFee={async (payload) => {
              const id = makeSafeId('fee');
              const learnerMember = directory.find(
                (d) => d.id === payload.learnerUid || d.authUid === payload.learnerUid
              );
              const resolvedLearnerUid = learnerMember?.authUid || payload.learnerUid;
              const rawParentIds = Array.from(
                new Set([...(payload.parentUids ?? []), ...(learnerMember?.parentIds ?? [])])
              );
              const resolvedParentUids = Array.from(
                new Set(
                  rawParentIds.flatMap((pid) => {
                    const parentMember = directory.find((d) => d.id === pid || d.authUid === pid);
                    if (!parentMember) return [pid];
                    return parentMember.authUid
                      ? [parentMember.authUid, parentMember.id]
                      : [parentMember.id];
                  })
                )
              ).filter(Boolean);

              const feePayload = {
                ...payload,
                learnerUid: resolvedLearnerUid,
                parentUids: resolvedParentUids,
              };

              await upsertDocument(
                'fees',
                id,
                stripUndefined(feePayload as unknown as Record<string, unknown>),
                true
              );
              setFees((prev) => mergeById(prev, [{ ...feePayload, id } as FeeRecord]));

              const notifyUids = new Set<string>();
              if (resolvedLearnerUid) notifyUids.add(resolvedLearnerUid);
              for (const pid of resolvedParentUids) {
                const parentMember = directory.find((d) => d.id === pid || d.authUid === pid);
                notifyUids.add(parentMember?.authUid || pid);
              }
              const notifTitle = `Fee Reminder: R${feePayload.amountZar} Due (${feePayload.learnerName})`;
              const notifBody =
                feePayload.message ||
                `Outstanding tuition balance of R${feePayload.amountZar} due on ${feePayload.dueDate}.`;
              await Promise.allSettled(
                Array.from(notifyUids)
                  .filter((uid) => uid && uid !== profile.uid)
                  .map((uid) => sendNotification(uid, notifTitle, notifBody, 'fee', 'fees'))
              );

              await logAudit('Created Fee Record', feePayload.learnerName, `R${feePayload.amountZar}`);
            }}
            onUpdateFeeStatus={async (fee, status) => {
              const message =
                status === 'paid'
                  ? 'Thank you! This tuition balance has been settled.'
                  : fee.message || `Fee Reminder: Outstanding balance R${fee.amountZar}`;
              await upsertDocument('fees', fee.id, { status, message }, false);
              setFees((prev) =>
                prev.map((f) => (f.id === fee.id ? { ...f, status, message } : f))
              );
              if (status === 'paid') {
                const targets = new Set<string>([fee.learnerUid, ...(fee.parentUids ?? [])]);
                await Promise.allSettled(
                  Array.from(targets)
                    .filter((uid) => uid && uid !== profile.uid)
                    .map((uid) =>
                      sendNotification(
                        uid,
                        `Tuition Paid: R${fee.amountZar} (${fee.learnerName})`,
                        message,
                        'fee',
                        'fees'
                      )
                    )
                );
              }
              await logAudit('Updated Fee Status', fee.learnerName, status);
            }}
            onDeleteFee={async (id) => {
              await removeDocument('fees', id);
              setFees((prev) => prev.filter((f) => f.id !== id));
              await logAudit('Deleted Fee Record', id);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            profile={profile}
            hasPasswordLogin={Boolean(
              authUser?.providerData?.some((p) => p.providerId === 'password')
            )}
            customOnlyMode={!authUser && Boolean(customSession)}
            demoState={demoState}
            counts={{
              subjects: subjects.length,
              users: directory.length,
              lessons: lessons.length,
              tasks: studyPlan.length,
              timetableSlots: timetableSlots.length,
              chatRooms: chatRooms.length,
            }}
            onLoadDemoData={handleLoadDemoData}
            onRemoveDemoData={handleRemoveDemoData}
            onExportBackup={async () => {
              const res = await exportWorkspaceBackup();
              await logAudit(
                'Exported Workspace Backup',
                'Firestore Migration',
                `${res.totalDocs} records exported`
              );
              return res;
            }}
            onImportBackup={async (payload) => {
              const res = await importWorkspaceBackup(payload, profile.uid);
              await logAudit(
                'Imported Workspace Backup',
                'Firestore Migration',
                `${res.imported} imported, ${res.skippedExisting} skipped`
              );
              await refreshData();
              return `Imported ${res.imported} record(s) into Firestore (${res.skippedExisting} existing skipped).`;
            }}
            onChangeAccountPassword={async (newPassword, currentPassword) => {
              const result = await changeCurrentUserPassword(newPassword, currentPassword);
              await updateDoc(doc(db, 'users', profile.uid), {
                mustChangePasscode: false,
                updatedAt: serverTimestamp(),
              });
              setProfile({ ...profile, mustChangePasscode: false });
              await logAudit(
                result === 'linked' ? 'Added Email & Password Login' : 'Changed Account Password',
                profile.email
              );
              return result;
            }}
          />
        )}
      </AppShell>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LMSWorkspace />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
