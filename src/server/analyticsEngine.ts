export interface AnalyticsSubjectInput {
  id: string;
  name: string;
  code: string;
  phase?: string;
}

export interface AnalyticsSubmissionInput {
  id: string;
  subjectId: string;
  learnerUid: string;
  learnerName?: string;
  percentage?: number;
  finalScore?: number;
  autoScore?: number;
  totalMarks?: number;
  status?: string;
}

export interface AnalyticsAttendanceInput {
  learnerUid: string;
  learnerName?: string;
  subjectId?: string;
  status: string;
}

export interface AnalyticsDirectoryInput {
  authUid?: string;
  id: string;
  fullName: string;
  role: string;
  grade?: string;
  schoolPhase?: string;
  subjectIds?: string[];
}

export interface ComputedAnalyticsReport {
  generatedAt: string;
  scope: 'institution' | 'teacher_subject' | 'personal';
  overview: {
    totalSubmissions: number;
    markedSubmissions: number;
    meanPercentage: number;
    medianPercentage: number;
    passRate: number;
    distinctionRate: number;
    attendanceRate: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    uniqueLearnersActive: number;
    supportAttentionCount: number;
  };
  scoreDistribution: Array<{
    band: string;
    label: string;
    count: number;
    share: number;
  }>;
  subjectPerformance: Array<{
    subjectId: string;
    code: string;
    name: string;
    phase: string;
    averagePercentage: number;
    highestScore: number;
    lowestScore: number;
    passRate: number;
    submissionCount: number;
  }>;
  phaseBreakdown: Array<{
    phase: string;
    averagePercentage: number;
    passRate: number;
    submissionCount: number;
  }>;
  attendanceCorrelation: {
    highAttendanceAvgScore: number | null;
    lowAttendanceAvgScore: number | null;
    highAttendanceLearners: number;
    lowAttendanceLearners: number;
  };
  watchlist: Array<{
    learnerUid: string;
    learnerName: string;
    grade: string;
    averageScore: number;
    attendanceRate: number;
    reason: string;
  }>;
}

