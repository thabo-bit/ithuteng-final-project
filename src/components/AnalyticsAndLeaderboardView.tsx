import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  RefreshCw,
  Shield,
  Trophy,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { computeBackendAnalytics, type ComputedAnalyticsReport } from '../server/analyticsEngine';
import { getPhaseForGrade } from '../data/capsCurriculum';
import type {
  Assessment,
  AttendanceRecord,
  DirectoryMember,
  LeaderboardEntry,
  Lesson,
  LessonProgress,
  ModerationConfig,
  Subject,
  Submission,
  UserProfile,
  UserRole,
} from '../types/lms';

interface AnalyticsProps {
  profile: UserProfile;
  activeRole: UserRole;
  subjects: Subject[];
  lessons?: Lesson[];
  lessonProgress?: LessonProgress[];
  assessments?: Assessment[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  directory?: DirectoryMember[];
  leaderboard: LeaderboardEntry[];
  moderationConfig: ModerationConfig | null;
}

interface RankedLeaderboardEntry extends LeaderboardEntry {
  fullName?: string;
  hasAttempts: boolean;
  subjectRank: number;
  subjectTotal: number;
}

function resolveSubmissionPercent(sub: Submission): number {
  if (typeof sub.percentage === 'number' && Number.isFinite(sub.percentage)) {
    return Math.min(100, Math.max(0, Math.round(sub.percentage)));
  }
  const raw =
    typeof sub.finalScore === 'number'
      ? sub.finalScore
      : typeof sub.autoScore === 'number'
      ? sub.autoScore
      : 0;
  const total = typeof sub.totalMarks === 'number' && sub.totalMarks > 0 ? sub.totalMarks : 100;
  return Math.min(100, Math.max(0, Math.round((raw / total) * 100)));
}

function makeMaskedName(name: string): string {
  const parts = (name || 'Learner').trim().split(/\s+/);
  return parts.length >= 2
    ? `${parts[0][0]}. ${parts[parts.length - 1]}`
    : `${(name || 'L').slice(0, 3)}***`;
}

export function AnalyticsAndLeaderboardView(props: AnalyticsProps) {
  const {
    profile,
    activeRole,
    subjects,
    lessons = [],
    lessonProgress = [],
    assessments = [],
    submissions,
    attendance,
    directory = [],
    leaderboard,
    moderationConfig,
  } = props;

  const [subjectFilter, setSubjectFilter] = useState('all');
  const [selectedChildId, setSelectedChildId] = useState('');
  const [backendReport, setBackendReport] = useState<
    (ComputedAnalyticsReport & { computedBy?: { role?: string; authSource?: string } }) | null
  >(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  const isStaff = activeRole === 'admin' || activeRole === 'teacher';
  const isPersonalView = activeRole === 'learner' || activeRole === 'parent';
  const leaderboardsEnabled = moderationConfig?.enableLeaderboards ?? true;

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
    if (activeRole !== 'parent') return [] as DirectoryMember[];
    const myIds = new Set<string>([profile.uid]);
    if (myDir?.id) myIds.add(myDir.id);
    if (myDir?.authUid) myIds.add(myDir.authUid);
    const linked = new Set<string>([
      ...(profile.linkedChildUids ?? []),
      ...(myDir?.childIds ?? []),
    ]);
    return directory.filter(
      (d) =>
        d.role === 'learner' &&
        (linked.has(d.id) ||
          (d.authUid ? linked.has(d.authUid) : false) ||
          Boolean(d.parentIds && d.parentIds.some((pid) => myIds.has(pid))))
    );
  }, [activeRole, directory, profile.uid, profile.linkedChildUids, myDir]);

  const activeChild = useMemo(() => {
    if (activeRole !== 'parent') return null;
    return parentChildren.find((c) => c.id === selectedChildId) ?? parentChildren[0] ?? null;
  }, [activeRole, parentChildren, selectedChildId]);

  const personalScope = useMemo(() => {
    if (!isPersonalView) {
      return {
        learnerIds: new Set<string>(),
        canonicalUid: profile.uid,
        grade: '',
        subjectIds: new Set<string>(),
        hasExplicitSubjects: false,
      };
    }

    if (activeRole === 'parent' && activeChild) {
      const ids = new Set<string>(
        [activeChild.id, activeChild.authUid].filter((v): v is string => Boolean(v))
      );
      const subjIds = new Set<string>(activeChild.subjectIds ?? []);
      if (activeChild.homeLanguageId) subjIds.add(activeChild.homeLanguageId);
      return {
        learnerIds: ids,
        canonicalUid: activeChild.authUid || activeChild.id,
        grade: activeChild.grade || '',
        subjectIds: subjIds,
        hasExplicitSubjects: subjIds.size > 0,
      };
    }

    const ids = new Set<string>(
      [profile.uid, myDir?.id, myDir?.authUid].filter((v): v is string => Boolean(v))
    );
    const subjIds = new Set<string>([
      ...(profile.subjectIds ?? []),
      ...(myDir?.subjectIds ?? []),
    ]);
    if (profile.homeLanguageId) subjIds.add(profile.homeLanguageId);
    if (myDir?.homeLanguageId) subjIds.add(myDir.homeLanguageId);

    return {
      learnerIds: ids,
      canonicalUid: myDir?.authUid || profile.uid,
      grade: profile.grade || myDir?.grade || '',
      subjectIds: subjIds,
      hasExplicitSubjects: subjIds.size > 0,
    };
  }, [isPersonalView, activeRole, activeChild, profile, myDir]);

