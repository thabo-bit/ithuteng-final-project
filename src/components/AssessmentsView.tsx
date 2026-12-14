import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardCheck,
  Plus,
  Sparkles,
  Clock,
  CheckCircle2,
  Send,
  AlertCircle,
  Edit3,
  Trash2,
  Maximize2,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import type {
  AnswerEntry,
  Assessment,
  AssessmentQuestion,
  DirectoryMember,
  QuestionType,
  Subject,
  Submission,
  UserProfile,
} from '../types/lms';
import { authFetch } from '../lib/firebase';
import { GRADE_LEVELS, getPhaseForGrade } from '../data/capsCurriculum';

interface AssessmentsViewProps {
  profile: UserProfile;
  subjects: Subject[];
  directory?: DirectoryMember[];
  assessments: Assessment[];
  submissions: Submission[];
  onCreateAssessment: (payload: Omit<Assessment, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateAssessment: (id: string, updates: Partial<Assessment>) => Promise<void>;
  onPublishAssessment: (id: string) => Promise<void>;
  onSubmitAttempt: (
    assessment: Assessment,
    answers: AnswerEntry[],
    autoScore: number,
    percentage: number,
    fullscreenExitCount?: number
  ) => Promise<void>;
  onMarkSubmission: (
    submission: Submission,
    finalScore: number,
    feedback: string
  ) => Promise<void>;
}

const DEFAULT_QUESTION: AssessmentQuestion = {
  id: 'q1',
  type: 'multiple_choice',
  prompt: '',
  options: ['', '', '', ''],
  correctAnswer: '',
  marks: 5,
  explanation: '',
};

function formatDateTimeDisplay(val?: string): string {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function parseJsonResponse<T = Record<string, unknown>>(resp: Response): Promise<T> {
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

export function AssessmentsView(props: AssessmentsViewProps) {
  const {
    profile,
    subjects,
    directory = [],
    assessments,
    submissions,
    onCreateAssessment,
    onUpdateAssessment,
    onPublishAssessment,
    onSubmitAttempt,
    onMarkSubmission,
  } = props;

  const isStaff = profile.role === 'admin' || profile.role === 'teacher';
  const isParent = profile.role === 'parent';

  const myDir = React.useMemo(
    () =>
      directory.find(
        (d) =>
          d.authUid === profile.uid ||
          d.id === profile.uid ||
          (profile.email && d.email?.toLowerCase() === profile.email.toLowerCase())
      ) ?? null,
    [directory, profile.uid, profile.email]
  );

  const parentChildren = React.useMemo(() => {
    if (!isParent) return [] as DirectoryMember[];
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
  }, [isParent, directory, profile.uid, profile.linkedChildUids, myDir]);

  const [selectedChildId, setSelectedChildId] = useState('');
  const activeChild =
    parentChildren.find((c) => c.id === selectedChildId) ?? parentChildren[0] ?? null;

  const [tab, setTab] = useState<'available' | 'drafts' | 'marking' | 'results'>('available');

  // Manual & AI Creation / Editing State
  const [showCreator, setShowCreator] = useState(false);
  const [editingAssessmentId, setEditingAssessmentId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<Assessment['status']>('published');
  const [title, setTitle] = useState('');
  const [asmtType, setAsmtType] = useState<Assessment['type']>('quiz');
  const [grade, setGrade] = useState(
    profile.role === 'learner' && profile.grade ? profile.grade : 'Grade 11'
  );
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || 'subj-math');
  const [topic, setTopic] = useState('');
  const [instructions, setInstructions] = useState('Read each question carefully before submitting.');
  const [timeLimit, setTimeLimit] = useState(20);
  const [passMark, setPassMark] = useState(10);
  const [openDate, setOpenDate] = useState('');
  const [closeDate, setCloseDate] = useState('');
  const [dueDate, setDueDate] = useState('2026-12-24');
  const [allowRetry, setAllowRetry] = useState(true);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([{ ...DEFAULT_QUESTION }]);
  const [savingAssessment, setSavingAssessment] = useState(false);

  // AI Draft Generator State
  const [showAiGen, setShowAiGen] = useState(false);
  const [aiTopic, setAiTopic] = useState('Quadratic Equations');
  const [aiDifficulty, setAiDifficulty] = useState('Intermediate');
  const [aiCount, setAiCount] = useState(5);
  const [aiMarks, setAiMarks] = useState(25);
  const [aiMinutes, setAiMinutes] = useState(25);
  const [aiDescription, setAiDescription] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Active Exam Runner & Fullscreen Proctoring State
  const [pendingExam, setPendingExam] = useState<Assessment | null>(null);
  const [takingAssessment, setTakingAssessment] = useState<Assessment | null>(null);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [fullscreenExitCount, setFullscreenExitCount] = useState(0);
  const [proctorWarningOpen, setProctorWarningOpen] = useState(false);
  const autoSubmittingRef = useRef(false);
  const lastViolationAtRef = useRef(0);

  // Marking Modal State
  const [markingSub, setMarkingSub] = useState<Submission | null>(null);
  const [markScore, setMarkScore] = useState(0);
  const [markFeedback, setMarkFeedback] = useState('');
  const [markError, setMarkError] = useState<string | null>(null);
  const [savingMark, setSavingMark] = useState(false);
  const finishRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    if (subjects.length > 0 && !subjects.some((s) => s.id === subjectId)) {
      setSubjectId(subjects[0].id);
    }
  }, [subjects, subjectId]);

  useEffect(() => {
    if (!takingAssessment || secondsLeft === null) return;
    if (secondsLeft <= 0) return;
    const t = setInterval(() => setSecondsLeft((s) => (s !== null && s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [takingAssessment, secondsLeft]);

  const resetCreatorForm = () => {
    setEditingAssessmentId(null);
    setEditingStatus('published');
    setTitle('');
    setAsmtType('quiz');
    setGrade(profile.role === 'learner' && profile.grade ? profile.grade : 'Grade 11');
    setSubjectId(subjects[0]?.id || 'subj-math');
    setTopic('');
    setInstructions('Read each question carefully before submitting.');
    setTimeLimit(20);
    setPassMark(10);
    setOpenDate('');
    setCloseDate('');
    setDueDate('2026-12-24');
    setAllowRetry(true);
    setQuestions([{ ...DEFAULT_QUESTION, options: ['', '', '', ''] }]);
  };

  const startEditingAssessment = (a: Assessment) => {
    setEditingAssessmentId(a.id);
    setEditingStatus(a.status);
    setTitle(a.title);
    setAsmtType(a.type);
    setGrade(a.grade || 'Grade 11');
    setSubjectId(a.subjectId || subjects[0]?.id || 'subj-math');
    setTopic(a.topic || '');
    setInstructions(a.instructions || 'Read each question carefully before submitting.');
    setTimeLimit(a.timeLimitMinutes ?? 20);
    setPassMark(a.passMark ?? 10);
    setOpenDate(a.openDate || '');
    setCloseDate(a.closeDate || '');
    setDueDate(a.dueDate || '2026-12-24');
    setAllowRetry(a.allowRetry !== false);
    const clonedQuestions: AssessmentQuestion[] =
      a.questions && a.questions.length > 0
        ? a.questions.map((q, idx) => ({
            ...q,
            id: q.id || `q${idx + 1}`,
            options:
              q.type === 'multiple_choice'
                ? q.options && q.options.length >= 2
                  ? [...q.options]
                  : ['', '', '', '']
                : q.type === 'true_false'
                ? ['True', 'False']
                : [],
            correctAnswer: q.correctAnswer || '',
            marks: Number(q.marks) || 5,
          }))
        : [{ ...DEFAULT_QUESTION, options: ['', '', '', ''] }];
    setQuestions(clonedQuestions);
    setShowAiGen(false);
    setShowCreator(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const beginExamSession = (a: Assessment, requireFullscreen: boolean) => {
    if (requireFullscreen) {
      try {
        void document.documentElement.requestFullscreen?.().catch(() => undefined);
      } catch {
        // Ignore fullscreen rejection on unsupported embedded browsers
      }
    }
    autoSubmittingRef.current = false;
    lastViolationAtRef.current = Date.now();
    setPendingExam(null);
    setTakingAssessment(a);
    setCurrentQIdx(0);
    setResponses({});
    setConfirmSubmit(false);
    setFullscreenExitCount(0);
    setProctorWarningOpen(false);
    setSecondsLeft(a.timeLimitMinutes && a.timeLimitMinutes > 0 ? a.timeLimitMinutes * 60 : null);
  };

  const exitExamFullscreen = () => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined);
      }
    } catch {
      // Ignore exit fullscreen error
    }
  };

  const handleFinishAssessment = async () => {
    if (!takingAssessment) return;
    const snapshotAssessment = takingAssessment;
    const snapshotResponses = { ...responses };
    const snapshotExits = fullscreenExitCount;
    let autoScore = 0;
    const answers: AnswerEntry[] = snapshotAssessment.questions.map((q) => {
      const resp = (snapshotResponses[q.id] ?? '').trim();
      let awarded = 0;
      if (
        (q.type === 'multiple_choice' || q.type === 'true_false' || q.type === 'fill_blank') &&
        q.correctAnswer &&
        resp.toLowerCase() === q.correctAnswer.trim().toLowerCase()
      ) {
        awarded = q.marks;
        autoScore += q.marks;
      }
      return { questionId: q.id, response: resp, marksAwarded: awarded };
    });
    const pct = snapshotAssessment.totalMarks > 0
      ? Math.round((autoScore / snapshotAssessment.totalMarks) * 100)
      : 0;
    exitExamFullscreen();
    setTakingAssessment(null);
    setSecondsLeft(null);
    setConfirmSubmit(false);
    setProctorWarningOpen(false);
    try {
      await onSubmitAttempt(snapshotAssessment, answers, autoScore, pct, snapshotExits);
      setTab('results');
    } finally {
      autoSubmittingRef.current = false;
    }
  };

  finishRef.current = handleFinishAssessment;

  // Auto-submit and close immediately when countdown timer reaches 0
  useEffect(() => {
    if (!takingAssessment || secondsLeft !== 0 || autoSubmittingRef.current) return;
    autoSubmittingRef.current = true;
    void finishRef.current();
  }, [takingAssessment, secondsLeft]);

  // Fullscreen & tab visibility proctoring for learners during active quiz/test
  useEffect(() => {
    if (!takingAssessment || isStaff) return;

    const recordViolation = () => {
      const now = Date.now();
      if (now - lastViolationAtRef.current < 1000) return;
      lastViolationAtRef.current = now;
      setFullscreenExitCount((c) => c + 1);
      setProctorWarningOpen(true);
    };

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        recordViolation();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        recordViolation();
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [takingAssessment, isStaff]);

  const subjectsForSelectedGrade = React.useMemo(() => {
    const active = subjects.filter((s) => s.status !== 'inactive');
    const matched = active.filter(
      (s) => !s.grades?.length || s.grades.includes(grade) || s.phase === getPhaseForGrade(grade)
    );
    return matched.length > 0 ? matched : active;
  }, [subjects, grade]);

  const handleGradeChange = (nextGrade: string) => {
    setGrade(nextGrade);
    const phase = getPhaseForGrade(nextGrade);
    const active = subjects.filter((s) => s.status !== 'inactive');
    const matched = active.filter(
      (s) => !s.grades?.length || s.grades.includes(nextGrade) || s.phase === phase
    );
    if (matched.length > 0 && !matched.some((s) => s.id === subjectId)) {
      setSubjectId(matched[0].id);
      const firstTopic = matched[0].topicsByGrade?.[nextGrade]?.[0] ?? matched[0].learningAreas?.[0];
      if (firstTopic) setAiTopic(firstTopic);
    }
  };

  const handleAiGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);
    try {
      const subj = subjects.find((s) => s.id === subjectId);
      const subjName = subj?.name ?? 'Mathematics';
      const schoolPhase = getPhaseForGrade(grade);
      const curriculumTopics = subj?.topicsByGrade?.[grade] ?? subj?.learningAreas ?? [];
      const resp = await authFetch('/api/gemini/generate-assessment', {
        method: 'POST',
        body: JSON.stringify({
          subjectName: subjName,
          grade,
          schoolPhase,
          topic: aiTopic,
          curriculumTopics,
          difficulty: aiDifficulty,
          questionCount: aiCount,
          totalMarks: aiMarks,
          timeLimitMinutes: Math.max(5, Number(aiMinutes) || 25),
          description: aiDescription.trim(),
          questionTypes: ['multiple_choice', 'true_false', 'short_answer', 'fill_blank'],
        }),
      });
      const data = await parseJsonResponse<{
        error?: string;
        title?: string;
        instructions?: string;
        questions?: AssessmentQuestion[];
      }>(resp);
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to generate AI assessment.');
      }
      const generatedQuestions: AssessmentQuestion[] = (data.questions || []).map(
        (q: AssessmentQuestion, idx: number) => ({
          id: q.id || `aiq-${idx + 1}`,
          type: (q.type as QuestionType) || 'multiple_choice',
          prompt: q.prompt,
          options: q.options || [],
          correctAnswer: q.correctAnswer || '',
          marks: Number(q.marks) || 5,
          explanation: q.explanation || '',
        })
      );
      const total = generatedQuestions.reduce((acc, q) => acc + q.marks, 0);
      await onCreateAssessment({
        title: data.title || `${subjName}: ${aiTopic} (AI Draft)`,
        type: 'quiz',
        subjectId,
        grade,
        schoolPhase,
        topic: aiTopic,
        instructions: data.instructions || 'Review carefully before publishing.',
        totalMarks: total,
        passMark: Math.round(total * 0.5),
        timeLimitMinutes: Math.max(5, Number(aiMinutes) || 25),
        dueDate,
        status: 'draft',
        aiGenerated: true,
        allowRetry: true,
        randomizeQuestions: false,
        questions: generatedQuestions,
        teacherUid: profile.uid,
        teacherName: profile.fullName,
        groupIds: [],
      });
      setAiDescription('');
      setShowAiGen(false);
      setTab('drafts');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const learnerRegisteredIds = React.useMemo(() => {
    if (isParent && activeChild) {
      const ids = new Set<string>(activeChild.subjectIds ?? []);
      if (activeChild.homeLanguageId) ids.add(activeChild.homeLanguageId);
      return ids;
    }
    const ids = new Set<string>(profile.subjectIds ?? []);
    if (profile.homeLanguageId) ids.add(profile.homeLanguageId);
    return ids;
  }, [isParent, activeChild, profile.subjectIds, profile.homeLanguageId]);

  const activeChildIds = React.useMemo(() => {
    if (!isParent || !activeChild) return new Set<string>();
    return new Set<string>(
      [activeChild.id, activeChild.authUid].filter((v): v is string => Boolean(v))
    );
  }, [isParent, activeChild]);

  const publishedList = assessments.filter((a) => {
    if (a.status !== 'published') return false;
    if (isParent) {
      if (!activeChild) return false;
      const hasAssignedSubjects = learnerRegisteredIds.size > 0;
      const matchesSubject = hasAssignedSubjects
        ? learnerRegisteredIds.has(a.subjectId)
        : true;
      const matchesGrade = !activeChild.grade || !a.grade || a.grade === activeChild.grade;
      return matchesSubject && matchesGrade;
    }
    if (profile.role !== 'learner') return true;
    const hasAssignedSubjects =
      Boolean(profile.subjectIds && profile.subjectIds.length > 0) ||
      Boolean(profile.homeLanguageId);
    const matchesSubject = hasAssignedSubjects
      ? learnerRegisteredIds.has(a.subjectId)
      : true;
    const matchesGrade = !profile.grade || !a.grade || a.grade === profile.grade;
    return matchesSubject && matchesGrade;
  });
  const draftList = assessments.filter((a) => a.status === 'draft');
  const visibleSubmissions =
    profile.role === 'learner'
      ? submissions.filter((s) => s.learnerUid === profile.uid)
      : isParent
      ? activeChild
        ? submissions.filter(
            (s) =>
              activeChildIds.has(s.learnerUid) || s.learnerName === activeChild.fullName
          )
        : []
      : submissions;
  const markingList = visibleSubmissions.filter((s) => s.status === 'submitted');

  // Exam Runner View (Learners & Staff only — never accessible to Parents)
  if (takingAssessment && !isParent) {
    const q = takingAssessment.questions[currentQIdx];
    const mins = secondsLeft !== null ? Math.floor(secondsLeft / 60) : null;
    const secs = secondsLeft !== null ? secondsLeft % 60 : null;
    const answeredCount = takingAssessment.questions.filter(
      (item) => (responses[item.id] ?? '').trim().length > 0
    ).length;

    return (
      <div className="max-w-4xl mx-auto space-y-6">
        {!isStaff && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-medium">
              <Maximize2 className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Fullscreen Exam Mode Active — Exiting fullscreen or switching tabs is recorded as cheating.
              </span>
            </div>
            <span className="font-semibold tabular-nums">
              {fullscreenExitCount > 0
                ? `${fullscreenExitCount} fullscreen warning${fullscreenExitCount === 1 ? '' : 's'} recorded`
                : 'Integrity verified'}
            </span>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#25A89A] font-medium">
              {takingAssessment.grade} · {takingAssessment.totalMarks} Total Marks
            </p>
            <h1 className="font-display text-xl font-bold text-[#26334A]">{takingAssessment.title}</h1>
          </div>
          <div className="flex items-center gap-4">
            {mins !== null && secs !== null && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 font-mono text-sm font-semibold tabular-nums">
                <Clock className="w-4 h-4" />
                <span>
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                exitExamFullscreen();
                setTakingAssessment(null);
                setProctorWarningOpen(false);
              }}
              className="text-xs font-medium text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Exit
            </button>
          </div>
        </div>

        {/* Question Progress Navigation */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {takingAssessment.questions.map((item, idx) => {
              const isAnswered = (responses[item.id] ?? '').trim().length > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCurrentQIdx(idx)}
                  className={`w-9 h-9 rounded-xl text-xs font-semibold tabular-nums cursor-pointer ${
                    idx === currentQIdx
                      ? 'bg-[#2457A6] text-white'
                      : isAnswered
                      ? 'bg-[#E8F7F5] text-[#25A89A]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {answeredCount}/{takingAssessment.questions.length} answered
          </span>
        </div>

        {/* Active Question */}
        {q && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Question {currentQIdx + 1} of {takingAssessment.questions.length} ·{' '}
                {q.type.replace('_', ' ')}
              </span>
              <span className="font-semibold text-[#2457A6] tabular-nums">{q.marks} marks</span>
            </div>
            <p className="text-base font-medium text-[#26334A] leading-relaxed">{q.prompt}</p>

            {(q.type === 'multiple_choice' || q.type === 'true_false') && q.options ? (
              <div className="space-y-2.5">
                {q.options.map((opt, optIdx) => (
                  <label
                    key={`${q.id}-${optIdx}`}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      responses[q.id] === opt
                        ? 'border-[#2457A6] bg-[#EBF2FC]'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name={q.id}
                      value={opt}
                      checked={responses[q.id] === opt}
                      onChange={() => setResponses((prev) => ({ ...prev, [q.id]: opt }))}
                      className="accent-[#2457A6]"
                    />
                    <span className="text-sm text-[#26334A]">{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <textarea
                rows={q.type === 'long_answer' ? 5 : 2}
                value={responses[q.id] ?? ''}
                onChange={(e) => setResponses((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder="Type your answer here..."
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:border-[#2457A6]"
              />
            )}

            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={currentQIdx === 0}
                onClick={() => setCurrentQIdx((i) => Math.max(0, i - 1))}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 disabled:opacity-40"
              >
                Previous
              </button>
              {currentQIdx < takingAssessment.questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentQIdx((i) => i + 1)}
                  className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687]"
                >
                  Next Question
                </button>
              ) : !confirmSubmit ? (
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(true)}
                  className="px-5 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82]"
                >
                  Review & Submit
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleFinishAssessment()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Confirm Submission</span>
                </button>
              )}
            </div>
          </div>
        )}
        {/* Cheating Warning Modal if Learner Exits Fullscreen or Switches Tabs */}
        {proctorWarningOpen && !isStaff && (
          <div className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border-2 border-red-300 shadow-xl">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-red-50 text-red-600 shrink-0">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg text-red-700">
                    Fullscreen Exit Warning
                  </h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Exiting fullscreen or switching windows during a quiz/test is regarded as cheating and has been recorded ({fullscreenExitCount} exit{fullscreenExitCount === 1 ? '' : 's'} logged for your teacher).
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      void document.documentElement.requestFullscreen?.().catch(() => undefined);
                    } catch {
                      // ignore
                    }
                    setProctorWarningOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-xs font-semibold hover:bg-[#1D4687] cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4" />
                  <span>Return to Fullscreen</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            {isParent ? "Child's Quizzes, Tests & Marks" : 'Quizzes, Tests & Assignments'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {isParent
              ? activeChild
                ? `Monitoring quizzes for ${activeChild.fullName} (${activeChild.grade}). Parents can view quiz status and remind learners, while learners take quizzes on their own portal.`
                : 'Your parent account does not have a linked learner yet. Ask the Administrator to link your child in People & Groups.'
              : 'Complete assessments, review automatic marks, or draft CAPS-aligned quizzes with Gemini AI.'}
          </p>
        </div>

        {isParent && parentChildren.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            {parentChildren.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => setSelectedChildId(child.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  activeChild?.id === child.id
                    ? 'bg-white text-[#2457A6] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {child.fullName} ({child.grade})
              </button>
            ))}
          </div>
        )}

        {isStaff && (
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => {
                setShowAiGen((v) => !v);
                setShowCreator(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>AI Draft Generator</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (showCreator && !editingAssessmentId) {
                  setShowCreator(false);
                } else {
                  resetCreatorForm();
                  setShowCreator(true);
                }
                setShowAiGen(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Assessment</span>
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-200/70 p-1 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setTab('available')}
          className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
            tab === 'available' ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
          }`}
        >
          {isParent ? `Quizzes for Child (${publishedList.length})` : `Published (${publishedList.length})`}
        </button>
        {isStaff && (
          <>
            <button
              type="button"
              onClick={() => setTab('drafts')}
              className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                tab === 'drafts' ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
              }`}
            >
              Drafts & AI Review ({draftList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('marking')}
              className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                tab === 'marking' ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
              }`}
            >
              Marking Queue ({markingList.length})
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setTab('results')}
          className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
            tab === 'results' ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
          }`}
        >
          {isParent ? `Child Results & Marks (${visibleSubmissions.length})` : `Results & Feedback (${visibleSubmissions.length})`}
        </button>
      </div>

      {/* Gemini AI Draft Generator Form */}
      {showAiGen && isStaff && (
        <form onSubmit={handleAiGenerate} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#25A89A]" />
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Generate Draft Assessment with Gemini AI
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            All AI-generated assessments are saved as Drafts first so you can review, edit, and approve before learners see them.
          </p>
          {aiError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{aiError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="ai-grade" className="block text-[11px] font-medium text-slate-500 mb-1">
                Grade
              </label>
              <select
                id="ai-grade"
                value={grade}
                onChange={(e) => handleGradeChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g} ({getPhaseForGrade(g)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-subject" className="block text-[11px] font-medium text-slate-500 mb-1">
                Subject
              </label>
              <select
                id="ai-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {subjectsForSelectedGrade.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-topic" className="block text-[11px] font-medium text-slate-500 mb-1">
                Topic
              </label>
              <input
                id="ai-topic"
                type="text"
                required
                placeholder="Topic (e.g. Fractions)"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ai-difficulty" className="block text-[11px] font-medium text-slate-500 mb-1">
                Difficulty
              </label>
              <select
                id="ai-difficulty"
                value={aiDifficulty}
                onChange={(e) => setAiDifficulty(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="Foundation">Foundation</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Exam Challenge">Exam Challenge</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="ai-questions-count" className="block text-[11px] font-medium text-slate-500 mb-1">
                Number of Questions
              </label>
              <input
                id="ai-questions-count"
                type="number"
                min={2}
                max={12}
                value={aiCount}
                onChange={(e) => setAiCount(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ai-total-marks" className="block text-[11px] font-medium text-slate-500 mb-1">
                Total Marks
              </label>
              <input
                id="ai-total-marks"
                type="number"
                min={5}
                max={100}
                value={aiMarks}
                onChange={(e) => setAiMarks(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ai-time-limit" className="block text-[11px] font-medium text-slate-500 mb-1">
                Time Limit (Minutes)
              </label>
              <input
                id="ai-time-limit"
                type="number"
                min={5}
                max={180}
                value={aiMinutes}
                onChange={(e) => setAiMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ai-due-date" className="block text-[11px] font-medium text-slate-500 mb-1">
                Due Date
              </label>
              <input
                id="ai-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              />
            </div>
          </div>
          <div>
            <label htmlFor="ai-description" className="block text-[11px] font-medium text-slate-500 mb-1">
              Description / Instructions for AI to Follow (Optional)
            </label>
            <textarea
              id="ai-description"
              rows={3}
              value={aiDescription}
              onChange={(e) => setAiDescription(e.target.value)}
              placeholder="Describe specific focus areas, question style, cognitive level, or rules for the AI to follow (e.g. Focus on completing the square, include 2 real-world Lawley/SA word problems, no calculator required)..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm leading-relaxed focus:outline-none focus:border-[#25A89A]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAiGen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={aiLoading}
              className="px-5 py-2.5 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] disabled:opacity-60"
            >
              {aiLoading ? 'Generating Draft...' : 'Generate Draft Assessment'}
            </button>
          </div>
        </form>
      )}

      {/* Manual Assessment Creator & Editor */}
      {showCreator && isStaff && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim() || savingAssessment) return;
            setSavingAssessment(true);
            try {
              const sanitizedQuestions = questions.map((q, idx) => ({
                ...q,
                id: q.id || `q${idx + 1}`,
                options:
                  q.type === 'multiple_choice'
                    ? (q.options || ['', '']).map((o) => o.trim()).filter(Boolean)
                    : q.type === 'true_false'
                    ? ['True', 'False']
                    : [],
                marks: Number(q.marks) || 5,
              }));
              const totalMarks = sanitizedQuestions.reduce((acc, q) => acc + q.marks, 0);
              const payload = {
                title: title.trim(),
                type: asmtType,
                subjectId,
                grade,
                schoolPhase: getPhaseForGrade(grade),
                topic: topic.trim() || 'Term Assessment',
                instructions,
                totalMarks,
                passMark,
                timeLimitMinutes: timeLimit,
                openDate: openDate || undefined,
                closeDate: closeDate || undefined,
                dueDate,
                status: editingAssessmentId ? editingStatus : ('published' as const),
                aiGenerated: false,
                allowRetry,
                randomizeQuestions: false,
                questions: sanitizedQuestions,
                teacherUid: profile.uid,
                teacherName: profile.fullName,
                groupIds: [],
              };
              if (editingAssessmentId) {
                await onUpdateAssessment(editingAssessmentId, payload);
              } else {
                await onCreateAssessment(payload);
              }
              resetCreatorForm();
              setShowCreator(false);
            } finally {
              setSavingAssessment(false);
            }
          }}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                {editingAssessmentId ? 'Edit Published / Draft Assessment' : 'Create New Assessment'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure schedule dates, time limit, learner retry rules, and question types below.
              </p>
            </div>
            {editingAssessmentId && (
              <span className="px-2.5 py-1 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium capitalize">
                Editing · {editingStatus}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="manual-title" className="block text-[11px] font-medium text-slate-500 mb-1">
                Assessment Title
              </label>
              <input
                id="manual-title"
                type="text"
                required
                placeholder="e.g. Term 1 Algebra Test"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="manual-type" className="block text-[11px] font-medium text-slate-500 mb-1">
                Assessment Type
              </label>
              <select
                id="manual-type"
                value={asmtType}
                onChange={(e) => setAsmtType(e.target.value as Assessment['type'])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="quiz">Quiz</option>
                <option value="test">Formal Test</option>
                <option value="assignment">Assignment</option>
                <option value="revision">Revision Exercise</option>
              </select>
            </div>
            <div>
              <label htmlFor="manual-grade" className="block text-[11px] font-medium text-slate-500 mb-1">
                Grade
              </label>
              <select
                id="manual-grade"
                value={grade}
                onChange={(e) => handleGradeChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g} ({getPhaseForGrade(g)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="manual-subject" className="block text-[11px] font-medium text-slate-500 mb-1">
                Subject
              </label>
              <select
                id="manual-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {subjectsForSelectedGrade.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Topic</label>
              <input
                type="text"
                placeholder="Topic (e.g. Quadratic Equations)"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Timer (minutes)
              </label>
              <input
                type="number"
                min={1}
                value={timeLimit}
                onChange={(e) => setTimeLimit(Number(e.target.value))}
                placeholder="Time limit (mins)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Pass mark</label>
              <input
                type="number"
                min={1}
                value={passMark}
                onChange={(e) => setPassMark(Number(e.target.value))}
                placeholder="Pass mark"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Due date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Opening Date &amp; Time (Optional)
              </label>
              <input
                type="datetime-local"
                value={openDate}
                onChange={(e) => setOpenDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Closing Date &amp; Time (Extendable Anytime)
              </label>
              <input
                type="datetime-local"
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="manual-instructions" className="block text-[11px] font-medium text-slate-500 mb-1">
              Instructions for Learners
            </label>
            <input
              id="manual-instructions"
              type="text"
              placeholder="e.g. Complete in fullscreen without external notes"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          {/* Questions Builder */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            {questions.map((q, idx) => (
              <div key={`${q.id}-${idx}`} className="bg-[#F6F8FC] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2457A6]">Question {idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <select
                      value={q.type}
                      onChange={(e) => {
                        const nextType = e.target.value as QuestionType;
                        const next = [...questions];
                        const nextOptions =
                          nextType === 'multiple_choice'
                            ? q.options && q.options.length >= 2
                              ? [...q.options]
                              : ['', '', '', '']
                            : nextType === 'true_false'
                            ? ['True', 'False']
                            : [];
                        const nextCorrect =
                          nextType === 'true_false'
                            ? q.correctAnswer === 'False'
                              ? 'False'
                              : 'True'
                            : nextType === 'multiple_choice'
                            ? nextOptions.includes(q.correctAnswer || '')
                              ? q.correctAnswer || ''
                              : ''
                            : q.correctAnswer || '';
                        next[idx] = {
                          ...q,
                          type: nextType,
                          options: nextOptions,
                          correctAnswer: nextCorrect,
                        };
                        setQuestions(next);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="multiple_choice">Multiple Choice</option>
                      <option value="true_false">True / False</option>
                      <option value="fill_blank">Fill in the Blank</option>
                      <option value="short_answer">Short Answer</option>
                      <option value="long_answer">Long Answer</option>
                      <option value="math">Mathematical Problem</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={q.marks}
                      onChange={(e) => {
                        const next = [...questions];
                        next[idx] = { ...q, marks: Number(e.target.value) };
                        setQuestions(next);
                      }}
                      aria-label={`Marks for question ${idx + 1}`}
                      className="w-16 rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                    />
                    <button
                      type="button"
                      disabled={questions.length <= 1}
                      onClick={() =>
                        setQuestions((prev) => prev.filter((_, qIdx) => qIdx !== idx))
                      }
                      title="Delete question"
                      aria-label={`Delete question ${idx + 1}`}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  required
                  placeholder="Enter question prompt (e.g. Solve for x: 2x + 4 = 12)"
                  value={q.prompt}
                  onChange={(e) => {
                    const next = [...questions];
                    next[idx] = { ...q, prompt: e.target.value };
                    setQuestions(next);
                  }}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
                />

                {q.type === 'multiple_choice' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(q.options && q.options.length > 0 ? q.options : ['', '', '', '']).map(
                        (opt, oIdx) => {
                          const optsList =
                            q.options && q.options.length > 0 ? q.options : ['', '', '', ''];
                          const isCorrect =
                            Boolean(opt.trim()) && q.correctAnswer === opt;
                          return (
                            <div
                              key={oIdx}
                              className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1"
                            >
                              <input
                                type="radio"
                                name={`correct-${q.id}-${idx}`}
                                checked={isCorrect}
                                disabled={!opt.trim()}
                                onChange={() => {
                                  const next = [...questions];
                                  next[idx] = { ...q, correctAnswer: opt };
                                  setQuestions(next);
                                }}
                                title="Mark as correct option"
                                className="accent-[#25A89A] shrink-0 cursor-pointer"
                              />
                              <input
                                type="text"
                                placeholder={`Option ${oIdx + 1} (e.g. ${String.fromCharCode(
                                  65 + oIdx
                                )})`}
                                value={opt}
                                onChange={(e) => {
                                  const nextOpts = [...optsList];
                                  const oldVal = nextOpts[oIdx];
                                  nextOpts[oIdx] = e.target.value;
                                  const next = [...questions];
                                  next[idx] = {
                                    ...q,
                                    options: nextOpts,
                                    correctAnswer:
                                      q.correctAnswer === oldVal
                                        ? e.target.value
                                        : q.correctAnswer,
                                  };
                                  setQuestions(next);
                                }}
                                className="flex-1 text-xs py-1 focus:outline-none min-w-0"
                              />
                              {optsList.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const removed = optsList[oIdx];
                                    const nextOpts = optsList.filter((_, k) => k !== oIdx);
                                    const next = [...questions];
                                    next[idx] = {
                                      ...q,
                                      options: nextOpts,
                                      correctAnswer:
                                        q.correctAnswer === removed ? '' : q.correctAnswer,
                                    };
                                    setQuestions(next);
                                  }}
                                  aria-label={`Remove option ${oIdx + 1}`}
                                  className="text-slate-400 hover:text-red-600 px-1 text-xs cursor-pointer"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          );
                        }
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Select the radio circle beside the correct answer option.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const base =
                            q.options && q.options.length > 0 ? q.options : ['', '', '', ''];
                          const next = [...questions];
                          next[idx] = { ...q, options: [...base, ''] };
                          setQuestions(next);
                        }}
                        className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                      >
                        + Add Option
                      </button>
                    </div>
                  </div>
                )}

                {q.type === 'true_false' && (
                  <div className="flex items-center gap-4 text-xs text-[#26334A]">
                    <span className="font-medium text-slate-600">Correct Answer:</span>
                    {['True', 'False'].map((tf) => (
                      <label key={tf} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name={`tf-${q.id}-${idx}`}
                          checked={q.correctAnswer === tf}
                          onChange={() => {
                            const next = [...questions];
                            next[idx] = { ...q, options: ['True', 'False'], correctAnswer: tf };
                            setQuestions(next);
                          }}
                          className="accent-[#25A89A]"
                        />
                        <span>{tf}</span>
                      </label>
                    ))}
                  </div>
                )}

                {q.type !== 'multiple_choice' && q.type !== 'true_false' && (
                  <input
                    type="text"
                    placeholder="Expected answer / marking key (e.g. x = 4)"
                    value={q.correctAnswer || ''}
                    onChange={(e) => {
                      const next = [...questions];
                      next[idx] = { ...q, correctAnswer: e.target.value };
                      setQuestions(next);
                    }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  />
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setQuestions((prev) => [
                  ...prev,
                  {
                    id: `q${Date.now()}-${prev.length + 1}`,
                    type: 'multiple_choice',
                    prompt: '',
                    options: ['', '', '', ''],
                    correctAnswer: '',
                    marks: 5,
                  },
                ])
              }
              className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
            >
              + Add Another Question
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={allowRetry}
                onChange={(e) => setAllowRetry(e.target.checked)}
                className="accent-[#2457A6]"
              />
              Allow learner retries (uncheck to lock after 1 submission)
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  resetCreatorForm();
                  setShowCreator(false);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAssessment}
                className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
              >
                {savingAssessment
                  ? 'Saving...'
                  : editingAssessmentId
                  ? 'Save Changes'
                  : 'Publish Assessment'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tab Content */}
      {tab === 'available' && (
        publishedList.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            {isParent && !activeChild
              ? 'No learner is linked to your parent profile yet.'
              : 'No published quizzes or assessments found for this grade and subject list.'}
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {publishedList.map((a) => {
            const subj = subjects.find((s) => s.id === a.subjectId);
            const myAttempts = isParent
              ? visibleSubmissions.filter((s) => s.assessmentId === a.id)
              : submissions.filter(
                  (s) =>
                    s.assessmentId === a.id &&
                    (s.learnerUid === profile.uid || s.learnerName === profile.fullName)
                );
            const latestChildAttempt = myAttempts[myAttempts.length - 1];
            const now = new Date();
            const openAt = a.openDate ? new Date(a.openDate) : null;
            const closeAt = a.closeDate ? new Date(a.closeDate) : null;
            const isBeforeOpen = Boolean(openAt && !Number.isNaN(openAt.getTime()) && now < openAt);
            const isPastClose = Boolean(closeAt && !Number.isNaN(closeAt.getTime()) && now > closeAt);
            const retryBlocked = !isStaff && !isParent && myAttempts.length > 0 && a.allowRetry === false;
            const learnerDisabled = isBeforeOpen || isPastClose || retryBlocked;

            let learnerButtonText = myAttempts.length > 0 ? 'Retake Assessment' : 'Start Assessment';
            if (isBeforeOpen) learnerButtonText = 'Not Open Yet';
            else if (isPastClose) learnerButtonText = 'Closed';
            else if (retryBlocked) learnerButtonText = 'Submitted · Retries Locked';

            return (
              <div key={a.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {subj?.name ?? 'Subject'} · {a.grade} · {a.type.toUpperCase()} · {a.questions.length} questions
                  </p>
                  <h3 className="font-display font-semibold text-base text-[#26334A] mt-1">{a.title}</h3>
                  <p className="text-xs text-slate-600 mt-1">{a.instructions}</p>
                  <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    {a.timeLimitMinutes ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#2457A6]" />
                        {a.timeLimitMinutes} mins
                      </span>
                    ) : null}
                    {a.openDate && <span>Opens: {formatDateTimeDisplay(a.openDate)}</span>}
                    {a.closeDate && <span>Closes: {formatDateTimeDisplay(a.closeDate)}</span>}
                    {!isParent && (
                      <span>
                        Retries: {a.allowRetry === false ? 'Locked (1 attempt)' : 'Allowed'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <span className="text-xs font-medium text-slate-600 tabular-nums">
                    {a.totalMarks} marks · Due {a.dueDate || 'Open'}
                  </span>
                  {isStaff ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEditingAssessment(a)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Quiz</span>
                      </button>
                    </div>
                  ) : isParent ? (
                    latestChildAttempt ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 tabular-nums">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Completed: {latestChildAttempt.finalScore ?? latestChildAttempt.autoScore ?? 0}/
                          {a.totalMarks} ({latestChildAttempt.percentage ?? 0}%)
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Please remind {activeChild?.fullName || 'your child'} to do this quiz
                        </span>
                      </span>
                    )
                  ) : retryBlocked ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Submitted</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={learnerDisabled}
                      onClick={() => setPendingExam(a)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium ${
                        learnerDisabled
                          ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                          : 'bg-[#2457A6] text-white hover:bg-[#1D4687] cursor-pointer'
                      }`}
                    >
                      {isPastClose && <Lock className="w-3.5 h-3.5" />}
                      <span>{learnerButtonText}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        )
      )}

      {tab === 'drafts' && isStaff && (
        <div className="space-y-3">
          {draftList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              No assessment drafts awaiting review. Use “AI Draft Generator” to create one.
            </div>
          ) : (
            draftList.map((a) => (
              <div key={a.id} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#25A89A]">
                      {a.aiGenerated ? 'Gemini AI Draft · Pending Teacher Approval' : 'Teacher Draft'} · {a.grade}
                    </p>
                    <h3 className="font-display font-semibold text-base text-[#26334A]">{a.title}</h3>
                    <p className="text-xs text-slate-500">
                      {a.questions.length} questions · {a.totalMarks} total marks
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEditingAssessment(a)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-[#26334A] hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Draft</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onPublishAssessment(a.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve &amp; Publish</span>
                    </button>
                  </div>
                </div>
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  {a.questions.slice(0, 3).map((q, idx) => (
                    <p key={q.id} className="text-xs text-slate-600">
                      <span className="font-semibold">{idx + 1}.</span> {q.prompt} ({q.marks}m)
                    </p>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'marking' && isStaff && (
        <div className="space-y-3">
          {markingList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              No submissions awaiting manual marking.
            </div>
          ) : (
            markingList.map((sub) => (
              <div key={sub.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#26334A]">{sub.learnerName}</p>
                    {(sub.integrityFlagged || (sub.fullscreenExitCount ?? 0) > 0) && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-red-700 text-[11px] font-medium">
                        <ShieldAlert className="w-3 h-3" />
                        Fullscreen exits: {sub.fullscreenExitCount ?? 1}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {sub.assessmentTitle} · Auto-marked: {sub.autoScore ?? 0}/{sub.totalMarks}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMarkingSub(sub);
                    setMarkScore(sub.autoScore ?? 0);
                    setMarkFeedback(sub.teacherFeedback ?? '');
                    setMarkError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Mark &amp; Give Feedback</span>
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'results' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Learner</th>
                  <th className="py-3 px-4 font-medium">Assessment</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Score</th>
                  <th className="py-3 px-4 font-medium">Teacher Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleSubmissions.map((sub) => (
                  <tr key={sub.id}>
                    <td className="py-3 px-4 font-medium text-[#26334A]">
                      <div>{sub.learnerName}</div>
                      {isStaff && (sub.integrityFlagged || (sub.fullscreenExitCount ?? 0) > 0) && (
                        <span className="inline-flex items-center gap-1 mt-0.5 text-[11px] text-red-700 font-medium">
                          <ShieldAlert className="w-3 h-3" />
                          Fullscreen exits: {sub.fullscreenExitCount ?? 1}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{sub.assessmentTitle}</td>
                    <td className="py-3 px-4 capitalize text-xs text-slate-600">{sub.status}</td>
                    <td className="py-3 px-4 text-right font-semibold text-[#2457A6] tabular-nums">
                      {sub.finalScore ?? sub.autoScore ?? 0}/{sub.totalMarks} ({sub.percentage ?? 0}%)
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {sub.teacherFeedback || 'Awaiting review'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pre-Exam Fullscreen Proctoring Notice Modal (Learners & Staff only) */}
      {pendingExam && !isParent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 shrink-0">
                <Maximize2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-[#26334A]">
                  Fullscreen Assessment Rules
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  You are about to start <strong>{pendingExam.title}</strong>. This assessment runs in mandatory fullscreen mode
                  {pendingExam.timeLimitMinutes ? ` with a ${pendingExam.timeLimitMinutes}-minute timer` : ''}.
                </p>
              </div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Integrity Warning:</p>
              <p>
                Exiting fullscreen mode or switching away from this tab during the assessment is regarded as cheating and will be flagged for your teacher.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingExam(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => beginExamSession(pendingExam, true)}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-semibold hover:bg-[#1D4687] cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Enter Fullscreen &amp; Start</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Marking Modal */}
      {markingSub && (() => {
        const linkedAssessment = assessments.find((a) => a.id === markingSub.assessmentId);
        const invalidScore =
          Number.isNaN(markScore) || markScore < 0 || markScore > markingSub.totalMarks;
        const liveValidationMsg = Number.isNaN(markScore)
          ? 'Please enter a valid numerical score.'
          : markScore < 0
          ? 'Score cannot be negative (minimum is 0).'
          : markScore > markingSub.totalMarks
          ? `Marks cannot exceed ${markingSub.totalMarks} for this assessment.`
          : null;

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] flex flex-col">
              <div>
                <h2 className="font-display font-bold text-lg text-[#26334A]">
                  Mark Submission — {markingSub.learnerName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {markingSub.assessmentTitle} · Max Score: {markingSub.totalMarks}
                </p>
              </div>

              <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-3.5 overflow-y-auto space-y-3 text-xs flex-1 min-h-0">
                {markingSub.answers.map((ans, idx) => {
                  const matchedQ =
                    linkedAssessment?.questions.find((item) => item.id === ans.questionId) ??
                    linkedAssessment?.questions[idx];
                  return (
                    <div
                      key={ans.questionId}
                      className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-[#26334A]">
                          Q{idx + 1}
                          {matchedQ?.prompt ? `: ${matchedQ.prompt}` : ''}
                        </p>
                        {matchedQ?.marks !== undefined && (
                          <span className="shrink-0 text-[11px] font-semibold text-[#2457A6] tabular-nums">
                            {matchedQ.marks} marks
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700">
                        <span className="font-semibold text-slate-500">Learner Answer: </span>
                        {ans.response || <span className="italic text-slate-400">(No answer)</span>}
                      </p>
                      <p className="text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-2.5 py-1.5">
                        <span className="font-semibold">Correct / Marking Key: </span>
                        {matchedQ?.correctAnswer?.trim()
                          ? matchedQ.correctAnswer
                          : 'No fixed answer key provided (mark against rubric)'}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Final Score (out of {markingSub.totalMarks})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={markingSub.totalMarks}
                    value={Number.isNaN(markScore) ? '' : markScore}
                    onChange={(e) => {
                      const val = e.target.value === '' ? NaN : Number(e.target.value);
                      setMarkScore(val);
                      if (Number.isNaN(val)) {
                        setMarkError('Please enter a valid numerical score.');
                      } else if (val < 0) {
                        setMarkError('Score cannot be negative (minimum is 0).');
                      } else if (val > markingSub.totalMarks) {
                        setMarkError(
                          `Invalid score: ${val} exceeds the maximum quiz marks of ${markingSub.totalMarks}.`
                        );
                      } else {
                        setMarkError(null);
                      }
                    }}
                    className={`w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                      invalidScore
                        ? 'border-red-400 bg-red-50/40 text-red-800 focus:outline-none focus:border-red-600'
                        : 'border-slate-200 focus:outline-none focus:border-[#2457A6]'
                    }`}
                  />
                  {(markError || liveValidationMsg) && (
                    <p className="mt-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{markError || liveValidationMsg}</span>
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Written Teacher Feedback
                  </label>
                  <textarea
                    rows={3}
                    value={markFeedback}
                    onChange={(e) => setMarkFeedback(e.target.value)}
                    placeholder="Provide encouraging, specific guidance..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMarkingSub(null);
                    setMarkError(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingMark || invalidScore}
                  onClick={async () => {
                    if (Number.isNaN(markScore) || markScore < 0 || markScore > markingSub.totalMarks) {
                      setMarkError(
                        `Marks cannot exceed ${markingSub.totalMarks} or be less than 0.`
                      );
                      return;
                    }
                    setSavingMark(true);
                    setMarkError(null);
                    try {
                      await onMarkSubmission(markingSub, markScore, markFeedback);
                      setMarkingSub(null);
                    } catch (err) {
                      setMarkError(
                        err instanceof Error ? err.message : 'Unable to save marks.'
                      );
                    } finally {
                      setSavingMark(false);
                    }
                  }}
                  className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingMark ? 'Saving...' : 'Save Marks & Notify'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
