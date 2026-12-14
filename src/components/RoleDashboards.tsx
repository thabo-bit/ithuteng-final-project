import React, { useMemo, useState } from 'react';
import {
  Users,
  BookOpen,
  ClipboardCheck,
  Wallet,
  Sparkles,
  Award,
  Flame,
  Calendar,
  CheckCircle2,
  Plus,
  Trash2,
  AlertCircle,
  MessageSquareHeart,
  ArrowRight,
  Clock,
  BarChart3,
  Megaphone,
  Camera,
} from 'lucide-react';
import type {
  AiReport,
  Announcement,
  Assessment,
  AttendanceRecord,
  AuditLog,
  CalendarEvent,
  CurriculumConfig,
  DirectoryMember,
  FeeRecord,
  LeaderboardEntry,
  LearningGroup,
  Lesson,
  LessonProgress,
  NavTab,
  ParentFeedback,
  StudyPlanItem,
  Subject,
  SubjectStream,
  Submission,
  TimetableSlot,
  UserProfile,
} from '../types/lms';
import { CAMPUS_GALLERY_PHOTOS, MOTIVATIONAL_QUOTES, SubjectIllustration } from './Illustrations';
import { getPhaseForGrade } from '../data/capsCurriculum';

interface DashboardProps {
  profile: UserProfile;
  subjects: Subject[];
  subjectStreams?: SubjectStream[];
  directory: DirectoryMember[];
  groups: LearningGroup[];
  lessons: Lesson[];
  lessonProgress: LessonProgress[];
  assessments: Assessment[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  events: CalendarEvent[];
  announcements: Announcement[];
  fees: FeeRecord[];
  aiReports: AiReport[];
  studyPlan: StudyPlanItem[];
  leaderboard: LeaderboardEntry[];
  auditLogs: AuditLog[];
  parentFeedback?: ParentFeedback[];
  timetableSlots?: TimetableSlot[];
  curriculumConfig?: CurriculumConfig | null;
  onNavigate: (tab: NavTab, subjectId?: string) => void;
  onAddStudyTask: (
    title: string,
    subjectId: string,
    dueDate: string,
    learnerUid?: string
  ) => Promise<void>;
  onToggleStudyTask: (item: StudyPlanItem) => Promise<void>;
  onDeleteStudyTask: (id: string) => Promise<void>;
  onSubmitParentFeedback: (
    childUid: string,
    childName: string,
    satisfaction: ParentFeedback['satisfaction'],
    comment: string
  ) => Promise<void>;
}

function getFeedbackTimeMs(fb: ParentFeedback): number {
  const c = fb.createdAt as { toMillis?: () => number; seconds?: number } | string | undefined;
  if (c && typeof c === 'object') {
    if (typeof c.toMillis === 'function') return c.toMillis();
    if (typeof c.seconds === 'number') return c.seconds * 1000;
  }
  if (typeof c === 'string') {
    const parsed = Date.parse(c);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const match = fb.id.match(/(\d{10,13})/);
  return match ? Number(match[1]) : 0;
}

export function RoleDashboards(props: DashboardProps) {
  const {
    profile,
    subjects,
    subjectStreams = [],
    directory,
    groups,
    lessons,
    lessonProgress,
    assessments,
    submissions,
    attendance,
    events,
    announcements,
    fees,
    aiReports,
    studyPlan,
    leaderboard,
    auditLogs,
    parentFeedback = [],
    timetableSlots = [],
    curriculumConfig,
    onNavigate,
    onAddStudyTask,
    onToggleStudyTask,
    onDeleteStudyTask,
    onSubmitParentFeedback,
  } = props;

  const findSubjectTeacher = (grade: string | undefined, subjectId: string, subj?: Subject): string => {
    const exactTeacher = directory.find(
      (d) =>
        (d.role === 'teacher' || d.role === 'admin') &&
        d.teachingAssignments?.some(
          (a) => a.subjectId === subjectId && (!grade || a.grade === grade)
        )
    );
    if (exactTeacher) return exactTeacher.fullName;
    const teacherUids = subj?.teacherUids ?? [];
    if (teacherUids.length > 0) {
      const fallback = directory.find(
        (d) =>
          teacherUids.includes(d.id) ||
          Boolean(d.authUid && teacherUids.includes(d.authUid))
      );
      if (fallback) return fallback.fullName;
    }
    return 'Assigned Educator';
  };

  const role = profile.role;

  const [quote] = useState(() => MOTIVATIONAL_QUOTES[new Date().getDate() % MOTIVATIONAL_QUOTES.length]);

  // Learner study planner inputs
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubject, setTaskSubject] = useState(subjects[0]?.id ?? '');
  const [taskDate, setTaskDate] = useState('2026-12-18');
  const [adminTaskLearnerFilter, setAdminTaskLearnerFilter] = useState<string>('ALL');
  const [adminAssignLearnerUid, setAdminAssignLearnerUid] = useState<string>('');

  // Parent child selection & satisfaction state
  const learners = useMemo(() => directory.filter((d) => d.role === 'learner'), [directory]);
  const teachers = useMemo(() => directory.filter((d) => d.role === 'teacher'), [directory]);
  const parents = useMemo(() => directory.filter((d) => d.role === 'parent'), [directory]);

  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [events]
  );

  const sortedTimetable = useMemo(() => {
    const order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return [...timetableSlots].sort((a, b) => {
      const d = order.indexOf(a.dayOfWeek) - order.indexOf(b.dayOfWeek);
      return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
    });
  }, [timetableSlots]);

  const myDir = useMemo(
    () =>
      directory.find(
        (d) =>
          d.authUid === profile.uid ||
          d.id === profile.uid ||
          (profile.email && d.email?.toLowerCase() === profile.email.toLowerCase())
      ) ?? null,
    [directory, profile.uid, profile.email]
  );

  const parentChildren = useMemo(() => {
    const myIds = new Set<string>([profile.uid]);
    if (myDir?.id) myIds.add(myDir.id);
    if (myDir?.authUid) myIds.add(myDir.authUid);
    const linked = new Set<string>([
      ...(profile.linkedChildUids ?? []),
      ...(myDir?.childIds ?? []),
    ]);
    return learners.filter(
      (l) =>
        linked.has(l.id) ||
        (l.authUid ? linked.has(l.authUid) : false) ||
        Boolean(l.parentIds && l.parentIds.some((pid) => myIds.has(pid)))
    );
  }, [learners, profile.uid, profile.linkedChildUids, myDir]);

  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const activeChild =
    parentChildren.find((c) => c.id === selectedChildId) ?? parentChildren[0] ?? null;