  const teacherScope = useMemo(() => {
    if (activeRole !== 'teacher') {
      return {
        scoped: false,
        assignments: [] as Array<{ grade?: string; subjectId: string; subjectName?: string }>,
        subjectIds: new Set<string>(),
      };
    }
    const explicit =
      profile.teachingAssignments && profile.teachingAssignments.length > 0
        ? profile.teachingAssignments
        : myDir?.teachingAssignments ?? [];
    const assignments: Array<{ grade?: string; subjectId: string; subjectName?: string }> =
      explicit.length > 0
        ? explicit
        : (profile.subjectIds && profile.subjectIds.length > 0
            ? profile.subjectIds
            : subjects
                .filter(
                  (s) =>
                    s.teacherUids?.includes(profile.uid) ||
                    (myDir?.id && s.teacherUids?.includes(myDir.id))
                )
                .map((s) => s.id)
          ).map((subjectId) => ({
            subjectId,
            subjectName: subjects.find((s) => s.id === subjectId)?.name,
          }));

    return {
      scoped: true,
      assignments,
      subjectIds: new Set(assignments.map((a) => a.subjectId)),
    };
  }, [
    activeRole,
    myDir,
    profile.uid,
    profile.teachingAssignments,
    profile.subjectIds,
    subjects,
  ]);

  const learnerMap = useMemo(() => {
    const map = new Map<string, DirectoryMember>();
    for (const d of directory) {
      if (d.role === 'learner') {
        map.set(d.id, d);
        if (d.authUid) map.set(d.authUid, d);
      }
    }
    return map;
  }, [directory]);

  const assessmentMap = useMemo(
    () => new Map(assessments.map((a) => [a.id, a])),
    [assessments]
  );

  const canonicalLearnerUid = useCallback(
    (uid: string): string => learnerMap.get(uid)?.authUid || uid,
    [learnerMap]
  );

  const matchesTeacherAssignment = useCallback(
    (subjectId: string, learnerUid?: string, explicitGrade?: string): boolean => {
      if (!teacherScope.scoped) return true;
      if (!teacherScope.subjectIds.has(subjectId)) return false;
      const learner = learnerUid ? learnerMap.get(learnerUid) : undefined;
      const resolvedGrade = explicitGrade && explicitGrade !== 'All' ? explicitGrade : learner?.grade;
      return teacherScope.assignments.some((a) => {
        if (a.subjectId !== subjectId) return false;
        if (!a.grade) return true;
        if (!resolvedGrade) return false;
        if (resolvedGrade !== a.grade) return false;
        if (learner?.subjectIds && learner.subjectIds.length > 0) {
          return learner.subjectIds.includes(subjectId);
        }
        return true;
      });
    },
    [teacherScope, learnerMap]
  );

  const scopedSubjects = useMemo(() => {
    const active = subjects.filter((s) => s.status !== 'inactive');
    if (teacherScope.scoped) {
      return active.filter((s) => teacherScope.subjectIds.has(s.id));
    }
    if (isPersonalView) {
      if (personalScope.hasExplicitSubjects) {
        return active.filter((s) => personalScope.subjectIds.has(s.id));
      }
      if (personalScope.grade) {
        return active.filter((s) => (s.grades ?? []).includes(personalScope.grade));
      }
      return active;
    }
    return subjects;
  }, [subjects, teacherScope, isPersonalView, personalScope]);

  const scopedSubjectIds = useMemo(
    () => new Set(scopedSubjects.map((s) => s.id)),
    [scopedSubjects]
  );

  // Reset subjectFilter if current filter is no longer in scopedSubjects
  useEffect(() => {
    if (subjectFilter !== 'all' && !scopedSubjectIds.has(subjectFilter)) {
      setSubjectFilter('all');
    }
  }, [subjectFilter, scopedSubjectIds]);

  const resolveSubmissionGrade = useCallback(
    (sub: Submission): string =>
      assessmentMap.get(sub.assessmentId)?.grade || learnerMap.get(sub.learnerUid)?.grade || '',
    [assessmentMap, learnerMap]
  );

  const scopedSubmissions = useMemo(() => {
    const completed = submissions.filter((sub) => sub.status !== 'in_progress');
    if (teacherScope.scoped) {
      return completed.filter((sub) =>
        matchesTeacherAssignment(sub.subjectId, sub.learnerUid, resolveSubmissionGrade(sub))
      );
    }
    if (isPersonalView) {
      return completed.filter((sub) => {
        if (!personalScope.learnerIds.has(sub.learnerUid)) return false;
        if (scopedSubjectIds.size > 0 && !scopedSubjectIds.has(sub.subjectId)) return false;
        const subGrade = resolveSubmissionGrade(sub);
        if (personalScope.grade && subGrade && subGrade !== personalScope.grade) return false;
        return true;
      });
    }
    return completed;
  }, [
    submissions,
    teacherScope,
    isPersonalView,
    personalScope,
    scopedSubjectIds,
    matchesTeacherAssignment,
    resolveSubmissionGrade,
  ]);

  const scopedAttendance = useMemo(() => {
    if (teacherScope.scoped) {
      return attendance.filter(
        (a) => a.subjectId === 'general' || matchesTeacherAssignment(a.subjectId, a.learnerUid)
      );
    }
    if (isPersonalView) {
      return attendance.filter((a) => personalScope.learnerIds.has(a.learnerUid));
    }
    return attendance;
  }, [attendance, teacherScope, isPersonalView, personalScope.learnerIds, matchesTeacherAssignment]);

  const scopedDirectory = useMemo(() => {
    if (!teacherScope.scoped) return directory;
    return directory.filter((member) => {
      if (member.role !== 'learner') return false;
      return teacherScope.assignments.some((a) => {
        if (a.grade && member.grade !== a.grade) return false;
        if (member.subjectIds && member.subjectIds.length > 0) {
          return member.subjectIds.includes(a.subjectId);
        }
        return true;
      });
    });
  }, [directory, teacherScope]);

  const scopedLessons = useMemo(() => {
    if (!isPersonalView) return lessons;
    return lessons.filter((l) => {
      if (!l.isPublished) return false;
      if (scopedSubjectIds.size > 0 && !scopedSubjectIds.has(l.subjectId)) return false;
      if (personalScope.grade && l.grade && l.grade !== personalScope.grade) return false;
      return true;
    });
  }, [lessons, isPersonalView, scopedSubjectIds, personalScope.grade]);

