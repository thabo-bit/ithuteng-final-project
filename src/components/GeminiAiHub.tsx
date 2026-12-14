import React, { useMemo, useState } from 'react';
import { Sparkles, Send, CheckCircle2, ShieldCheck, AlertCircle, BookOpen } from 'lucide-react';
import type {
  AiReport,
  AttendanceRecord,
  DirectoryMember,
  LessonProgress,
  ModerationConfig,
  Subject,
  Submission,
  UserProfile,
} from '../types/lms';
import { authFetch } from '../lib/firebase';
import { getPhaseForGrade } from '../data/capsCurriculum';

async function parseJsonSafe<T = Record<string, unknown>>(resp: Response): Promise<T> {
  const rawText = await resp.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (rawText.trim().startsWith('<')) {
      const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
      const htmlTitle = titleMatch ? titleMatch[1].trim() : '';
      if (resp.redirected || /sign in|login|accounts\.google/i.test(htmlTitle + ' ' + resp.url)) {
        throw new Error(
          'Your preview session expired and redirected the AI request to a login page. Please reload the page to refresh your session and try again.'
        );
      }
      throw new Error(
        `The backend API returned an HTML page instead of JSON (HTTP ${resp.status}${htmlTitle ? `: ${htmlTitle}` : ''}). Make sure the full-stack server is running and refresh the page.`
      );
    }
    throw new Error(rawText.trim() || `Unexpected non-JSON server response (HTTP ${resp.status}).`);
  }
}