  const [satisfaction, setSatisfaction] =
    useState<ParentFeedback['satisfaction']>('very_happy');
  const [parentComment, setParentComment] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [sendingFeedback, setSendingFeedback] = useState(false);

  const totalOutstandingZar = useMemo(
    () => fees.filter((f) => f.status !== 'paid').reduce((sum, f) => sum + f.amountZar, 0),
    [fees]
  );

  const avgScore = useMemo(() => {
    const graded = submissions.filter((s) => typeof s.percentage === 'number');
    if (graded.length === 0) return 0;
    return Math.round(graded.reduce((acc, s) => acc + (s.percentage ?? 0), 0) / graded.length);
  }, [submissions]);

  const pendingMarking = useMemo(
    () => submissions.filter((s) => s.status === 'submitted'),
    [submissions]
  );

  const pinnedAnnouncements = useMemo(
    () => announcements.slice(0, 3),
    [announcements]
  );

  const learnerSubjects = useMemo(() => {
    const active = subjects.filter((s) => s.status !== 'inactive');
    if (role !== 'learner') return active;
    const regIds = new Set<string>([
      ...(profile.subjectIds ?? []),
      ...(myDir?.subjectIds ?? []),
    ]);
    if (profile.homeLanguageId) regIds.add(profile.homeLanguageId);
    if (myDir?.homeLanguageId) regIds.add(myDir.homeLanguageId);
    if (regIds.size > 0) {
      return active.filter((s) => regIds.has(s.id));
    }
    const grade = profile.grade || myDir?.grade;
    if (grade) {
      return active.filter((s) => (s.grades ?? []).includes(grade));
    }
    return active;
  }, [subjects, role, profile.subjectIds, profile.homeLanguageId, profile.grade, myDir]);

  const homeLanguageSubject = useMemo(
    () => subjects.find((s) => s.id === profile.homeLanguageId) ?? null,
    [subjects, profile.homeLanguageId]
  );