  const completedLessonIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const p of lessonProgress) {
      if (!p.completed) continue;
      if (isPersonalView && !personalScope.learnerIds.has(p.learnerUid)) continue;
      ids.add(p.lessonId);
    }
    return ids;
  }, [lessonProgress, isPersonalView, personalScope.learnerIds]);

  // Synchronous instant analytics report so every submission/lesson/attendance change renders immediately
  const localReport = useMemo<ComputedAnalyticsReport>(
    () =>
      computeBackendAnalytics({
        isStaff,
        scope:
          activeRole === 'admin'
            ? 'institution'
            : activeRole === 'teacher'
            ? 'teacher_subject'
            : 'personal',
        subjects: scopedSubjects.map((s) => ({
          id: s.id,
          name: s.name,
          code: s.code,
          phase: s.phase,
        })),
        submissions: scopedSubmissions.map((sub) => ({
          id: sub.id,
          subjectId: sub.subjectId,
          learnerUid: sub.learnerUid,
          learnerName: sub.learnerName,
          percentage: sub.percentage,
          finalScore: sub.finalScore,
          autoScore: sub.autoScore,
          totalMarks: sub.totalMarks,
          status: sub.status,
        })),
        attendance: scopedAttendance.map((a) => ({
          learnerUid: a.learnerUid,
          learnerName: a.learnerName,
          subjectId: a.subjectId,
          status: a.status,
        })),
        directory: isStaff
          ? scopedDirectory.map((d) => ({
              id: d.id,
              authUid: d.authUid,
              fullName: d.fullName,
              role: d.role,
              grade: d.grade,
              schoolPhase: d.schoolPhase,
              subjectIds: d.subjectIds,
            }))
          : [],
      }),
    [isStaff, activeRole, scopedSubjects, scopedSubmissions, scopedAttendance, scopedDirectory]
  );

  const runBackendAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    try {
      const res = await authFetch('/api/analytics/compute', {
        method: 'POST',
        body: JSON.stringify({
          subjects: scopedSubjects.map((s) => ({
            id: s.id,
            name: s.name,
            code: s.code,
            phase: s.phase,
          })),
          submissions: scopedSubmissions.map((sub) => ({
            id: sub.id,
            subjectId: sub.subjectId,
            learnerUid: sub.learnerUid,
            learnerName: sub.learnerName,
            percentage: sub.percentage,
            finalScore: sub.finalScore,
            autoScore: sub.autoScore,
            totalMarks: sub.totalMarks,
            status: sub.status,
          })),
          attendance: scopedAttendance.map((a) => ({
            learnerUid: a.learnerUid,
            learnerName: a.learnerName,
            subjectId: a.subjectId,
            status: a.status,
          })),
          directory: isStaff
            ? scopedDirectory.map((d) => ({
                id: d.id,
                authUid: d.authUid,
                fullName: d.fullName,
                role: d.role,
                grade: d.grade,
                schoolPhase: d.schoolPhase,
                subjectIds: d.subjectIds,
              }))
            : [],
          ...(teacherScope.scoped
            ? {
                teacherScope: {
                  assignments: teacherScope.assignments.map((a) => ({
                    grade: a.grade,
                    subjectId: a.subjectId,
                  })),
                  subjectIds: Array.from(teacherScope.subjectIds),
                },
              }
            : {}),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Unable to sync analytics report.');
      }
      const data = (await res.json()) as ComputedAnalyticsReport & {
        computedBy?: { role?: string; authSource?: string };
      };
      setBackendReport(data);
    } catch (err) {
      if (isStaff) {
        setAnalyticsError(
          err instanceof Error ? err.message : 'Unable to sync analytics report.'
        );
      }
    } finally {
      setAnalyticsLoading(false);
    }
  }, [scopedSubjects, scopedSubmissions, scopedAttendance, scopedDirectory, isStaff, teacherScope]);

  useEffect(() => {
    void runBackendAnalytics();
  }, [runBackendAnalytics]);

  // Always show fresh numbers instantaneously; adopt server report once it matches live state
  const activeReport = useMemo(() => {
    if (
      backendReport &&
      backendReport.overview.totalSubmissions === localReport.overview.totalSubmissions &&
      backendReport.overview.meanPercentage === localReport.overview.meanPercentage &&
      backendReport.overview.attendanceRate === localReport.overview.attendanceRate
    ) {
      return backendReport;
    }
    return localReport;
  }, [backendReport, localReport]);

  // Build ranked leaderboard entries across all scoped subjects (merging live submissions for ALL roles)
  const rankedLeaderboardEntries = useMemo<RankedLeaderboardEntry[]>(() => {
    const combined = new Map<
      string,
      LeaderboardEntry & { fullName?: string; hasAttempts: boolean }
    >();

    // 1. Seed existing Firestore leaderboard entries allowed by the active role's scope
    for (const entry of leaderboard) {
      const member = learnerMap.get(entry.learnerUid);
      const canonUid = canonicalLearnerUid(entry.learnerUid);
      const entryGrade =
        entry.grade && entry.grade !== 'All' ? entry.grade : member?.grade || 'All';

      if (teacherScope.scoped) {
        if (!matchesTeacherAssignment(entry.subjectId, canonUid, entryGrade)) {
          continue;
        }
      } else if (isPersonalView) {
        if (scopedSubjectIds.size > 0 && !scopedSubjectIds.has(entry.subjectId)) {
          continue;
        }
        if (personalScope.grade && entryGrade !== 'All' && entryGrade !== personalScope.grade) {
          continue;
        }
      }

      const key = `${entry.subjectId}::${canonUid}`;
      combined.set(key, {
        ...entry,
        learnerUid: canonUid,
        grade: entryGrade,
        fullName: member?.fullName || entry.maskedName,
        hasAttempts: (entry.assessmentsCount ?? 0) > 0 || entry.averageScore > 0,
      });
    }

    // 2. Merge live submissions for ALL roles so newly submitted/auto-graded/marked quizzes update ranks instantly
    const grouped = new Map<
      string,
      {
        subjectId: string;
        learnerUid: string;
        learnerName: string;
        grade: string;
        scores: number[];
      }
    >();
    for (const sub of scopedSubmissions) {
      const pct = resolveSubmissionPercent(sub);
      const canonUid = canonicalLearnerUid(sub.learnerUid);
      const member = learnerMap.get(sub.learnerUid);
      const subGrade = resolveSubmissionGrade(sub) || member?.grade || personalScope.grade || 'All';
      const key = `${sub.subjectId}::${canonUid}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.scores.push(pct);
      } else {
        grouped.set(key, {
          subjectId: sub.subjectId,
          learnerUid: canonUid,
          learnerName: sub.learnerName || member?.fullName || 'Learner',
          grade: subGrade,
          scores: [pct],
        });
      }
    }

    grouped.forEach((item, key) => {
      const avg = Math.round(
        item.scores.reduce((sum, s) => sum + s, 0) / Math.max(1, item.scores.length)
      );
      const member = learnerMap.get(item.learnerUid);
      const prev = combined.get(key);
      combined.set(key, {
        id: prev?.id || `live-${key}`,
        subjectId: item.subjectId,
        grade:
          item.grade !== 'All'
            ? item.grade
            : prev?.grade && prev.grade !== 'All'
            ? prev.grade
            : member?.grade || 'All',
        learnerUid: item.learnerUid,
        maskedName: prev?.maskedName || makeMaskedName(item.learnerName),
        fullName: member?.fullName || item.learnerName,
        averageScore: avg,
        assessmentsCount: item.scores.length,
        hasAttempts: true,
      });
    });

    // 3. Ensure all learners enrolled in a teacher's assigned (Grade, Subject) appear
    if (teacherScope.scoped) {
      for (const assign of teacherScope.assignments) {
        for (const learner of scopedDirectory) {
          if (learner.role !== 'learner') continue;
          if (assign.grade && learner.grade !== assign.grade) continue;
          if (
            learner.subjectIds &&
            learner.subjectIds.length > 0 &&
            !learner.subjectIds.includes(assign.subjectId)
          ) {
            continue;
          }
          const uid = learner.authUid || learner.id;
          const key = `${assign.subjectId}::${uid}`;
          if (!combined.has(key)) {
            combined.set(key, {
              id: `enrolled-${key}`,
              subjectId: assign.subjectId,
              grade: learner.grade || assign.grade || 'All',
              learnerUid: uid,
              maskedName: makeMaskedName(learner.fullName),
              fullName: learner.fullName,
              averageScore: 0,
              assessmentsCount: 0,
              hasAttempts: false,
            });
          }
        }
      }
    }

    // Group by subjectId to compute exact subject-level rank (#1 of N)
    const bySubject = new Map<string, Array<LeaderboardEntry & { fullName?: string; hasAttempts: boolean }>>();
    for (const item of combined.values()) {
      const list = bySubject.get(item.subjectId) || [];
      list.push(item);
      bySubject.set(item.subjectId, list);
    }

    const ranked: RankedLeaderboardEntry[] = [];
    bySubject.forEach((list) => {
      list.sort((a, b) => {
        if (a.hasAttempts !== b.hasAttempts) return a.hasAttempts ? -1 : 1;
        if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
        const countDiff = (b.assessmentsCount ?? 0) - (a.assessmentsCount ?? 0);
        if (countDiff !== 0) return countDiff;
        return (a.fullName || a.maskedName).localeCompare(b.fullName || b.maskedName);
      });
      const total = list.length;
      list.forEach((entry, idx) => {
        ranked.push({
          ...entry,
          subjectRank: idx + 1,
          subjectTotal: total,
        });
      });
    });

    return ranked.sort((a, b) => {
      if (subjectFilter === 'all') {
        const subjA = subjects.find((s) => s.id === a.subjectId)?.name ?? a.subjectId;
        const subjB = subjects.find((s) => s.id === b.subjectId)?.name ?? b.subjectId;
        const subjCmp = subjA.localeCompare(subjB);
        if (subjCmp !== 0 && a.subjectRank === b.subjectRank) return subjCmp;
      }
      if (a.hasAttempts !== b.hasAttempts) return a.hasAttempts ? -1 : 1;
      if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
      return a.subjectRank - b.subjectRank;
    });
  }, [
    leaderboard,
    learnerMap,
    canonicalLearnerUid,
    teacherScope,
    isPersonalView,
    scopedSubjectIds,
    personalScope.grade,
    scopedSubmissions,
    scopedDirectory,
    subjectFilter,
    subjects,
    matchesTeacherAssignment,
    resolveSubmissionGrade,
  ]);

  const filteredLeaderboard = useMemo(
    () =>
      rankedLeaderboardEntries.filter(
        (entry) => subjectFilter === 'all' || entry.subjectId === subjectFilter
      ),
    [rankedLeaderboardEntries, subjectFilter]
  );

  // Per-subject breakdown for Learner / Parent view (includes registered subjects with 0 attempts)
  const personalSubjectRows = useMemo(() => {
    if (!isPersonalView) return [];
    return scopedSubjects.map((subj) => {
      const subjLessons = scopedLessons.filter((l) => l.subjectId === subj.id);
      const lessonsDone = subjLessons.filter((l) => completedLessonIdSet.has(l.id)).length;
      const subjSubs = scopedSubmissions.filter((s) => s.subjectId === subj.id);
      const avgPct =
        subjSubs.length > 0
          ? Math.round(
              subjSubs.reduce((sum, s) => sum + resolveSubmissionPercent(s), 0) / subjSubs.length
            )
          : null;

      const myRankEntry = rankedLeaderboardEntries.find(
        (e) =>
          e.subjectId === subj.id &&
          (personalScope.learnerIds.has(e.learnerUid) || e.learnerUid === personalScope.canonicalUid)
      );

      return {
        subject: subj,
        lessonsDone,
        lessonsTotal: subjLessons.length,
        submissionsCount: subjSubs.length,
        averagePercentage: avgPct,
        rank: myRankEntry && myRankEntry.hasAttempts ? myRankEntry.subjectRank : null,
        totalRanked: myRankEntry ? myRankEntry.subjectTotal : 0,
      };
    });
  }, [
    isPersonalView,
    scopedSubjects,
    scopedLessons,
    completedLessonIdSet,
    scopedSubmissions,
    rankedLeaderboardEntries,
    personalScope,
  ]);

  const bestPersonalRank = useMemo(() => {
    const rankedRows = personalSubjectRows.filter(
      (r): r is typeof r & { rank: number } => r.rank !== null && r.averagePercentage !== null
    );
    if (rankedRows.length === 0) return null;
    return rankedRows.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return (b.averagePercentage ?? 0) - (a.averagePercentage ?? 0);
    })[0];
  }, [personalSubjectRows]);

  const activeLeaderboardBanner = useMemo(() => {
    if (!isPersonalView || subjectFilter === 'all') return null;
    const mine = filteredLeaderboard.find(
      (e) =>
        personalScope.learnerIds.has(e.learnerUid) || e.learnerUid === personalScope.canonicalUid
    );
    const subj = scopedSubjects.find((s) => s.id === subjectFilter);
    if (!subj) return null;
    if (!mine || !mine.hasAttempts) {
      return {
        subjectName: subj.name,
        hasRank: false,
        rank: 0,
        total: filteredLeaderboard.length,
        score: 0,
      };
    }
    return {
      subjectName: subj.name,
      hasRank: true,
      rank: mine.subjectRank,
      total: mine.subjectTotal,
      score: mine.averageScore,
    };
  }, [isPersonalView, subjectFilter, filteredLeaderboard, personalScope, scopedSubjects]);

  const exportCsvReport = () => {
    const headers = ['Learner', 'Assessment', 'Subject', 'Status', 'Score', 'Total', 'Percentage'];
    const rows = scopedSubmissions.map((s) => {
      const subjName = scopedSubjects.find((x) => x.id === s.subjectId)?.name ?? s.subjectId;
      return [
        `"${s.learnerName}"`,
        `"${s.assessmentTitle ?? ''}"`,
        `"${subjName}"`,
        s.status,
        s.finalScore ?? s.autoScore ?? 0,
        s.totalMarks,
        `${resolveSubmissionPercent(s)}%`,
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ithuteng_performance_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const overview = activeReport.overview;
  const personalPhase = personalScope.grade ? getPhaseForGrade(personalScope.grade) : '';
  const totalLessonsCount = scopedLessons.length;
  const completedLessonsCount = scopedLessons.filter((l) => completedLessonIdSet.has(l.id)).length;
  const lessonsCompletionPct =
    totalLessonsCount > 0 ? Math.round((completedLessonsCount / totalLessonsCount) * 100) : 0;

  const personalChartData = useMemo(
    () =>
      personalSubjectRows.map((row) => ({
        code: row.subject.code,
        name: row.subject.name,
        averagePercentage: row.averagePercentage ?? 0,
        attempts: row.submissionsCount,
      })),
    [personalSubjectRows]
  );

  const recentPersonalResults = useMemo(
    () => [...scopedSubmissions].slice(-8).reverse(),
    [scopedSubmissions]
  );

  // =========================================================================
  // LEARNER / PARENT VIEW — Clean, personal, grade- and subject-scoped
  // =========================================================================
  if (isPersonalView) {
    const subjectViewerLabel =
      activeRole === 'parent'
        ? activeChild
          ? `${activeChild.fullName}${activeChild.grade ? ` · ${activeChild.grade}` : ''}`
          : 'Linked Learner'
        : `${personalScope.grade || 'CAPS Learner'}${personalPhase ? ` · ${personalPhase} Phase` : ''}`;

    return (
      <div className="space-y-6">
        {/* Clean Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#25A89A]">
              Ithuteng Extra Lessons · {subjectViewerLabel}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
              {activeRole === 'parent' ? 'Child Progress & Subject Ranks' : 'My Analytics & Ranks'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Live results, lesson progress, attendance, and class rankings for{' '}
              {activeRole === 'parent' ? 'your child’s' : 'your'} registered subjects
              {personalScope.grade ? ` in ${personalScope.grade}` : ''}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {activeRole === 'parent' && parentChildren.length > 1 && (
              <select
                value={activeChild?.id ?? ''}
                onChange={(e) => setSelectedChildId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white text-[#26334A]"
              >
                {parentChildren.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.grade || 'CAPS'})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={analyticsLoading}
              onClick={() => void runBackendAnalytics()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#26334A] text-sm font-medium hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${analyticsLoading ? 'animate-spin' : ''}`} />
              <span>{analyticsLoading ? 'Updating...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* 4 Scannable KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{activeRole === 'parent' ? 'Child Average' : 'My Average Score'}</span>
              <ClipboardCheck className="w-4 h-4 text-[#2457A6]" />
            </div>
            <p className="font-display text-2xl font-bold text-[#2457A6] mt-2 tabular-nums">
              {overview.totalSubmissions > 0 ? `${overview.meanPercentage}%` : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {overview.totalSubmissions > 0
                ? `${overview.totalSubmissions} assessment${overview.totalSubmissions === 1 ? '' : 's'} completed`
                : 'No completed quizzes yet'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Best Subject Rank</span>
              <Trophy className="w-4 h-4 text-[#FFC857]" />
            </div>
            <p className="font-display text-2xl font-bold text-[#26334A] mt-2 tabular-nums">
              {bestPersonalRank ? `#${bestPersonalRank.rank} of ${bestPersonalRank.totalRanked}` : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1 truncate tabular-nums">
              {bestPersonalRank
                ? `${bestPersonalRank.subject.name} · ${bestPersonalRank.averagePercentage}%`
                : 'Complete a quiz to place'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Lessons Completed</span>
              <BookOpen className="w-4 h-4 text-[#25A89A]" />
            </div>
            <p className="font-display text-2xl font-bold text-[#25A89A] mt-2 tabular-nums">
              {totalLessonsCount > 0 ? `${completedLessonsCount}/${totalLessonsCount}` : '0'}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {totalLessonsCount > 0
                ? `${lessonsCompletionPct}% of ${personalScope.grade || 'subject'} lessons`
                : 'No lessons published yet'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Attendance Rate</span>
              <CalendarCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="font-display text-2xl font-bold text-emerald-600 mt-2 tabular-nums">
              {overview.presentCount + overview.lateCount + overview.absentCount > 0
                ? `${overview.attendanceRate}%`
                : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {overview.presentCount + overview.lateCount + overview.absentCount > 0
                ? `${overview.presentCount} present · ${overview.lateCount} late · ${overview.absentCount} absent`
                : 'No attendance logged yet'}
            </p>
          </div>
        </div>

        {/* Registered Subjects Breakdown */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Registered Subjects &amp; Current Ranks
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Only showing subjects assigned for {personalScope.grade || 'your grade'}. Click any subject to view its full class leaderboard.
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
              {personalSubjectRows.length} subject{personalSubjectRows.length === 1 ? '' : 's'}
            </span>
          </div>

          {personalSubjectRows.length === 0 ? (
            <p className="text-sm text-slate-500 py-3">
              No subjects are registered yet. Contact your administrator if your subjects need updating.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 pr-4 font-medium">Subject</th>
                    <th className="py-2.5 pr-4 font-medium">Lessons</th>
                    <th className="py-2.5 pr-4 font-medium">Assessments</th>
                    <th className="py-2.5 pr-4 font-medium min-w-[160px]">Average Score</th>
                    <th className="py-2.5 font-medium text-right">Grade Rank</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {personalSubjectRows.map((row) => {
                    const pct = row.averagePercentage ?? 0;
                    const isSelected = subjectFilter === row.subject.id;
                    return (
                      <tr
                        key={row.subject.id}
                        onClick={() =>
                          setSubjectFilter(isSelected ? 'all' : row.subject.id)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EBF2FC]/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-[#26334A]">{row.subject.name}</p>
                          <p className="text-xs text-slate-500">
                            {row.subject.code} · {personalScope.grade || row.subject.phase}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-slate-700 tabular-nums">
                          {row.lessonsDone}/{row.lessonsTotal}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 tabular-nums">
                          {row.submissionsCount}
                        </td>
                        <td className="py-3 pr-4">
                          {row.averagePercentage !== null ? (
                            <div className="flex items-center gap-3">
                              <svg
                                viewBox="0 0 100 6"
                                preserveAspectRatio="none"
                                aria-label={`${pct}% average`}
                                className="w-24 h-2 rounded-full bg-slate-200 overflow-hidden shrink-0"
                              >
                                <rect
                                  x="0"
                                  y="0"
                                  width={Math.min(100, Math.max(0, pct))}
                                  height="6"
                                  fill={pct >= 50 ? '#25A89A' : '#D97706'}
                                />
                              </svg>
                              <span className="font-semibold text-[#2457A6] tabular-nums">
                                {pct}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">No marks yet</span>
                          )}
                        </td>
                        <td className="py-3 text-right font-display font-bold text-[#26334A] tabular-nums">
                          {row.rank !== null ? `#${row.rank} of ${row.totalRanked}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Chart + Recent Assessment Results */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Performance by Registered Subject
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Average assessment percentage for each of {activeRole === 'parent' ? 'your child’s' : 'your'} subjects.
              </p>
            </div>
            {scopedSubmissions.length === 0 ? (
              <div className="h-56 flex flex-col items-center justify-center text-center bg-[#F6F8FC] border border-slate-200 rounded-xl p-6">
                <Award className="w-8 h-8 text-[#2457A6]/60 mb-2" />
                <p className="text-sm font-medium text-[#26334A]">No assessment scores yet</p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm">
                  Your subject performance chart will update automatically as soon as you submit a quiz or test.
                </p>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={personalChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip
                      formatter={(value) => [`${value}%`, 'Average']}
                      labelFormatter={(label, payload) =>
                        payload?.[0]?.payload?.name ? `${payload[0].payload.name} (${label})` : String(label)
                      }
                    />
                    <Bar dataKey="averagePercentage" name="Average %" fill="#2457A6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Recent Assessment Results
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {scopedSubmissions.length} total
              </span>
            </div>

            {recentPersonalResults.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                No submitted quizzes or tests yet for {personalScope.grade || 'your subjects'}.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentPersonalResults.map((sub) => {
                  const subj = subjects.find((s) => s.id === sub.subjectId);
                  const pct = resolveSubmissionPercent(sub);
                  const score = sub.finalScore ?? sub.autoScore ?? 0;
                  return (
                    <div key={sub.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#26334A] truncate">
                          {sub.assessmentTitle || 'Assessment'}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {subj?.name ?? 'Subject'}
                          {personalScope.grade ? ` · ${personalScope.grade}` : ''} ·{' '}
                          {sub.status === 'marked' ? 'Marked' : 'Awaiting teacher mark'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`font-display font-bold text-sm tabular-nums ${
                            pct >= 50 ? 'text-[#2457A6]' : 'text-amber-700'
                          }`}
                        >
                          {pct}%
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {score}/{sub.totalMarks}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Recent Attendance Sessions */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Attendance Sessions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live class and daily attendance records logged by your teachers or administrator.
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
              {scopedAttendance.length} session{scopedAttendance.length === 1 ? '' : 's'}
            </span>
          </div>

          {scopedAttendance.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              No attendance sessions have been recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {[...scopedAttendance]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 8)
                .map((rec) => {
                  const subj = subjects.find((s) => s.id === rec.subjectId);
                  const sessionLabel =
                    rec.subjectId === 'general' || !rec.subjectId
                      ? 'General / Daily Register'
                      : subj?.name ?? 'Class Session';
                  const statusClass =
                    rec.status === 'present'
                      ? 'text-emerald-700'
                      : rec.status === 'late'
                      ? 'text-amber-700'
                      : 'text-red-700';
                  return (
                    <div key={rec.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#26334A] truncate">
                          {sessionLabel}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums truncate">
                          {rec.date}
                          {rec.notes ? ` · ${rec.notes}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold capitalize shrink-0 ${statusClass}`}
                      >
                        {rec.status}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        {/* Grade & Subject Scoped Leaderboard */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5 text-[#FFC857] shrink-0" />
              <div>
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Subject Leaderboards
                </h2>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                  <Shield className="w-3.5 h-3.5 text-[#25A89A] shrink-0" />
                  <span>
                    Showing rankings for {personalScope.grade || 'your grade'} in your registered subjects · Classmates appear anonymously.
                  </span>
                </p>
              </div>
            </div>

            {scopedSubjects.length > 1 && (
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white text-[#26334A]"
              >
                <option value="all">All Registered Subjects</option>
                {scopedSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {scopedSubjects.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSubjectFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  subjectFilter === 'all'
                    ? 'bg-[#2457A6] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All Registered Subjects
              </button>
              {scopedSubjects.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSubjectFilter(s.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    subjectFilter === s.id
                      ? 'bg-[#2457A6] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}

          {activeLeaderboardBanner && (
            <div className="bg-[#EBF2FC] border border-[#2457A6]/20 text-[#2457A6] rounded-xl px-4 py-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
              <span>
                {activeLeaderboardBanner.hasRank ? (
                  <>
                    Current rank in <strong>{activeLeaderboardBanner.subjectName}</strong>
                    {personalScope.grade ? ` (${personalScope.grade})` : ''}:{' '}
                    <strong className="tabular-nums">
                      #{activeLeaderboardBanner.rank} of {activeLeaderboardBanner.total}
                    </strong>
                  </>
                ) : (
                  <>
                    <strong>{activeLeaderboardBanner.subjectName}</strong>
                    {personalScope.grade ? ` (${personalScope.grade})` : ''} — submit a quiz in this subject to place on the leaderboard.
                  </>
                )}
              </span>
              {activeLeaderboardBanner.hasRank && (
                <span className="font-display font-bold tabular-nums">
                  {activeLeaderboardBanner.score}% average
                </span>
              )}
            </div>
          )}

          {!leaderboardsEnabled ? (
            <p className="text-sm text-slate-500 py-4">
              Leaderboards are currently disabled by the Administrator.
            </p>
          ) : filteredLeaderboard.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No classmates have ranked scores in {personalScope.grade || 'your registered subjects'} yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredLeaderboard.map((entry) => {
                const subj = subjects.find((s) => s.id === entry.subjectId);
                const isMe =
                  personalScope.learnerIds.has(entry.learnerUid) ||
                  entry.learnerUid === personalScope.canonicalUid;
                const displayRank = entry.subjectRank;
                return (
                  <div
                    key={entry.id}
                    className={`py-3 px-3 -mx-3 rounded-xl flex items-center justify-between gap-4 ${
                      isMe ? 'bg-[#EBF2FC]/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center tabular-nums shrink-0 ${
                          displayRank === 1
                            ? 'bg-[#FFC857] text-[#26334A]'
                            : displayRank === 2
                            ? 'bg-slate-200 text-[#26334A]'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {displayRank}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#26334A] truncate">
                          {isMe
                            ? activeRole === 'parent'
                              ? `${activeChild?.fullName || 'Your child'} (Child)`
                              : `${profile.fullName} (You)`
                            : entry.maskedName}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {subj?.name ?? 'Subject'} · {entry.grade}
                          {entry.assessmentsCount
                            ? ` · ${entry.assessmentsCount} assessment${entry.assessmentsCount === 1 ? '' : 's'}`
                            : ' · Enrolled'}
                        </p>
                      </div>
                    </div>
                    <span className="font-display font-bold text-base text-[#2457A6] tabular-nums shrink-0">
                      {entry.hasAttempts ? `${entry.averageScore}%` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAFF VIEW (Admin / Teacher) — Cohort Analytics + Watchlist + Leaderboards
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#25A89A]">
            <BarChart3 className="w-4 h-4" />
            <span>Academic Performance Analytics</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
            Academic Analytics &amp; Subject Leaderboards
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Score distributions, CAPS phase pass rates, attendance correlations, and class rankings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={analyticsLoading}
            onClick={() => void runBackendAnalytics()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#26334A] text-sm font-medium hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${analyticsLoading ? 'animate-spin' : ''}`} />
            <span>{analyticsLoading ? 'Updating...' : 'Refresh Analytics'}</span>
          </button>
          <button
            type="button"
            onClick={exportCsvReport}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Export Performance CSV</span>
          </button>
        </div>
      </div>

      {teacherScope.scoped && (
        <div className="bg-[#EBF2FC] border border-[#2457A6]/20 text-[#2457A6] rounded-xl px-4 py-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
          <span>
            Analytics scoped strictly to your assigned classes:{' '}
            <strong>
              {teacherScope.assignments.length > 0
                ? teacherScope.assignments
                    .map(
                      (a) =>
                        `${a.grade ? `${a.grade} ` : ''}${a.subjectName || subjects.find((s) => s.id === a.subjectId)?.name || a.subjectId}`
                    )
                    .join(', ')
                : 'No subjects assigned yet'}
            </strong>
          </span>
          <span className="font-semibold tabular-nums">
            {scopedDirectory.length} enrolled learner(s)
          </span>
        </div>
      )}

      {analyticsError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-xs sm:text-sm">
          {analyticsError}
        </div>
      )}

      {/* KPI Summary Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Cohort Mean Score</p>
          <p className="font-display text-2xl font-bold text-[#2457A6] mt-1 tabular-nums">
            {overview.meanPercentage}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Median: {overview.medianPercentage}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Pass Rate (&ge;50%)</p>
          <p className="font-display text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
            {overview.passRate}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {overview.totalSubmissions} submissions
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Distinctions (&ge;80%)</p>
          <p className="font-display text-2xl font-bold text-[#25A89A] mt-1 tabular-nums">
            {overview.distinctionRate}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">NSC Level 7</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Attendance Rate</p>
          <p className="font-display text-2xl font-bold text-[#2457A6] mt-1 tabular-nums">
            {overview.attendanceRate}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {overview.presentCount} present
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Late / Absent</p>
          <p className="font-display text-2xl font-bold text-amber-600 mt-1 tabular-nums">
            {overview.lateCount + overview.absentCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {overview.lateCount} late · {overview.absentCount} absent
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Active Learners</p>
          <p className="font-display text-2xl font-bold text-[#26334A] mt-1 tabular-nums">
            {overview.uniqueLearnersActive}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {overview.supportAttentionCount} flagged
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Subject Average Performance (%)
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activeReport.subjectPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="averagePercentage" name="Average %" fill="#2457A6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Assessment Score Distribution Histogram
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activeReport.scoreDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="band" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="count" name="Submissions" fill="#25A89A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Phase Breakdown & Attendance Impact */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            CAPS Phase Performance Breakdown
          </h2>
          {!activeReport.phaseBreakdown.length ? (
            <p className="text-sm text-slate-500">
              No phase assessment submissions recorded yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeReport.phaseBreakdown.map((item) => (
                <div
                  key={item.phase}
                  className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm text-[#26334A]">{item.phase}</span>
                    <span className="font-display font-bold text-base text-[#2457A6] tabular-nums">
                      {item.averagePercentage}%
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    aria-label={`${item.phase} average ${item.averagePercentage}%`}
                    className="w-full h-2 bg-slate-200 rounded-full overflow-hidden"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={Math.min(100, Math.max(0, item.averagePercentage))}
                      height="6"
                      fill="#25A89A"
                    />
                  </svg>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Pass rate: {item.passRate}% · {item.submissionCount} submission(s)
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Attendance &amp; Performance Correlation
          </h2>
          <div className="space-y-3">
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-emerald-900">
                  Consistent Attendance (&ge;80%)
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5 tabular-nums">
                  {activeReport.attendanceCorrelation.highAttendanceLearners} learner(s)
                </p>
              </div>
              <span className="font-display text-xl font-bold text-emerald-700 tabular-nums">
                {activeReport.attendanceCorrelation.highAttendanceAvgScore !== null
                  ? `${activeReport.attendanceCorrelation.highAttendanceAvgScore}%`
                  : '—'}
              </span>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-amber-900">
                  Lower Attendance (&lt;80%)
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5 tabular-nums">
                  {activeReport.attendanceCorrelation.lowAttendanceLearners} learner(s)
                </p>
              </div>
              <span className="font-display text-xl font-bold text-amber-700 tabular-nums">
                {activeReport.attendanceCorrelation.lowAttendanceAvgScore !== null
                  ? `${activeReport.attendanceCorrelation.lowAttendanceAvgScore}%`
                  : '—'}
              </span>
            </div>
          </div>
          {activeReport.generatedAt && (
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#25A89A]" />
              <span>
                Updated {new Date(activeReport.generatedAt).toLocaleTimeString()}
              </span>
            </p>
          )}
        </div>
      </div>

      {/* Staff-Only Academic Support Watchlist */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Academic Support Watchlist (Staff Only)
              </h2>
              <p className="text-xs text-slate-500">
                Learners with assessment averages below 50% or attendance under 75% for early supportive tutoring.
              </p>
            </div>
          </div>
        </div>

        {!activeReport.watchlist.length ? (
          <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
            All tracked learners currently meet the 50% assessment and 75% attendance thresholds.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4 font-medium">Learner</th>
                  <th className="py-2 pr-4 font-medium">Grade</th>
                  <th className="py-2 pr-4 font-medium">Avg Score</th>
                  <th className="py-2 pr-4 font-medium">Attendance</th>
                  <th className="py-2 font-medium">Support Trigger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeReport.watchlist.map((row) => (
                  <tr key={row.learnerUid}>
                    <td className="py-2.5 pr-4 font-medium text-[#26334A]">{row.learnerName}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{row.grade}</td>
                    <td className="py-2.5 pr-4 font-semibold text-red-600 tabular-nums">
                      {row.averageScore}%
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-amber-700 tabular-nums">
                      {row.attendanceRate}%
                    </td>
                    <td className="py-2.5 text-xs text-slate-600">{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Staff Subject Leaderboard */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#FFC857]" />
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Subject Leaderboards
              </h2>
              <p className="text-xs text-slate-500 flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-[#25A89A]" />
                <span>
                  {teacherScope.scoped
                    ? 'Showing rankings strictly for learners enrolled in your assigned subjects.'
                    : 'Showing full cohort subject rankings across all enrolled learners.'}
                </span>
              </p>
            </div>
          </div>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            <option value="all">
              {teacherScope.scoped ? 'All My Subjects' : 'All Subjects'}
            </option>
            {scopedSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {scopedSubjects.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSubjectFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                subjectFilter === 'all'
                  ? 'bg-[#2457A6] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {teacherScope.scoped ? 'All My Subjects' : 'All Subjects'}
            </button>
            {scopedSubjects.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSubjectFilter(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  subjectFilter === s.id
                    ? 'bg-[#2457A6] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}

        {!leaderboardsEnabled ? (
          <p className="text-sm text-slate-500 py-4">
            Leaderboards are currently disabled by the Administrator.
          </p>
        ) : filteredLeaderboard.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No leaderboard entries available yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLeaderboard.map((entry) => {
              const subj = subjects.find((s) => s.id === entry.subjectId);
              const displayRank = entry.subjectRank;
              return (
                <div key={entry.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center tabular-nums ${
                        displayRank === 1
                          ? 'bg-[#FFC857] text-[#26334A]'
                          : displayRank === 2
                          ? 'bg-slate-200 text-[#26334A]'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {displayRank}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#26334A]">
                        {entry.fullName || entry.maskedName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {subj?.name ?? 'Subject'} · {entry.grade}
                        {entry.assessmentsCount
                          ? ` · ${entry.assessmentsCount} assessment${entry.assessmentsCount === 1 ? '' : 's'}`
                          : ' · Enrolled (no graded quiz yet)'}
                      </p>
                    </div>
                  </div>
                  <span className="font-display font-bold text-base text-[#2457A6] tabular-nums">
                    {entry.hasAttempts ? `${entry.averageScore}%` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