interface GeminiAiHubProps {
  profile: UserProfile;
  subjects: Subject[];
  directory: DirectoryMember[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  lessonProgress: LessonProgress[];
  aiReports: AiReport[];
  moderationConfig: ModerationConfig | null;
  onSaveAiReport: (report: Omit<AiReport, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onApproveAiReport: (reportId: string, approved: boolean) => Promise<void>;
  onUpdateConfig: (partial: Partial<ModerationConfig>) => Promise<void>;
}

export function GeminiAiHub(props: GeminiAiHubProps) {
  const {
    profile,
    subjects,
    directory,
    submissions,
    attendance,
    lessonProgress,
    aiReports,
    moderationConfig,
    onSaveAiReport,
    onApproveAiReport,
    onUpdateConfig,
  } = props;

  const role = profile.role;
  const isStaff = role === 'admin' || role === 'teacher';
  const learners = useMemo(() => directory.filter((d) => d.role === 'learner'), [directory]);

  const tutorSubjects = useMemo(() => {
    const active = subjects.filter((s) => s.status !== 'inactive');
    if (role !== 'learner') return active;
    const regIds = new Set<string>(profile.subjectIds ?? []);
    if (profile.homeLanguageId) regIds.add(profile.homeLanguageId);
    if (regIds.size > 0) {
      const matched = active.filter((s) => regIds.has(s.id));
      if (matched.length > 0) return matched;
    }
    if (profile.grade) {
      const byGrade = active.filter((s) => s.grades.includes(profile.grade!));
      if (byGrade.length > 0) return byGrade;
    }
    return active;
  }, [subjects, role, profile.subjectIds, profile.homeLanguageId, profile.grade]);

  const [selectedLearnerId, setSelectedLearnerId] = useState(learners[0]?.id || 'learner-thulani');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || 'subj-math');
  const [analyzing, setAnalyzing] = useState(false);
  const [cohortAnalyzing, setCohortAnalyzing] = useState(false);
  const [cohortResult, setCohortResult] = useState<{
    headline: string;
    insights: Array<{ title: string; detail: string; category: string }>;
    suggestedActions: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Learner AI Study Assistant
  const [tutorSubject, setTutorSubject] = useState(tutorSubjects[0]?.id || subjects[0]?.id || 'subj-math');
  const [tutorMode, setTutorMode] = useState<'explain' | 'practice' | 'review_mistake'>('explain');
  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorHistory, setTutorHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [tutorLoading, setTutorLoading] = useState(false);

  const aiEnabledGlobally = moderationConfig?.allowAiAnalysis ?? true;

  const runIndividualAnalysis = async () => {
    setError(null);
    setAnalyzing(true);
    try {
      const learner = learners.find((l) => l.id === selectedLearnerId) ?? {
        id: selectedLearnerId,
        fullName: 'Selected Learner',
        grade: 'Grade 11',
        schoolPhase: 'FET' as const,
        subjectIds: [],
        parentIds: [],
      };
      const subj = subjects.find((s) => s.id === selectedSubjectId);
      const learnerGrade = learner.grade || 'Grade 11';
      const schoolPhase = learner.schoolPhase || getPhaseForGrade(learnerGrade);
      const curriculumTopics = subj?.topicsByGrade?.[learnerGrade] ?? subj?.learningAreas ?? [];
      const registeredSubjects = (learner.subjectIds ?? [])
        .map((id) => subjects.find((s) => s.id === id)?.name)
        .filter((n): n is string => Boolean(n));

      const learnerSubs = submissions.filter(
        (s) =>
          (s.learnerUid === learner.id || s.learnerName === learner.fullName) &&
          s.subjectId === (subj?.id ?? selectedSubjectId)
      );
      const learnerAtt = attendance.filter((a) => a.learnerUid === learner.id);
      const presentCount = learnerAtt.filter((a) => a.status === 'present').length;
      const attRate = learnerAtt.length > 0 ? Math.round((presentCount / learnerAtt.length) * 100) : 100;
      const subjProgress = lessonProgress.filter((p) => p.subjectId === (subj?.id ?? selectedSubjectId));
      const completedCount = subjProgress.filter((p) => p.completed).length;

      const resp = await authFetch('/api/gemini/analyze-performance', {
        method: 'POST',
        body: JSON.stringify({
          learnerName: learner.fullName,
          grade: learnerGrade,
          schoolPhase,
          subjectName: subj?.name ?? 'Mathematics',
          registeredSubjects,
          curriculumTopics,
          learningProgress: {
            completedLessons: completedCount,
            totalLessons: Math.max(subjProgress.length, completedCount),
          },
          metrics: {
            assessmentScores: learnerSubs.map((s) => ({
              title: s.assessmentTitle || 'Assessment',
              score: s.finalScore ?? s.autoScore ?? 0,
              total: s.totalMarks,
              percentage: s.percentage ?? 0,
            })),
            lessonCompletionRate: completedCount * 20,
            attendanceRate: attRate,
            pendingAssessments: Math.max(0, 2 - learnerSubs.length),
          },
        }),
      });
      const data = await parseJsonSafe<{
        error?: string;
        statusLabel?: AiReport['statusLabel'];
        teacherSummary?: string;
        recommendations?: string[];
      }>(resp);
      if (!resp.ok) throw new Error(data.error || 'AI analysis failed.');

      const validLabels: AiReport['statusLabel'][] = [
        'Needs additional support',
        'Improving',
        'Performing well',
        'Requires teacher attention',
        'At risk of falling behind',
      ];
      const statusLabel: AiReport['statusLabel'] =
        data.statusLabel && validLabels.includes(data.statusLabel)
          ? data.statusLabel
          : 'Needs additional support';

      const autoApprove =
        role === 'admin' && !(moderationConfig?.requireAdminApprovalForParentAi ?? true);

      await onSaveAiReport({
        targetType: 'learner',
        targetUid: learner.id,
        targetName: learner.fullName,
        parentUids: learner.parentIds || [],
        subjectId: subj?.id ?? selectedSubjectId,
        statusLabel,
        summary: data.teacherSummary ?? '',
        recommendations: data.recommendations || [],
        approvedForParent: autoApprove,
        generatedByUid: profile.uid,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run Gemini analysis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const runCohortAnalysis = async () => {
    setError(null);
    setCohortAnalyzing(true);
    try {
      const cohortSummary = {
        totalLearners: learners.length,
        totalSubmissions: submissions.length,
        subjectAverages: subjects.map((subj) => {
          const subs = submissions.filter((s) => s.subjectId === subj.id);
          const avg =
            subs.length > 0
              ? Math.round(subs.reduce((a, s) => a + (s.percentage ?? 0), 0) / subs.length)
              : null;
          return { subject: subj.name, averagePercent: avg, submissionsCount: subs.length };
        }),
        learnersUnder50Percent: submissions
          .filter((s) => (s.percentage ?? 100) < 50)
          .map((s) => ({ learner: s.learnerName, subjectId: s.subjectId, percentage: s.percentage })),
        pendingMarkingCount: submissions.filter((s) => s.status === 'submitted').length,
      };

      const resp = await authFetch('/api/gemini/group-insights', {
        method: 'POST',
        body: JSON.stringify({
          scopeTitle: 'Ithuteng Extra Lessons — Active Cohort',
          cohortSummary,
        }),
      });
      const data = await parseJsonSafe<{
        error?: string;
        headline: string;
        insights: Array<{ title: string; detail: string; category: string }>;
        suggestedActions: string[];
      }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Cohort insights failed.');
      setCohortResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate cohort insights.');
    } finally {
      setCohortAnalyzing(false);
    }
  };

  const askTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutorQuestion.trim()) return;
    const questionText = tutorQuestion.trim();
    setTutorQuestion('');
    setTutorHistory((prev) => [...prev, { role: 'user', text: questionText }]);
    setTutorLoading(true);
    setError(null);
    try {
      const subj = tutorSubjects.find((s) => s.id === tutorSubject) ?? subjects.find((s) => s.id === tutorSubject);
      const subjName = subj?.name || 'Mathematics';
      const learnerGrade = profile.grade || 'Grade 11';
      const schoolPhase = profile.schoolPhase || getPhaseForGrade(learnerGrade);
      const curriculumTopics = subj?.topicsByGrade?.[learnerGrade] ?? subj?.learningAreas ?? [];
      const registeredSubjects = tutorSubjects.map((s) => s.name);
      const assessmentHistory = submissions
        .filter((s) => s.subjectId === (subj?.id ?? tutorSubject))
        .slice(0, 5)
        .map((s) => ({ title: s.assessmentTitle || 'Assessment', percentage: s.percentage }));
      const subjProgress = lessonProgress.filter((p) => p.subjectId === (subj?.id ?? tutorSubject));
      const completedCount = subjProgress.filter((p) => p.completed).length;

      const resp = await authFetch('/api/gemini/tutor', {
        method: 'POST',
        body: JSON.stringify({
          subjectName: subjName,
          grade: learnerGrade,
          schoolPhase,
          question: questionText,
          registeredSubjects,
          curriculumTopics,
          assessmentHistory,
          learningProgress: {
            completedLessons: completedCount,
            totalLessons: Math.max(subjProgress.length, completedCount),
          },
          mode: tutorMode,
        }),
      });
      const data = await parseJsonSafe<{ error?: string; reply?: string }>(resp);
      if (!resp.ok) throw new Error(data.error || 'Tutor request failed.');
      setTutorHistory((prev) => [...prev, { role: 'assistant', text: data.reply || '' }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI Study Assistant.');
    } finally {
      setTutorLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#2457A6]" />
            <h1 className="font-display text-2xl font-bold text-[#26334A]">
              Google Gemini AI Learning Centre
            </h1>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Data-grounded performance insights, supportive study recommendations, and guided tutoring.
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl px-4 py-3 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!aiEnabledGlobally && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl px-4 py-3 text-sm">
          AI Analysis is currently paused by the Administrator in AI Settings.
        </div>
      )}

      {/* Admin AI Governance Settings */}
      {role === 'admin' && moderationConfig && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#25A89A]" />
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Administrator AI Control & Sharing Settings
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            {(
              [
                { key: 'allowAiAnalysis', label: 'Allow AI Analysis Globally' },
                { key: 'enableTeacherAiReports', label: 'Enable Teacher AI Reports' },
                { key: 'enableLearnerAiInsights', label: 'Enable Learner AI Assistant' },
                { key: 'enableParentAiReports', label: 'Enable Parent AI Summaries' },
                { key: 'requireAdminApprovalForParentAi', label: 'Require Admin Approval Before Parent Share' },
                { key: 'enableAiChatModeration', label: 'Enable AI-Assisted Chat Moderation' },
              ] as const
            ).map((toggle) => (
              <label
                key={toggle.key}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer"
              >
                <span className="text-xs font-medium text-[#26334A]">{toggle.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(moderationConfig[toggle.key])}
                  onChange={(e) => void onUpdateConfig({ [toggle.key]: e.target.checked })}
                  className="accent-[#2457A6] w-4 h-4"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Teacher & Admin Performance Analysis */}
      {isStaff && aiEnabledGlobally && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Cohort Analysis */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Cohort Insights Overview
            </h2>
            <p className="text-xs text-slate-600">
              Analyse all recorded subject averages, pending submissions, and learners needing extra support.
            </p>
            <button
              type="button"
              onClick={() => void runCohortAnalysis()}
              disabled={cohortAnalyzing}
              className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
            >
              {cohortAnalyzing ? 'Analysing Database Metrics...' : 'Generate Cohort AI Insights'}
            </button>

            {cohortResult && (
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <p className="text-sm font-semibold text-[#26334A]">{cohortResult.headline}</p>
                <div className="space-y-2">
                  {cohortResult.insights.map((ins, i) => (
                    <div key={i} className="bg-[#F6F8FC] rounded-xl p-3">
                      <p className="text-xs font-semibold text-[#2457A6]">{ins.title}</p>
                      <p className="text-xs text-slate-600 mt-0.5">{ins.detail}</p>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-500 mb-1">Recommended Next Steps</p>
                  <ul className="list-disc pl-4 text-xs text-slate-600 space-y-1">
                    {cohortResult.suggestedActions.map((act, i) => (
                      <li key={i}>{act}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Individual Learner Report Generator */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Individual Learner Performance Analysis
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={selectedLearnerId}
                onChange={(e) => setSelectedLearnerId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {learners.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.fullName} ({l.grade})
                  </option>
                ))}
              </select>
              <select
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void runIndividualAnalysis()}
                disabled={analyzing}
                className="px-4 py-2 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] disabled:opacity-60 cursor-pointer"
              >
                {analyzing ? 'Analysing...' : 'Analyse Learner'}
              </button>
            </div>

            <div className="border-t border-slate-100 pt-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-500">
                Generated Performance Reports ({aiReports.length})
              </h3>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {aiReports.map((rep) => (
                  <div key={rep.id} className="border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#26334A]">
                          {rep.targetName} · {subjects.find((s) => s.id === rep.subjectId)?.name || 'General'}
                        </p>
                        <p className="text-xs font-medium text-[#2457A6]">{rep.statusLabel}</p>
                      </div>
                      {role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => void onApproveAiReport(rep.id, !rep.approvedForParent)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                            rep.approvedForParent
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{rep.approvedForParent ? 'Shared with Parent' : 'Approve for Parent'}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {rep.approvedForParent ? 'Approved for Parent' : 'Pending Admin Approval'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{rep.summary}</p>
                    <ul className="list-disc pl-4 text-xs text-slate-600 space-y-0.5">
                      {rep.recommendations.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Parent View of Approved Reports */}
      {role === 'parent' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Approved Child Progress Reports
          </h2>
          {aiReports.filter((r) => r.approvedForParent).length === 0 ? (
            <p className="text-sm text-slate-500">
              No parent-approved AI progress summaries have been published yet.
            </p>
          ) : (
            aiReports
              .filter((r) => r.approvedForParent)
              .map((rep) => (
                <div key={rep.id} className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-sm font-semibold text-[#26334A]">
                    {rep.targetName} — {rep.statusLabel}
                  </p>
                  <p className="text-sm text-slate-600">{rep.summary}</p>
                  <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1">
                    {rep.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </div>
              ))
          )}
        </div>
      )}

      {/* Learner Guided AI Study Assistant */}
      {(role === 'learner' || isStaff) && aiEnabledGlobally && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#25A89A]" />
              <div>
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Ithuteng Guided Study Assistant
                </h2>
                <p className="text-xs text-slate-500">
                  CAPS-aligned for {profile.grade || 'your grade'} ({getPhaseForGrade(profile.grade)}) · concept explanations & practice.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={tutorSubject}
                onChange={(e) => setTutorSubject(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
              >
                {tutorSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={tutorMode}
                onChange={(e) =>
                  setTutorMode(e.target.value as 'explain' | 'practice' | 'review_mistake')
                }
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
              >
                <option value="explain">Explain a Concept</option>
                <option value="practice">Practice Questions</option>
                <option value="review_mistake">Explain a Mistake</option>
              </select>
            </div>
          </div>

          <div className="bg-[#F6F8FC] rounded-xl p-4 min-h-[160px] max-h-80 overflow-y-auto space-y-3">
            {tutorHistory.length === 0 ? (
              <p className="text-xs text-slate-500">
                Example: “Can you walk me through how to factorise x² - 7x + 12 step by step?”
              </p>
            ) : (
              tutorHistory.map((msg, i) => (
                <div
                  key={i}
                  className={`p-3 rounded-xl text-sm whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-[#2457A6] text-white ml-8'
                      : 'bg-white border border-slate-200 text-[#26334A] mr-8'
                  }`}
                >
                  {msg.text}
                </div>
              ))
            )}
          </div>

          <form onSubmit={askTutor} className="flex gap-2">
            <input
              type="text"
              value={tutorQuestion}
              onChange={(e) => setTutorQuestion(e.target.value)}
              placeholder="Ask your study question here..."
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:outline-none focus:border-[#2457A6]"
            />
            <button
              type="submit"
              disabled={tutorLoading}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{tutorLoading ? 'Thinking...' : 'Ask'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