function clampPct(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function resolveSubmissionPercentage(sub: AnalyticsSubmissionInput): number {
  const direct = clampPct(sub.percentage);
  if (direct !== null) return direct;
  const rawScore =
    typeof sub.finalScore === 'number'
      ? sub.finalScore
      : typeof sub.autoScore === 'number'
      ? sub.autoScore
      : 0;
  const total = typeof sub.totalMarks === 'number' && sub.totalMarks > 0 ? sub.totalMarks : 100;
  return Math.min(100, Math.max(0, Math.round((rawScore / total) * 100)));
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return sorted[mid];
}

export function computeBackendAnalytics(params: {
  isStaff: boolean;
  scope?: 'institution' | 'teacher_subject' | 'personal';
  subjects: AnalyticsSubjectInput[];
  submissions: AnalyticsSubmissionInput[];
  attendance: AnalyticsAttendanceInput[];
  directory: AnalyticsDirectoryInput[];
}): ComputedAnalyticsReport {
  const subjects = params.subjects.slice(0, 250);
  const submissions = params.submissions.slice(0, 3000);
  const attendance = params.attendance.slice(0, 5000);
  const directory = params.directory.slice(0, 1000);

  const subjectMap = new Map<string, AnalyticsSubjectInput>();
  for (const s of subjects) {
    if (s && typeof s.id === 'string') {
      subjectMap.set(s.id, s);
    }
  }

  const directoryByUid = new Map<string, AnalyticsDirectoryInput>();
  for (const member of directory) {
    if (member.authUid) directoryByUid.set(member.authUid, member);
    if (member.id) directoryByUid.set(member.id, member);
  }

  const scores = submissions.map(resolveSubmissionPercentage);
  const totalSubmissions = submissions.length;
  const markedSubmissions = submissions.filter((s) => s.status === 'marked').length;
  const meanPercentage =
    scores.length > 0 ? Math.round(scores.reduce((acc, n) => acc + n, 0) / scores.length) : 0;
  const medianPercentage = computeMedian(scores);
  const passCount = scores.filter((s) => s >= 50).length;
  const distinctionCount = scores.filter((s) => s >= 80).length;
  const passRate = totalSubmissions > 0 ? Math.round((passCount / totalSubmissions) * 100) : 0;
  const distinctionRate =
    totalSubmissions > 0 ? Math.round((distinctionCount / totalSubmissions) * 100) : 0;

  // Attendance breakdown
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  const learnerAttendance = new Map<string, { present: number; late: number; total: number; name?: string }>();

  for (const rec of attendance) {
    if (!rec || !rec.learnerUid) continue;
    const entry = learnerAttendance.get(rec.learnerUid) || {
      present: 0,
      late: 0,
      total: 0,
      name: rec.learnerName,
    };
    entry.total += 1;
    if (rec.status === 'present') {
      presentCount += 1;
      entry.present += 1;
    } else if (rec.status === 'late') {
      lateCount += 1;
      entry.late += 1;
    } else {
      absentCount += 1;
    }
    learnerAttendance.set(rec.learnerUid, entry);
  }

  const totalAtt = presentCount + lateCount + absentCount;
  const attendanceRate =
    totalAtt > 0 ? Math.round(((presentCount + lateCount * 0.5) / totalAtt) * 100) : 0;

  // Score distribution histogram
  const buckets = [
    { band: '0-29%', label: 'Needs Support', min: 0, max: 29, count: 0 },
    { band: '30-49%', label: 'Developing', min: 30, max: 49, count: 0 },
    { band: '50-69%', label: 'Competent', min: 50, max: 69, count: 0 },
    { band: '70-79%', label: 'Merit', min: 70, max: 79, count: 0 },
    { band: '80-100%', label: 'Distinction', min: 80, max: 100, count: 0 },
  ];
  for (const pct of scores) {
    const bucket = buckets.find((b) => pct >= b.min && pct <= b.max);
    if (bucket) bucket.count += 1;
  }
  const scoreDistribution = buckets.map((b) => ({
    band: b.band,
    label: b.label,
    count: b.count,
    share: totalSubmissions > 0 ? Math.round((b.count / totalSubmissions) * 100) : 0,
  }));

  // Per-subject breakdown & per-phase breakdown
  const subjectStats = new Map<string, number[]>();
  const phaseStats = new Map<string, number[]>();
  const learnerScores = new Map<string, { scores: number[]; name?: string }>();

  for (const sub of submissions) {
    const pct = resolveSubmissionPercentage(sub);
    const subj = subjectMap.get(sub.subjectId);
    const arr = subjectStats.get(sub.subjectId) || [];
    arr.push(pct);
    subjectStats.set(sub.subjectId, arr);

    const phase = subj?.phase || 'General CAPS';
    const phaseArr = phaseStats.get(phase) || [];
    phaseArr.push(pct);
    phaseStats.set(phase, phaseArr);

    if (sub.learnerUid) {
      const l = learnerScores.get(sub.learnerUid) || { scores: [], name: sub.learnerName };
      l.scores.push(pct);
      learnerScores.set(sub.learnerUid, l);
    }
  }

  const subjectPerformance = Array.from(subjectStats.entries())
    .map(([subjectId, vals]) => {
      const subj = subjectMap.get(subjectId);
      const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      const passes = vals.filter((v) => v >= 50).length;
      return {
        subjectId,
        code: subj?.code || subjectId.slice(0, 8).toUpperCase(),
        name: subj?.name || 'Subject',
        phase: subj?.phase || 'CAPS',
        averagePercentage: avg,
        highestScore: Math.max(...vals),
        lowestScore: Math.min(...vals),
        passRate: Math.round((passes / vals.length) * 100),
        submissionCount: vals.length,
      };
    })
    .sort((a, b) => b.averagePercentage - a.averagePercentage);

  const phaseOrder = ['Foundation', 'Intermediate', 'Senior', 'FET', 'General CAPS'];
  const phaseBreakdown = Array.from(phaseStats.entries())
    .map(([phase, vals]) => ({
      phase,
      averagePercentage: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      passRate: Math.round((vals.filter((v) => v >= 50).length / vals.length) * 100),
      submissionCount: vals.length,
    }))
    .sort((a, b) => phaseOrder.indexOf(a.phase) - phaseOrder.indexOf(b.phase));

  // Attendance vs assessment score correlation
  const highAttScores: number[] = [];
  const lowAttScores: number[] = [];
  let highAttLearners = 0;
  let lowAttLearners = 0;

  for (const [uid, lScores] of learnerScores.entries()) {
    const att = learnerAttendance.get(uid);
    if (!att || att.total === 0) continue;
    const attRate = Math.round(((att.present + att.late * 0.5) / att.total) * 100);
    const avgScore = Math.round(lScores.scores.reduce((a, b) => a + b, 0) / lScores.scores.length);
    if (attRate >= 80) {
      highAttLearners += 1;
      highAttScores.push(avgScore);
    } else {
      lowAttLearners += 1;
      lowAttScores.push(avgScore);
    }
  }

  // Staff-only support watchlist (learners < 50% avg or < 75% attendance)
  const watchlist: ComputedAnalyticsReport['watchlist'] = [];
  if (params.isStaff) {
    const allLearnerUids = new Set<string>([
      ...learnerScores.keys(),
      ...learnerAttendance.keys(),
    ]);
    for (const uid of allLearnerUids) {
      const sEntry = learnerScores.get(uid);
      const aEntry = learnerAttendance.get(uid);
      const avgScore =
        sEntry && sEntry.scores.length > 0
          ? Math.round(sEntry.scores.reduce((a, b) => a + b, 0) / sEntry.scores.length)
          : 100;
      const attRate =
        aEntry && aEntry.total > 0
          ? Math.round(((aEntry.present + aEntry.late * 0.5) / aEntry.total) * 100)
          : 100;

      const lowScore = Boolean(sEntry && sEntry.scores.length > 0 && avgScore < 50);
      const lowAtt = Boolean(aEntry && aEntry.total > 0 && attRate < 75);

      if (lowScore || lowAtt) {
        const dir = directoryByUid.get(uid);
        watchlist.push({
          learnerUid: uid,
          learnerName: dir?.fullName || sEntry?.name || aEntry?.name || 'Learner',
          grade: dir?.grade || 'CAPS',
          averageScore: sEntry?.scores.length ? avgScore : 0,
          attendanceRate: aEntry?.total ? attRate : 100,
          reason:
            lowScore && lowAtt
              ? 'Below 50% assessment average and < 75% attendance'
              : lowScore
              ? 'Assessment average below 50%'
              : 'Attendance below 75%',
        });
      }
    }
    watchlist.sort((a, b) => a.averageScore - b.averageScore);
  }

  const activeSet = new Set<string>([...learnerScores.keys(), ...learnerAttendance.keys()]);

  return {
    generatedAt: new Date().toISOString(),
    scope: params.scope ?? (params.isStaff ? 'institution' : 'personal'),
    overview: {
      totalSubmissions,
      markedSubmissions,
      meanPercentage,
      medianPercentage,
      passRate,
      distinctionRate,
      attendanceRate,
      presentCount,
      lateCount,
      absentCount,
      uniqueLearnersActive: activeSet.size,
      supportAttentionCount: watchlist.length,
    },
    scoreDistribution,
    subjectPerformance,
    phaseBreakdown,
    attendanceCorrelation: {
      highAttendanceAvgScore:
        highAttScores.length > 0
          ? Math.round(highAttScores.reduce((a, b) => a + b, 0) / highAttScores.length)
          : null,
      lowAttendanceAvgScore:
        lowAttScores.length > 0
          ? Math.round(lowAttScores.reduce((a, b) => a + b, 0) / lowAttScores.length)
          : null,
      highAttendanceLearners: highAttLearners,
      lowAttendanceLearners: lowAttLearners,
    },
    watchlist: watchlist.slice(0, 20),
  };
}