  if (role === 'admin') {
    const attentionLearners = submissions.filter((s) => (s.percentage ?? 100) < 50);
    return (
      <div className="space-y-6">
        {/* Welcome Hero */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#25A89A]">
              Ithuteng Extra Lessons · 1029 Kokotela ANC, Lawley 2{curriculumConfig?.activeTerm ? ` · ${curriculumConfig.activeTerm}` : ''}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
              Administrator Control Centre
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Oversee Grade R–12 CAPS subjects, user provisioning, timetables, fees, and Gemini AI governance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('curriculum')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#26334A] text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[#25A89A]" />
              <span>CAPS Curriculum ({subjects.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('people')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Manage Users & Groups</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total Learners', value: learners.length, icon: Users, color: '#2457A6' },
            { label: 'Teachers', value: teachers.length, icon: BookOpen, color: '#25A89A' },
            { label: 'Active Parents', value: parents.length, icon: Users, color: '#3B6FD8' },
            { label: 'Study Groups', value: groups.length, icon: ClipboardCheck, color: '#D97706' },
            { label: 'Outstanding Fees', value: `R${totalOutstandingZar.toLocaleString()}`, icon: Wallet, color: '#DC2626' },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">{stat.label}</span>
                  <Icon className="w-4 h-4" style={{ color: stat.color }} />
                </div>
                <p className="font-display text-2xl font-bold text-[#26334A] mt-2 tabular-nums">
                  {stat.value}
                </p>
              </div>
            );
          })}
        </div>

        {/* Main 2-column grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Overall Performance & Attention */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Platform Academic Health
                  </h2>
                  <p className="text-xs text-slate-500">
                    Average assessment score: <span className="font-semibold text-[#2457A6] tabular-nums">{avgScore}%</span> · {submissions.length} total submissions
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('ai_center')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Open Gemini AI Hub</span>
                </button>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-500 mb-3">
                  Learners Requiring Additional Support (&lt; 50%)
                </h3>
                {attentionLearners.length === 0 ? (
                  <p className="text-sm text-slate-500">All recorded learners are performing above 50%.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {attentionLearners.map((s) => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[#26334A]">{s.learnerName}</p>
                          <p className="text-xs text-slate-500">{s.assessmentTitle}</p>
                        </div>
                        <span className="text-sm font-semibold text-amber-700 tabular-nums">
                          {s.percentage ?? 0}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Parent Feedback & Performance Concerns */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquareHeart className="w-5 h-5 text-[#25A89A]" />
                  <div>
                    <h2 className="font-display font-semibold text-base text-[#26334A]">
                      Parent Performance Feedback ({parentFeedback.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Direct alerts from parents about their child&apos;s academic progress.
                    </p>
                  </div>
                </div>
                {(() => {
                  const urgentCount = parentFeedback.filter(
                    (f) =>
                      f.satisfaction === 'needs_improvement' ||
                      f.satisfaction === 'speak_to_teacher'
                  ).length;
                  return urgentCount > 0 ? (
                    <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold shrink-0 tabular-nums">
                      {urgentCount} Attention Needed
                    </span>
                  ) : null;
                })()}
              </div>
              {parentFeedback.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No parent satisfaction feedback submitted yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
                  {[...parentFeedback]
                    .sort((a, b) => getFeedbackTimeMs(b) - getFeedbackTimeMs(a))
                    .slice(0, 10)
                    .map((fb) => {
                      const isUrgent =
                        fb.satisfaction === 'needs_improvement' ||
                        fb.satisfaction === 'speak_to_teacher';
                      const satLabels: Record<ParentFeedback['satisfaction'], string> = {
                        very_happy: 'Very Happy',
                        satisfied: 'Satisfied',
                        needs_improvement: 'Not Happy · Needs Improvement',
                        speak_to_teacher: 'Urgent · Speak to Teacher',
                      };
                      const timeMs = getFeedbackTimeMs(fb);
                      return (
                        <div key={fb.id} className="py-3 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-[#26334A]">
                              {fb.parentName || 'Parent'} → {fb.childName || 'Learner'}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                isUrgent
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {satLabels[fb.satisfaction] || fb.satisfaction}
                            </span>
                          </div>
                          {fb.comment && (
                            <p className="text-xs text-slate-600 bg-[#F6F8FC] rounded-lg px-3 py-2">
                              “{fb.comment}”
                            </p>
                          )}
                          {timeMs > 0 && (
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              {new Date(timeMs).toLocaleString()}
                            </p>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Students' Study Tasks & Homework Tracker */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Students&rsquo; Study Tasks &amp; Homework ({studyPlan.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    {studyPlan.filter((t) => !t.completed).length} active tasks ·{' '}
                    {studyPlan.filter((t) => t.completed).length} completed across Foundation to FET
                  </p>
                </div>
                <select
                  value={adminTaskLearnerFilter}
                  onChange={(e) => setAdminTaskLearnerFilter(e.target.value)}
                  aria-label="Filter tasks by learner"
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white text-[#26334A]"
                >
                  <option value="ALL">All Learners ({studyPlan.length})</option>
                  {learners.map((l) => (
                    <option key={l.id} value={l.authUid || l.id}>
                      {l.fullName} ({l.grade})
                    </option>
                  ))}
                </select>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const resolvedSubject =
                    taskSubject || subjects.find((s) => s.status === 'active')?.id || '';
                  if (!taskTitle.trim() || !resolvedSubject) return;
                  await onAddStudyTask(
                    taskTitle.trim(),
                    resolvedSubject,
                    taskDate,
                    adminAssignLearnerUid || learners[0]?.authUid || learners[0]?.id || profile.uid
                  );
                  setTaskTitle('');
                }}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Assign a study task to a learner..."
                  className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#2457A6]"
                />
                <select
                  value={adminAssignLearnerUid || learners[0]?.authUid || learners[0]?.id || ''}
                  onChange={(e) => setAdminAssignLearnerUid(e.target.value)}
                  aria-label="Assign task to learner"
                  className="sm:col-span-3 rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white"
                >
                  {learners.length === 0 ? (
                    <option value={profile.uid}>Centre Task</option>
                  ) : (
                    learners.map((l) => (
                      <option key={l.id} value={l.authUid || l.id}>
                        {l.fullName.split(' ')[0]} ({l.grade})
                      </option>
                    ))
                  )}
                </select>
                <select
                  value={taskSubject || subjects.find((s) => s.status === 'active')?.id || ''}
                  onChange={(e) => setTaskSubject(e.target.value)}
                  aria-label="Task subject"
                  className="sm:col-span-2 rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white"
                >
                  {subjects
                    .filter((s) => s.status === 'active')
                    .slice(0, 24)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] cursor-pointer"
                >
                  Assign Task
                </button>
              </form>

              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                {studyPlan
                  .filter(
                    (item) =>
                      adminTaskLearnerFilter === 'ALL' ||
                      item.learnerUid === adminTaskLearnerFilter
                  )
                  .slice(0, 12)
                  .map((item) => {
                    const learnerObj = learners.find(
                      (l) => l.id === item.learnerUid || l.authUid === item.learnerUid
                    );
                    const subjObj = subjects.find((s) => s.id === item.subjectId);
                    return (
                      <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => void onToggleStudyTask(item)}
                          className="flex items-start gap-2.5 text-left min-w-0 cursor-pointer"
                        >
                          <CheckCircle2
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              item.completed ? 'text-emerald-600' : 'text-slate-300'
                            }`}
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-sm truncate ${
                                item.completed
                                  ? 'line-through text-slate-400'
                                  : 'text-[#26334A] font-medium'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              {learnerObj ? `${learnerObj.fullName} (${learnerObj.grade})` : 'Centre Task'}
                              {subjObj ? ` · ${subjObj.name}` : ''}
                              {` · Due ${item.dueDate}`}
                              {item.priority === 'high' ? ' · High Priority' : ''}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteStudyTask(item.id)}
                          aria-label="Delete study task"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Recent Audit Logs */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Recent Platform Activity
              </h2>
              {auditLogs.length === 0 ? (
                <p className="text-sm text-slate-500">No administrative activity logged yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {auditLogs.slice(0, 6).map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#26334A]">{log.action}</p>
                        <p className="text-xs text-slate-500">
                          {log.actorName} · {log.target}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right column: Announcements, Upcoming Calendar & Weekly Schedule */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Recent Announcements
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('announcements')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Manage
                </button>
              </div>
              {pinnedAnnouncements.map((a) => (
                <div key={a.id} className="border-t border-slate-100 pt-3">
                  <p className="text-sm font-semibold text-[#26334A]">{a.title}</p>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{a.body}</p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Weekly Schedule Overview ({sortedTimetable.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Full Timetable
                </button>
              </div>
              {sortedTimetable.length === 0 ? (
                <p className="text-sm text-slate-500">No timetable sessions scheduled yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {sortedTimetable.slice(0, 6).map((slot) => (
                    <div key={slot.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#26334A] truncate">
                          {slot.subjectName || slot.subjectId}
                        </p>
                        <p className="text-xs text-slate-500">
                          {slot.dayOfWeek} · {slot.grade} · {slot.roomOrLink || 'Lawley 2'}
                        </p>
                      </div>
                      <span className="text-xs font-mono text-[#25A89A] tabular-nums shrink-0">
                        {slot.startTime}–{slot.endTime}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Upcoming Activities ({sortedEvents.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Calendar
                </button>
              </div>
              {sortedEvents.slice(0, 6).map((ev) => (
                <div key={ev.id} className="border-t border-slate-100 pt-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#26334A] truncate">{ev.title}</p>
                    <p className="text-xs text-slate-500">{ev.eventType}</p>
                  </div>
                  <span className="text-xs font-mono text-slate-600 tabular-nums shrink-0">
                    {ev.startDate}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (role === 'teacher') {
    const myDir = directory.find(
      (d) => d.authUid === profile.uid || (profile.email && d.email?.toLowerCase() === profile.email.toLowerCase())
    );
    const myAssignments =
      profile.teachingAssignments && profile.teachingAssignments.length > 0
        ? profile.teachingAssignments
        : myDir?.teachingAssignments ?? [];
    const scopedLearners =
      myAssignments.length > 0
        ? learners.filter((l) =>
            myAssignments.some(
              (a) => l.grade === a.grade && (l.subjectIds ?? []).includes(a.subjectId)
            )
          )
        : learners;
    const scopedSubjectIds = new Set(myAssignments.map((a) => a.subjectId));
    const publishedLessons = lessons.filter(
      (l) => l.isPublished && (scopedSubjectIds.size === 0 || scopedSubjectIds.has(l.subjectId))
    );
    const scopedPendingMarking =
      scopedSubjectIds.size > 0
        ? pendingMarking.filter((sub) => scopedSubjectIds.has(sub.subjectId))
        : pendingMarking;

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#25A89A]">
              Educator Workspace · Ithuteng Extra Lessons{curriculumConfig?.activeTerm ? ` · ${curriculumConfig.activeTerm}` : ''}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
              Welcome, {profile.fullName}
            </h1>
            {myAssignments.length > 0 ? (
              <p className="text-xs font-medium text-[#2457A6] mt-1">
                Assigned classes:{' '}
                {myAssignments
                  .map((a) => `${a.grade} ${a.subjectName || subjects.find((s) => s.id === a.subjectId)?.name || a.subjectId}`)
                  .join(' · ')}
              </p>
            ) : (
              <p className="text-sm text-slate-600 mt-1">“{quote}”</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('subjects')}
              className="px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
            >
              Upload Lesson
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assessments')}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#26334A] text-sm font-medium hover:bg-slate-50 cursor-pointer"
            >
              Create Assessment
            </button>
            <button
              type="button"
              onClick={() => onNavigate('timetable')}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#26334A] text-sm font-medium hover:bg-slate-50 cursor-pointer"
            >
              Timetable ({timetableSlots.length})
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs text-slate-500">Assigned Learners</p>
            <p className="font-display text-2xl font-bold text-[#2457A6] mt-1 tabular-nums">{scopedLearners.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs text-slate-500">My Groups</p>
            <p className="font-display text-2xl font-bold text-[#25A89A] mt-1 tabular-nums">{groups.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs text-slate-500">Published Lessons</p>
            <p className="font-display text-2xl font-bold text-[#26334A] mt-1 tabular-nums">{publishedLessons.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs text-slate-500">Awaiting Marking</p>
            <p className="font-display text-2xl font-bold text-amber-600 mt-1 tabular-nums">{scopedPendingMarking.length}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* AI Learning Insights */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#2457A6]" />
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  AI Learning Insights
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ai_center')}
                className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
              >
                Run Deep Analysis
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {aiReports.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  Click “Run Deep Analysis” in Gemini AI Hub to generate data-backed insights for your classes.
                </p>
              ) : (
                aiReports.slice(0, 4).map((rep) => (
                  <div key={rep.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#26334A]">{rep.targetName}</p>
                      <span className="text-xs font-medium text-amber-700">{rep.statusLabel}</span>
                    </div>
                    <p className="text-xs text-slate-600">{rep.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Pending Marking & Groups */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Assignments Awaiting Marking
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('assessments')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Open Queue
                </button>
              </div>
              {pendingMarking.length === 0 ? (
                <p className="text-sm text-slate-500">All submitted assessments have been marked.</p>
              ) : (
                pendingMarking.map((sub) => (
                  <div key={sub.id} className="border-t border-slate-100 pt-3 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-[#26334A]">{sub.learnerName}</p>
                      <p className="text-xs text-slate-500">{sub.assessmentTitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('assessments')}
                      className="text-xs font-medium text-[#25A89A] hover:underline cursor-pointer"
                    >
                      Mark now
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h2 className="font-display font-semibold text-base text-[#26334A]">My Groups</h2>
              {groups.map((g) => (
                <div key={g.id} className="border-t border-slate-100 pt-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-[#26334A]">{g.name}</p>
                    <p className="text-xs text-slate-500">{g.grade}</p>
                  </div>
                  <span className="text-xs text-slate-600 tabular-nums">
                    {g.learnerIds?.length ?? 0} learners
                  </span>
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Weekly Teaching Schedule ({sortedTimetable.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Open Timetable
                </button>
              </div>
              {sortedTimetable.slice(0, 5).map((slot) => (
                <div key={slot.id} className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#26334A] truncate">{slot.subjectName || slot.subjectId}</p>
                    <p className="text-xs text-slate-500">{slot.dayOfWeek} · {slot.grade} · {slot.roomOrLink || 'Lawley 2'}</p>
                  </div>
                  <span className="text-xs font-mono text-[#25A89A] tabular-nums shrink-0">
                    {slot.startTime}–{slot.endTime}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (role === 'parent') {
    const myIds = new Set<string>([profile.uid]);
    if (myDir?.id) myIds.add(myDir.id);
    if (myDir?.authUid) myIds.add(myDir.authUid);

    const activeChildIds = activeChild
      ? new Set<string>([activeChild.id, ...(activeChild.authUid ? [activeChild.authUid] : [])])
      : new Set<string>();

    const childSubjectIds = activeChild
      ? new Set<string>([
          ...(activeChild.subjectIds ?? []),
          ...(activeChild.homeLanguageId ? [activeChild.homeLanguageId] : []),
        ])
      : new Set<string>();

    const childSubjects = activeChild
      ? subjects.filter(
          (s) =>
            s.status === 'active' &&
            (childSubjectIds.size > 0
              ? childSubjectIds.has(s.id)
              : !activeChild.grade || (s.grades ?? []).includes(activeChild.grade))
        )
      : [];

    const childSubmissions = activeChild
      ? submissions.filter(
          (s) => activeChildIds.has(s.learnerUid) || s.learnerName === activeChild.fullName
        )
      : [];
    const childAttendance = activeChild
      ? attendance.filter((a) => activeChildIds.has(a.learnerUid))
      : [];
    const childPresentCount = childAttendance.filter((a) => a.status === 'present').length;
    const childAttendanceRate =
      childAttendance.length > 0
        ? Math.round((childPresentCount / childAttendance.length) * 100)
        : 0;

    const childFees = activeChild
      ? fees.filter(
          (f) =>
            activeChildIds.has(f.learnerUid) ||
            (f.parentUids ?? []).some((pid) => myIds.has(pid))
        )
      : fees.filter((f) => (f.parentUids ?? []).some((pid) => myIds.has(pid)));

    const childCompletedProgress = activeChild
      ? lessonProgress.filter(
          (lp) => lp.completed && activeChildIds.has(lp.learnerUid)
        )
      : [];
    const childCompletedLessons = childCompletedProgress
      .map((lp) => ({
        progress: lp,
        lesson: lessons.find((l) => l.id === lp.lessonId),
        subject: subjects.find((s) => s.id === lp.subjectId),
      }))
      .filter((item) => Boolean(item.lesson || item.subject));

    const childPublishedQuizzes = activeChild
      ? assessments.filter((a) => {
          if (a.status !== 'published') return false;
          const matchesGrade = !activeChild.grade || !a.grade || a.grade === activeChild.grade;
          const matchesSubj =
            childSubjectIds.size === 0 || childSubjectIds.has(a.subjectId);
          return matchesGrade && matchesSubj;
        })
      : [];

    const childSchedule = activeChild
      ? sortedTimetable.filter((slot) => {
          const matchesGrade = !activeChild.grade || slot.grade === activeChild.grade;
          const matchesSubj =
            childSubjectIds.size === 0 || childSubjectIds.has(slot.subjectId);
          return matchesGrade && matchesSubj;
        })
      : [];

    const parentAnnouncements = announcements
      .filter(
        (a) => a.targetAudience === 'all' || a.targetAudience === 'parents'
      )
      .slice(0, 4);

    const childAvg =
      childSubmissions.length > 0
        ? Math.round(
            childSubmissions.reduce((acc, s) => acc + (s.percentage ?? 0), 0) /
              childSubmissions.length
          )
        : 0;

    const childFirstName = activeChild ? activeChild.fullName.split(' ')[0] : 'your child';

    return (
      <div className="space-y-6">
        {/* Header & Linked Child Profile */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#25A89A]">
                Parent Progress Portal · Ithuteng Extra Lessons
              </p>
              <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
                Family Academic Overview
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Track your linked child&apos;s performance, schedule, quizzes, completed lessons, fees, and Lawley 2 updates.
              </p>
            </div>
            {parentChildren.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                {parentChildren.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedChildId(child.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeChild?.id === child.id
                        ? 'bg-white text-[#2457A6] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    {child.fullName} ({child.grade || 'CAPS'})
                  </button>
                ))}
              </div>
            )}
          </div>

          {activeChild ? (
            <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#2457A6]">
                  Linked Learner Profile
                </p>
                <p className="font-display font-bold text-base text-[#26334A]">
                  {activeChild.fullName}{' '}
                  <span className="text-xs font-medium text-slate-500">
                    ({activeChild.grade || 'Grade Pending'} ·{' '}
                    {activeChild.schoolPhase || getPhaseForGrade(activeChild.grade)} Phase
                    {activeChild.streamName ? ` · ${activeChild.streamName}` : ''})
                  </span>
                </p>
                <p className="text-xs text-slate-600">
                  Registered subjects ({childSubjects.length}):{' '}
                  {childSubjects.length > 0
                    ? childSubjects.map((s) => s.name).join(', ')
                    : 'Awaiting subject assignment'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Child Analytics</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#26334A] hover:border-[#2457A6] cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-[#25A89A]" />
                  <span>Child Schedule</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-semibold">No Child Linked Yet</p>
                <p className="mt-0.5">
                  Please ask the Ithuteng Administrator to link your learner&apos;s profile to your parent account in People &amp; Groups so their analytics, schedule, lessons, and quizzes appear here.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Child Metrics */}
        {activeChild && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Child Quiz Average</p>
              <p className="font-display text-2xl font-bold text-[#2457A6] mt-1 tabular-nums">
                {childAvg}%
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {childSubmissions.length} assessment{childSubmissions.length === 1 ? '' : 's'} submitted
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Lessons Completed</p>
              <p className="font-display text-2xl font-bold text-[#25A89A] mt-1 tabular-nums">
                {childCompletedLessons.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Completed by {childFirstName}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Attendance Rate</p>
              <p className="font-display text-2xl font-bold text-[#26334A] mt-1 tabular-nums">
                {childAttendance.length > 0 ? `${childAttendanceRate}%` : '—'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {childAttendance.length} session{childAttendance.length === 1 ? '' : 's'} logged
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs text-slate-500">Outstanding Fees</p>
              <p className="font-display text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                R{childFees.filter((f) => f.status !== 'paid').reduce((a, f) => a + f.amountZar, 0)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {childFees.filter((f) => f.status !== 'paid').length} pending invoice(s)
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Quizzes & Assessments Status (Parent View Only) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-5 h-5 text-[#2457A6]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Quizzes for {activeChild ? activeChild.fullName : 'Your Child'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('assessments')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Open Quizzes &amp; Marks
                </button>
              </div>
              {!activeChild || childPublishedQuizzes.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No active quizzes published for {activeChild ? `${activeChild.grade}` : 'your child'} yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {childPublishedQuizzes.slice(0, 6).map((q) => {
                    const subj = subjects.find((s) => s.id === q.subjectId);
                    const attempt = childSubmissions.find((s) => s.assessmentId === q.id);
                    return (
                      <div key={q.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-slate-500">
                            {subj?.name ?? 'Subject'} · {q.grade} · Due {q.dueDate || 'Open'}
                          </p>
                          <p className="text-sm font-semibold text-[#26334A] truncate">{q.title}</p>
                        </div>
                        {attempt ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 shrink-0 tabular-nums">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              Done: {attempt.finalScore ?? attempt.autoScore ?? 0}/{q.totalMarks} ({attempt.percentage ?? 0}%)
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 shrink-0">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Please remind {childFirstName} to do quiz</span>
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lessons Completed by Child */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-[#25A89A]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Lessons Completed by {childFirstName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('subjects')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Open Lessons &amp; Library
                </button>
              </div>
              {childCompletedLessons.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No completed lessons recorded yet for {activeChild?.fullName || 'this learner'}.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {childCompletedLessons.slice(0, 6).map(({ progress, lesson, subject }) => (
                    <div key={progress.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#26334A] truncate">
                          {lesson?.title || 'Completed Lesson'}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {subject?.name ?? 'Subject'}
                          {lesson?.topic ? ` · ${lesson.topic}` : ''}
                          {lesson?.grade ? ` · ${lesson.grade}` : ''}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Completed</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Assessment Results & Teacher Feedback */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Recent Marks &amp; Teacher Feedback
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Full Analytics
                </button>
              </div>
              {childSubmissions.length === 0 ? (
                <p className="text-sm text-slate-500">No graded assessments recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {childSubmissions.map((sub) => (
                    <div key={sub.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#26334A]">{sub.assessmentTitle}</p>
                        <span className="text-sm font-bold text-[#2457A6] tabular-nums">
                          {sub.finalScore ?? sub.autoScore ?? 0}/{sub.totalMarks} ({sub.percentage ?? 0}%)
                        </span>
                      </div>
                      {sub.teacherFeedback && (
                        <p className="text-xs text-slate-600">
                          Teacher note: “{sub.teacherFeedback}”
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            {/* Child Schedule / Timetable */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#2457A6]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    {childFirstName}&apos;s Schedule
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Calendar View
                </button>
              </div>
              {childSchedule.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No scheduled classes matched yet for {activeChild?.grade || 'this learner'}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {childSchedule.slice(0, 5).map((slot) => (
                    <div
                      key={slot.id}
                      className="rounded-xl border border-slate-200 bg-[#F6F8FC] p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#2457A6]">
                          {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {slot.roomOrLink || 'Lawley 2'}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#26334A]">
                        {slot.subjectName ||
                          subjects.find((s) => s.id === slot.subjectId)?.name ||
                          'Extra Lesson'}
                      </p>
                      {slot.teacherName && (
                        <p className="text-xs text-slate-500">Educator: {slot.teacherName}</p>
                      )}
                      {slot.instructions && (
                        <p className="text-xs text-[#26334A] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 mt-1">
                          Instructions: {slot.instructions}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fee Reminders */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-amber-600" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Fee Reminders &amp; Status
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('fees')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {childFees.length === 0 ? (
                <p className="text-sm text-slate-500">No tuition invoices recorded yet.</p>
              ) : (
                childFees.slice(0, 4).map((fee) => (
                  <div key={fee.id} className="border-t border-slate-100 pt-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-[#26334A]">{fee.description}</p>
                      <span className="text-sm font-bold tabular-nums text-[#26334A]">
                        R{fee.amountZar}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Due {fee.dueDate} · Status: {fee.status.toUpperCase()}
                    </p>
                    {fee.status !== 'paid' && fee.message && (
                      <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mt-1">
                        {fee.message}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Announcements */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-[#25A89A]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    School Announcements
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('announcements')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  All notices
                </button>
              </div>
              {parentAnnouncements.length === 0 ? (
                <p className="text-sm text-slate-500">No recent parent announcements.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {parentAnnouncements.map((ann) => (
                    <div key={ann.id} className="py-2.5 space-y-1">
                      <p className="text-sm font-semibold text-[#26334A]">{ann.title}</p>
                      <p className="text-xs text-slate-600 line-clamp-2">{ann.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Lawley 2 Campus Gallery */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Camera className="w-5 h-5 text-[#2457A6]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Lawley 2 Gallery
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('community')}
                  className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                >
                  Open full gallery
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {CAMPUS_GALLERY_PHOTOS.slice(0, 4).map((photo, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onNavigate('community')}
                    className="group relative rounded-xl overflow-hidden border border-slate-200 aspect-[4/3] bg-slate-100 text-left cursor-pointer"
                  >
                    <img
                      src={photo.src}
                      alt={photo.caption}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/80 to-transparent p-2">
                      <p className="text-[10px] font-medium text-white line-clamp-1">
                        {photo.caption}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Parent Satisfaction Survey */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquareHeart className="w-5 h-5 text-[#25A89A]" />
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Are you happy with your child&apos;s progress?
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                Submitting feedback sends an instant notification to the School Administrators and {childFirstName}&apos;s teachers.
              </p>
              {feedbackSent && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3.5 py-2.5 text-xs">
                  Thank you! Your feedback has been sent and notified both the Administrators and {childFirstName}&apos;s teachers.
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'very_happy', label: 'Very happy' },
                    { id: 'satisfied', label: 'Satisfied' },
                    { id: 'needs_improvement', label: 'Needs improvement' },
                    { id: 'speak_to_teacher', label: 'Speak to teacher' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSatisfaction(opt.id)}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border text-left transition-colors cursor-pointer ${
                      satisfaction === opt.id
                        ? 'border-[#2457A6] bg-[#EBF2FC] text-[#2457A6]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <textarea
                value={parentComment}
                onChange={(e) => setParentComment(e.target.value)}
                rows={3}
                placeholder="Add any comments or questions for the admin & teacher..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#2457A6]"
              />
              <button
                type="button"
                disabled={!activeChild || sendingFeedback}
                onClick={async () => {
                  if (!activeChild) return;
                  setSendingFeedback(true);
                  setFeedbackSent(false);
                  try {
                    await onSubmitParentFeedback(
                      activeChild.authUid || activeChild.id,
                      activeChild.fullName,
                      satisfaction,
                      parentComment
                    );
                    setParentComment('');
                    setFeedbackSent(true);
                  } finally {
                    setSendingFeedback(false);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] transition-colors cursor-pointer disabled:opacity-50"
              >
                {sendingFeedback ? 'Sending & Notifying Staff...' : 'Send Feedback to Admin & Teachers'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // LEARNER DASHBOARD
  const learnerSubjectIds = new Set(learnerSubjects.map((s) => s.id));
  const learnerGrade = profile.grade || myDir?.grade || '';
  const learnerPhase = learnerGrade ? getPhaseForGrade(learnerGrade) : undefined;
  const hasExplicitSubjects = Boolean(
    (profile.subjectIds && profile.subjectIds.length > 0) ||
      profile.homeLanguageId ||
      (myDir?.subjectIds && myDir.subjectIds.length > 0) ||
      myDir?.homeLanguageId
  );

  const learnerScopedLessons = lessons.filter((l) => {
    const matchSubj = hasExplicitSubjects
      ? learnerSubjectIds.has(l.subjectId)
      : learnerSubjectIds.size === 0 || learnerSubjectIds.has(l.subjectId);
    const matchGrade = !learnerGrade || !l.grade || l.grade === learnerGrade;
    return matchSubj && matchGrade;
  });
  const learnerScopedLessonIds = new Set(learnerScopedLessons.map((l) => l.id));
  const myCompletedCount = lessonProgress.filter(
    (p) => p.completed && learnerScopedLessonIds.has(p.lessonId)
  ).length;

  const publishedAssessments = assessments.filter((a) => {
    if (a.status !== 'published') return false;
    const matchSubj = hasExplicitSubjects
      ? learnerSubjectIds.has(a.subjectId)
      : learnerSubjectIds.size === 0 || learnerSubjectIds.has(a.subjectId);
    const matchGrade = !learnerGrade || !a.grade || a.grade === learnerGrade;
    return matchSubj && matchGrade;
  });

  const myLearnerIds = new Set<string>([profile.uid]);
  if (myDir?.id) myLearnerIds.add(myDir.id);
  if (myDir?.authUid) myLearnerIds.add(myDir.authUid);

  const assessmentById = new Map(assessments.map((a) => [a.id, a]));
  const mySubmissions = submissions.filter((s) => {
    if (!myLearnerIds.has(s.learnerUid) || s.status === 'in_progress') return false;
    if (learnerSubjectIds.size > 0 && !learnerSubjectIds.has(s.subjectId)) return false;
    const asmtGrade = assessmentById.get(s.assessmentId)?.grade;
    if (learnerGrade && asmtGrade && asmtGrade !== learnerGrade) return false;
    return true;
  });
  const myLearnerFees = fees.filter((f) => myLearnerIds.has(f.learnerUid));
  const myOutstandingFees = myLearnerFees.filter((f) => f.status !== 'paid');
  const myOutstandingTotal = myOutstandingFees.reduce((sum, f) => sum + f.amountZar, 0);

  const myUpcomingSlots = sortedTimetable
    .filter(
      (slot) =>
        (!learnerGrade || slot.grade === learnerGrade) &&
        (!hasExplicitSubjects || learnerSubjectIds.has(slot.subjectId))
    )
    .slice(0, 4);

  const rankSnapshot = (() => {
    const bySubjAndUid = new Map<
      string,
      { subjectId: string; learnerUid: string; maskedName: string; averageScore: number }
    >();

    for (const entry of leaderboard) {
      if (learnerSubjectIds.size > 0 && !learnerSubjectIds.has(entry.subjectId)) continue;
      if (learnerGrade && entry.grade && entry.grade !== 'All' && entry.grade !== learnerGrade) {
        continue;
      }
      const canonUid = entry.learnerUid;
      bySubjAndUid.set(`${entry.subjectId}::${canonUid}`, {
        subjectId: entry.subjectId,
        learnerUid: canonUid,
        maskedName: entry.maskedName,
        averageScore: entry.averageScore,
      });
    }

    const myGrouped = new Map<string, number[]>();
    for (const sub of mySubmissions) {
      const pct =
        typeof sub.percentage === 'number'
          ? sub.percentage
          : sub.totalMarks > 0
          ? Math.round(((sub.finalScore ?? sub.autoScore ?? 0) / sub.totalMarks) * 100)
          : 0;
      const arr = myGrouped.get(sub.subjectId) || [];
      arr.push(pct);
      myGrouped.set(sub.subjectId, arr);
    }

    const canonicalMe = myDir?.authUid || profile.uid;
    myGrouped.forEach((scores, subjectId) => {
      const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
      bySubjAndUid.set(`${subjectId}::${canonicalMe}`, {
        subjectId,
        learnerUid: canonicalMe,
        maskedName: profile.fullName,
        averageScore: avg,
      });
    });

    const subjectRanks: Array<{
      subjectName: string;
      myRank: number | null;
      total: number;
      myScore: number | null;
      topMaskedName: string;
      topScore: number;
    }> = [];

    for (const subj of learnerSubjects) {
      const entries = Array.from(bySubjAndUid.values())
        .filter((e) => e.subjectId === subj.id)
        .sort((a, b) => b.averageScore - a.averageScore);
      if (entries.length === 0) continue;
      const myIdx = entries.findIndex(
        (e) => myLearnerIds.has(e.learnerUid) || e.learnerUid === canonicalMe
      );
      subjectRanks.push({
        subjectName: subj.name,
        myRank: myIdx >= 0 ? myIdx + 1 : null,
        total: entries.length,
        myScore: myIdx >= 0 ? entries[myIdx].averageScore : null,
        topMaskedName: entries[0].maskedName,
        topScore: entries[0].averageScore,
      });
    }

    const withMine = subjectRanks.filter((r) => r.myRank !== null);
    if (withMine.length > 0) {
      return withMine.sort((a, b) => (a.myRank ?? 999) - (b.myRank ?? 999))[0];
    }
    return subjectRanks[0] ?? null;
  })();

  const learnerStreamName =
    profile.streamName ||
    subjectStreams.find((st) => st.id === profile.streamId)?.name ||
    myDir?.streamName ||
    '';

  return (
    <div className="space-y-6">
      {/* Welcoming Learner Hero */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-[#25A89A]">
            Ithuteng Extra Lessons · {profile.grade || 'CAPS Learner'}
            {learnerStreamName ? ` · ${learnerStreamName}` : ''}
            {learnerPhase ? ` · ${learnerPhase} Phase` : ''}
            {homeLanguageSubject ? ` · ${homeLanguageSubject.name}` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#26334A]">
            Hi {profile.fullName.split(' ')[0]}, ready to learn today?
          </h1>
          <p className="text-sm italic text-slate-600">“{quote}”</p>
        </div>
        <div className="flex items-center gap-5 shrink-0">
          <div className="flex items-center gap-2.5 bg-[#FFF7E2] border border-[#FFC857]/40 rounded-2xl px-4 py-3">
            <Flame className="w-5 h-5 text-amber-600" />
            <div>
              <p className="font-display font-bold text-lg text-[#26334A] tabular-nums leading-none">
                {profile.streakDays ?? 7} days
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">Learning streak</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 bg-[#EBF2FC] border border-[#2457A6]/20 rounded-2xl px-4 py-3">
            <Award className="w-5 h-5 text-[#2457A6]" />
            <div>
              <p className="font-display font-bold text-lg text-[#26334A] tabular-nums leading-none">
                {myCompletedCount}/{learnerScopedLessons.length}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">Lessons done</p>
            </div>
          </div>
        </div>
      </div>

      {/* Outstanding Tuition Fees Alert for Learner */}
      {myOutstandingFees.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Wallet className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Outstanding Tuition Fee: R{myOutstandingTotal} ({myOutstandingFees.length}{' '}
                {myOutstandingFees.length === 1 ? 'balance' : 'balances'} due)
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                {myOutstandingFees[0].description} · Due {myOutstandingFees[0].dueDate}
                {myOutstandingFees[0].message ? ` — ${myOutstandingFees[0].message}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('fees')}
            className="px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 transition-colors cursor-pointer shrink-0"
          >
            View Tuition & Proof
          </button>
        </div>
      )}

      {/* My Subjects */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-semibold text-lg text-[#26334A]">
            My Registered Subjects ({learnerSubjects.length})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('subjects')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
          >
            <span>Explore all lessons</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {learnerSubjects.map((subj) => {
            const subjLessons = learnerScopedLessons.filter((l) => l.subjectId === subj.id);
            const highPriorityCount = subjLessons.filter((l) => l.priority === 'high').length;
            const teacherName = findSubjectTeacher(profile.grade, subj.id, subj);
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => onNavigate('subjects', subj.id)}
                className="bg-white border border-slate-200 rounded-2xl p-5 text-left hover:border-[#2457A6] transition-colors flex items-start gap-4 cursor-pointer"
              >
                <SubjectIllustration code={subj.code} className="w-12 h-12 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-mono font-semibold text-[#25A89A]">
                    {subj.code} · {subj.category}
                  </p>
                  <h3 className="font-display font-semibold text-base text-[#26334A] truncate">
                    {subj.name}
                  </h3>
                  <p className="text-xs font-medium text-[#2457A6] mt-0.5 truncate">
                    Teacher: {teacherName}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {subjLessons.length} materials
                    {highPriorityCount > 0 ? ` · ${highPriorityCount} high priority` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          {/* Pending Assessments & Upcoming Tests */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Quizzes & Upcoming Tests
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('assessments')}
                className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
              >
                Go to Assessments
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {publishedAssessments.slice(0, 4).map((a) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#26334A]">{a.title}</p>
                    <p className="text-xs text-slate-500">
                      {a.type.toUpperCase()} · {a.totalMarks} marks · Due {a.dueDate || 'Soon'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('assessments')}
                    className="px-3.5 py-1.5 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] cursor-pointer shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Personal Study Planner */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              My Personal Study Planner
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                await onAddStudyTask(taskTitle.trim(), taskSubject, taskDate);
                setTaskTitle('');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Add a revision goal (e.g. Practice trigonometry)"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#2457A6]"
              />
              <select
                value={taskSubject}
                onChange={(e) => setTaskSubject(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {learnerSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={taskDate}
                onChange={(e) => setTaskDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer shrink-0"
              >
                Add Goal
              </button>
            </form>

            <div className="divide-y divide-slate-100">
              {studyPlan.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  Plan your weekly study tasks here to stay ahead.
                </p>
              ) : (
                studyPlan.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => void onToggleStudyTask(item)}
                      className="flex items-center gap-3 text-left cursor-pointer"
                    >
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          item.completed ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                      <div>
                        <p
                          className={`text-sm ${
                            item.completed ? 'line-through text-slate-400' : 'text-[#26334A] font-medium'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">Target: {item.dueDate}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteStudyTask(item.id)}
                      aria-label="Delete study task"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* Recent Marks & Badges */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Recent Marks & Achievements
            </h2>
            <div className="divide-y divide-slate-100">
              {mySubmissions.slice(0, 3).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#26334A]">{s.assessmentTitle}</p>
                    {s.teacherFeedback && (
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{s.teacherFeedback}</p>
                    )}
                  </div>
                  <span className="text-sm font-bold text-[#2457A6] tabular-nums">
                    {s.percentage ?? 0}%
                  </span>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs font-medium text-slate-500 mb-2">Digital Badges Earned</p>
              <div className="flex flex-wrap gap-2 text-xs text-[#2457A6] font-medium">
                {(profile.badges && profile.badges.length > 0
                  ? profile.badges
                  : ['Algebra Starter', '7-Day Streak']
                ).map((b) => (
                  <span key={b} className="inline-flex items-center gap-1 bg-[#EBF2FC] px-2.5 py-1 rounded-lg">
                    <Award className="w-3.5 h-3.5 text-[#FFC857]" />
                    {b}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Tuition Fees Card (Learner Portal) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#2457A6]" />
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  My Tuition Fees
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('fees')}
                className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
              >
                Open Fees
              </button>
            </div>
            {myLearnerFees.length === 0 ? (
              <p className="text-xs text-slate-500">No tuition fee notices assigned to your account.</p>
            ) : (
              <div className="space-y-2.5">
                {myLearnerFees.slice(0, 3).map((fee) => (
                  <div key={fee.id} className="border-t border-slate-100 pt-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#26334A] truncate">{fee.description}</p>
                      <p className="text-xs text-slate-500">
                        Due {fee.dueDate} ·{' '}
                        <span
                          className={
                            fee.status === 'paid'
                              ? 'text-emerald-700 font-semibold'
                              : 'text-amber-700 font-semibold'
                          }
                        >
                          {fee.status.toUpperCase()}
                        </span>
                      </p>
                    </div>
                    <span className="text-sm font-bold text-[#26334A] tabular-nums shrink-0">
                      R{fee.amountZar}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Anonymous Subject Leaderboard Snapshot */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Subject Leaderboard Snapshot
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
              >
                Full ranks
              </button>
            </div>
            {rankSnapshot ? (
              <div className="text-sm text-slate-600 space-y-2">
                {rankSnapshot.myRank !== null ? (
                  <p>
                    Your rank in <span className="font-semibold text-[#26334A]">{rankSnapshot.subjectName}</span>
                    {learnerGrade ? ` (${learnerGrade})` : ''}:{' '}
                    <span className="font-bold text-[#2457A6] tabular-nums">
                      #{rankSnapshot.myRank} of {rankSnapshot.total}
                    </span>{' '}
                    · <span className="font-bold text-[#25A89A] tabular-nums">{rankSnapshot.myScore}%</span>
                  </p>
                ) : (
                  <p>
                    Top {rankSnapshot.subjectName}{learnerGrade ? ` (${learnerGrade})` : ''} score:{' '}
                    <span className="font-semibold text-[#26334A]">{rankSnapshot.topMaskedName}</span> ·{' '}
                    <span className="font-bold text-[#25A89A] tabular-nums">{rankSnapshot.topScore}%</span>
                  </p>
                )}
                <p className="text-xs text-slate-500">
                  Scoped to {learnerGrade || 'your grade'} and your registered subjects · Classmates appear anonymously.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Leaderboard data for {learnerGrade || 'your subjects'} will appear after quizzes are submitted.
              </p>
            )}
          </div>

          {/* Weekly Class Schedule Preview */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Weekly Class Timetable
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('timetable')}
                className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
              >
                Full schedule
              </button>
            </div>
            {myUpcomingSlots.length === 0 ? (
              <p className="text-xs text-slate-500">No weekly timetable slots scheduled for {profile.grade || 'your grade'} yet.</p>
            ) : (
              myUpcomingSlots.map((slot) => (
                <div key={slot.id} className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-[#26334A]">{slot.subjectName || slot.subjectId}</p>
                    <p className="text-xs text-slate-500">{slot.dayOfWeek} · {slot.roomOrLink || 'Lawley 2'}</p>
                  </div>
                  <span className="text-xs font-mono text-[#25A89A] tabular-nums shrink-0">
                    {slot.startTime}–{slot.endTime}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Upcoming Events */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#2457A6]" />
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Upcoming School Dates
              </h2>
            </div>
            {sortedEvents.slice(0, 4).map((ev) => (
              <div key={ev.id} className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2">
                <span className="text-sm text-[#26334A] truncate">{ev.title}</span>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">{ev.startDate}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Prominent Holiday / Important Notice */}
      {pinnedAnnouncements.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start gap-4">
          <AlertCircle className="w-5 h-5 text-[#2457A6] shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-[#26334A]">{pinnedAnnouncements[0].title}</p>
            <p className="text-xs text-slate-600 mt-1">{pinnedAnnouncements[0].body}</p>
          </div>
        </div>
      )}
    </div>
  );
}
