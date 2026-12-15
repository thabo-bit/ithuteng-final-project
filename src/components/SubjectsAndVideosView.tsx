import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Plus,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  FileText,
  Video,
  Trash2,
  Search,
  CalendarDays,
  ClipboardCheck,
  Award,
  Upload,
  Image as ImageIcon,
  Download,
  Pencil,
  X,
  AlertTriangle,
  Filter,
} from 'lucide-react';
import { LessonMediaShowcase } from './LessonMediaShowcase';
import type {
  Assessment,
  CalendarEvent,
  DirectoryMember,
  Lesson,
  LessonProgress,
  MaterialType,
  NavTab,
  PriorityLevel,
  SchoolPhase,
  Subject,
  Submission,
  UserProfile,
} from '../types/lms';
import { authFetch } from '../lib/firebase';
import { parseApiJson, resolveMediaAssetUrl } from '../lib/apiClient';
import { formatVideoEmbed } from '../services/firestoreService';
import { GRADE_LEVELS, getPhaseForGrade } from '../data/capsCurriculum';

const DIRECT_SERVERLESS_UPLOAD_MAX_BYTES = 3.5 * 1024 * 1024;

async function uploadAssetWithVercelFallback(
  file: File,
  kind: 'material' | 'video'
): Promise<{
  url: string;
  fileName: string;
  materialType?: MaterialType;
}> {
  const directEndpoint = kind === 'video' ? '/api/videos/upload' : '/api/materials/upload';
  const formField = kind === 'video' ? 'video' : 'file';
  const fallbackLabel = kind === 'video' ? 'Video upload failed.' : 'Material upload failed.';

  if (file.size <= DIRECT_SERVERLESS_UPLOAD_MAX_BYTES) {
    const fd = new FormData();
    fd.append(formField, file);
    const res = await authFetch(directEndpoint, { method: 'POST', body: fd });
    if (res.status !== 413) {
      const data = await parseApiJson<{
        url?: string;
        fileName?: string;
        materialType?: MaterialType;
        error?: string;
      }>(res, fallbackLabel);
      if (!res.ok || !data.url) {
        throw new Error(data.error || fallbackLabel);
      }
      return {
        url: data.url,
        fileName: data.fileName || file.name,
        materialType: data.materialType,
      };
    }
  }

  // Signed direct upload to Supabase Storage (supports up to 150 MB videos / 25 MB PDFs on Vercel)
  const signRes = await authFetch('/api/storage/signed-upload-url', {
    method: 'POST',
    body: JSON.stringify({
      kind,
      fileName: file.name,
      contentType: file.type || (kind === 'video' ? 'video/mp4' : 'application/pdf'),
      sizeBytes: file.size,
    }),
  });
  const signData = await parseApiJson<{
    signedUrl?: string;
    objectPath?: string;
    bucket?: string;
    fileName?: string;
    error?: string;
  }>(signRes, fallbackLabel);

  if (!signRes.ok || !signData.signedUrl || !signData.objectPath || !signData.bucket) {
    throw new Error(signData.error || fallbackLabel);
  }

  const putRes = await fetch(signData.signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || (kind === 'video' ? 'video/mp4' : 'application/octet-stream'),
    },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error(`Direct storage upload failed (HTTP ${putRes.status}).`);
  }

  const finalRes = await authFetch('/api/storage/finalize-upload', {
    method: 'POST',
    body: JSON.stringify({
      bucket: signData.bucket,
      objectPath: signData.objectPath,
      assetKind: kind,
      fileName: signData.fileName || file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    }),
  });
  const finalData = await parseApiJson<{
    url?: string;
    fileName?: string;
    materialType?: MaterialType;
    error?: string;
  }>(finalRes, fallbackLabel);

  if (!finalRes.ok || !finalData.url) {
    throw new Error(finalData.error || fallbackLabel);
  }

  return {
    url: finalData.url,
    fileName: finalData.fileName || file.name,
    materialType: finalData.materialType,
  };
}

interface SubjectsAndVideosProps {
  profile: UserProfile;
  subjects: Subject[];
  directory?: DirectoryMember[];
  selectedSubjectId: string | null;
  onSelectSubject: (id: string | null) => void;
  lessons: Lesson[];
  lessonProgress: LessonProgress[];
  assessments: Assessment[];
  submissions: Submission[];
  calendarEvents: CalendarEvent[];
  onNavigate?: (tab: NavTab) => void;
  onCreateLesson: (payload: Omit<Lesson, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateLesson: (
    id: string,
    updates: Partial<Omit<Lesson, 'id' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onReorderLesson: (lesson: Lesson, direction: 'up' | 'down') => Promise<void>;
  onDeleteLesson: (id: string) => Promise<void>;
  onToggleLessonComplete: (lesson: Lesson, completed: boolean) => Promise<void>;
}

function getLessonDateMs(lesson: Lesson): number {
  const candidates = [lesson.updatedAt, lesson.createdAt];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'object') {
      const obj = c as { toMillis?: () => number; seconds?: number };
      if (typeof obj.toMillis === 'function') return obj.toMillis();
      if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    }
    if (typeof c === 'string') {
      const parsed = Date.parse(c);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  const match = lesson.id.match(/(\d{13})/);
  return match ? Number(match[1]) : 0;
}

function formatLessonDate(lesson: Lesson): string {
  const ms = getLessonDateMs(lesson);
  if (!ms) return '';
  return new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function toLocalYmd(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function lessonHasPdf(lesson: Lesson): boolean {
  return (
    lesson.materialType === 'pdf' ||
    /\.pdf(\?|$)/i.test(`${lesson.fileUrl || ''} ${lesson.fileName || ''}`)
  );
}

function lessonHasVideo(lesson: Lesson): boolean {
  if (lesson.materialType === 'video' || Boolean(lesson.videoUrl && lesson.videoUrl.trim())) {
    return true;
  }
  if (lesson.fileUrl && lesson.fileUrl.trim()) {
    const embed = formatVideoEmbed(lesson.fileUrl);
    return embed.platform === 'youtube' || embed.platform === 'facebook';
  }
  return false;
}

export function SubjectsAndVideosView(props: SubjectsAndVideosProps) {
  const {
    profile,
    subjects,
    directory = [],
    selectedSubjectId,
    onSelectSubject,
    lessons,
    lessonProgress,
    assessments,
    submissions,
    calendarEvents,
    onNavigate,
    onCreateLesson,
    onUpdateLesson,
    onReorderLesson,
    onDeleteLesson,
    onToggleLessonComplete,
  } = props;

  const lockedRole = profile.role;
  const isParent = lockedRole === 'parent';
  const isLearner = lockedRole === 'learner';
  const canManageContent = lockedRole === 'admin' || lockedRole === 'teacher';
  const formRef = useRef<HTMLFormElement | null>(null);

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

  // Unified filters
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>(
    lockedRole === 'learner' && profile.grade ? profile.grade : 'All'
  );
  const [termFilter, setTermFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'priority' | 'oldest' | 'title'>('newest');

  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);
  const [confirmDeleteLesson, setConfirmDeleteLesson] = useState<Lesson | null>(null);
  const [deletingLesson, setDeletingLesson] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [currentPage, setCurrentPage] = useState(1);
  const [showAllLessons, setShowAllLessons] = useState(false);

  // Create / Edit Lesson / Material / Video form (Teacher / Admin)
  const [showAddLesson, setShowAddLesson] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [lesSubject, setLesSubject] = useState(selectedSubjectId || subjects[0]?.id || 'subj-math');
  const [lesGrade, setLesGrade] = useState('Grade 11');
  const [lesTerm, setLesTerm] = useState('Term 1');
  const [lesTopic, setLesTopic] = useState('');
  const [lesModule, setLesModule] = useState('');
  const [lesTitle, setLesTitle] = useState('');
  const [lesDesc, setLesDesc] = useState('');
  const [lesContent, setLesContent] = useState('');
  const [lesType, setLesType] = useState<MaterialType>('lesson');
  const [lesFileName, setLesFileName] = useState('');
  const [lesFileUrl, setLesFileUrl] = useState('');
  const [lesVideoUrl, setLesVideoUrl] = useState('');
  const [videoInputMode, setVideoInputMode] = useState<'link' | 'upload'>('link');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadedVideoName, setUploadedVideoName] = useState('');
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  const [uploadingMaterial, setUploadingMaterial] = useState(false);
  const [materialUploadError, setMaterialUploadError] = useState<string | null>(null);
  const [lessonFormError, setLessonFormError] = useState<string | null>(null);
  const [savingLesson, setSavingLesson] = useState(false);
  const [lesPriority, setLesPriority] = useState<PriorityLevel>('high');

  const isPdfSelectedOrAttached = useMemo(() => {
    return (
      lesType === 'pdf' ||
      /\.pdf(\?|$)/i.test(`${lesFileUrl} ${lesFileName}`)
    );
  }, [lesType, lesFileUrl, lesFileName]);

  useEffect(() => {
    if (isPdfSelectedOrAttached) {
      if (lesVideoUrl) setLesVideoUrl('');
      if (uploadedVideoName) setUploadedVideoName('');
      if (videoUploadError) setVideoUploadError(null);
    }
  }, [isPdfSelectedOrAttached, lesVideoUrl, uploadedVideoName, videoUploadError]);

  useEffect(() => {
    if (selectedSubjectId && !editingLesson) {
      setLesSubject(selectedSubjectId);
    }
  }, [selectedSubjectId, editingLesson]);

  useEffect(() => {
    if (lockedRole === 'learner' && profile.grade) {
      setGradeFilter(profile.grade);
    }
  }, [lockedRole, profile.grade]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobileViewport(window.innerWidth < 768);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const teachersList = useMemo(
    () => directory.filter((m) => m.role === 'teacher' && m.status !== 'inactive'),
    [directory]
  );

  const findSubjectTeacher = (subj: Subject | null, targetGrade?: string): string | null => {
    if (!subj) return null;
    const g = targetGrade || profile.grade || '';
    const exactMatch = teachersList.find((t) =>
      (t.teachingAssignments ?? []).some(
        (a) => a.subjectId === subj.id && (!g || a.grade === g)
      )
    );
    if (exactMatch) return exactMatch.fullName;
    const anyGradeMatch = teachersList.find(
      (t) =>
        (t.teachingAssignments ?? []).some((a) => a.subjectId === subj.id) ||
        (t.subjectIds ?? []).includes(subj.id) ||
        (subj.teacherUids ?? []).includes(t.authUid || t.id)
    );
    return anyGradeMatch ? anyGradeMatch.fullName : null;
  };

  // Role-scoped subjects for the Subject dropdown filter & subject info bar
  const visibleSubjects = useMemo(() => {
    const activeOnes = subjects
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.name.localeCompare(b.name));

    if (lockedRole === 'learner') {
      const assignedIds = new Set<string>([
        ...(profile.subjectIds ?? []),
        ...(profile.homeLanguageId ? [profile.homeLanguageId] : []),
      ]);
      const learnerPhase = profile.schoolPhase ?? getPhaseForGrade(profile.grade);
      return activeOnes.filter((s) => {
        if (assignedIds.size > 0) {
          return assignedIds.has(s.id);
        }
        if (profile.grade && s.grades?.length > 0) {
          return s.grades.includes(profile.grade) && !s.isHomeLanguage && s.category !== 'Elective';
        }
        return s.phase === learnerPhase;
      });
    }
    if (isParent) {
      if (!activeChild) return [];
      const childIds = new Set<string>([
        ...(activeChild.subjectIds ?? []),
        ...(activeChild.homeLanguageId ? [activeChild.homeLanguageId] : []),
      ]);
      const childPhase = activeChild.schoolPhase ?? getPhaseForGrade(activeChild.grade);
      return activeOnes.filter((s) => {
        if (childIds.size > 0) return childIds.has(s.id);
        if (activeChild.grade && s.grades?.length > 0) {
          return s.grades.includes(activeChild.grade) && !s.isHomeLanguage && s.category !== 'Elective';
        }
        return s.phase === childPhase;
      });
    }
    if (gradeFilter !== 'All') {
      return activeOnes.filter((s) => (s.grades ?? []).includes(gradeFilter));
    }
    return activeOnes;
  }, [subjects, lockedRole, isParent, activeChild, profile, gradeFilter]);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) ?? null;

  const filteredLessons = useMemo(() => {
    const allowedSubjSet = new Set(visibleSubjects.map((s) => s.id));
    const learnerAssignedSet = new Set<string>([
      ...(profile.subjectIds ?? []),
      ...(profile.homeLanguageId ? [profile.homeLanguageId] : []),
    ]);
    const childAssignedSet = activeChild
      ? new Set<string>([
          ...(activeChild.subjectIds ?? []),
          ...(activeChild.homeLanguageId ? [activeChild.homeLanguageId] : []),
        ])
      : new Set<string>();

    const nowMs = Date.now();
    const todayYmd = toLocalYmd(nowMs);

    return lessons
      .filter((l) => {
        if (lockedRole === 'learner') {
          if (learnerAssignedSet.size > 0 && !learnerAssignedSet.has(l.subjectId)) return false;
          if (allowedSubjSet.size > 0 && !allowedSubjSet.has(l.subjectId)) return false;
          if (profile.grade && l.grade && l.grade !== profile.grade) return false;
        }
        if (isParent) {
          if (!activeChild) return false;
          if (childAssignedSet.size > 0 && !childAssignedSet.has(l.subjectId)) return false;
          if (allowedSubjSet.size > 0 && !allowedSubjSet.has(l.subjectId)) return false;
          if (activeChild.grade && l.grade && l.grade !== activeChild.grade) return false;
        }
        if (selectedSubjectId && l.subjectId !== selectedSubjectId) return false;
        if (gradeFilter !== 'All' && l.grade !== gradeFilter) return false;
        if (termFilter !== 'All' && (l.term ?? 'Term 1') !== termFilter) return false;

        if (typeFilter !== 'all') {
          if (typeFilter === 'pdf') {
            if (!lessonHasPdf(l)) return false;
          } else if (typeFilter === 'video') {
            if (!lessonHasVideo(l)) return false;
          } else if (l.materialType !== typeFilter) {
            return false;
          }
        }

        if (dateFilter !== 'all') {
          const ms = getLessonDateMs(l);
          if (!ms) return false;
          if (dateFilter === 'today') {
            if (toLocalYmd(ms) !== todayYmd) return false;
          } else if (dateFilter === '7d') {
            if (nowMs - ms > 7 * 24 * 60 * 60 * 1000) return false;
          } else if (dateFilter === '30d') {
            if (nowMs - ms > 30 * 24 * 60 * 60 * 1000) return false;
          } else if (dateFilter === 'custom' && customDate) {
            if (toLocalYmd(ms) !== customDate) return false;
          }
        }

        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const subjName = subjects.find((s) => s.id === l.subjectId)?.name?.toLowerCase() ?? '';
          const subjCode = subjects.find((s) => s.id === l.subjectId)?.code?.toLowerCase() ?? '';
          return (
            l.title.toLowerCase().includes(q) ||
            (l.topic ?? '').toLowerCase().includes(q) ||
            (l.moduleTitle ?? '').toLowerCase().includes(q) ||
            (l.description ?? '').toLowerCase().includes(q) ||
            (l.fileName ?? '').toLowerCase().includes(q) ||
            (l.teacherName ?? '').toLowerCase().includes(q) ||
            subjName.includes(q) ||
            subjCode.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'newest') {
          const diff = getLessonDateMs(b) - getLessonDateMs(a);
          if (diff !== 0) return diff;
        } else if (sortBy === 'oldest') {
          const diff = getLessonDateMs(a) - getLessonDateMs(b);
          if (diff !== 0) return diff;
        } else if (sortBy === 'title') {
          return a.title.localeCompare(b.title);
        }
        const prioOrder: Record<PriorityLevel, number> = { high: 0, medium: 1, normal: 2 };
        if (prioOrder[a.priority] !== prioOrder[b.priority]) {
          return prioOrder[a.priority] - prioOrder[b.priority];
        }
        return a.orderIndex - b.orderIndex;
      });
  }, [
    lessons,
    subjects,
    visibleSubjects,
    lockedRole,
    isParent,
    activeChild,
    profile.subjectIds,
    profile.homeLanguageId,
    profile.grade,
    selectedSubjectId,
    gradeFilter,
    termFilter,
    typeFilter,
    dateFilter,
    customDate,
    sortBy,
    search,
  ]);

  const columnsCount = isMobileViewport ? 2 : 3;
  const lessonsPerColumn = 5;
  const pageSize = columnsCount * lessonsPerColumn;
  const totalPages = Math.max(1, Math.ceil(filteredLessons.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    selectedSubjectId,
    gradeFilter,
    termFilter,
    typeFilter,
    dateFilter,
    customDate,
    sortBy,
    search,
    columnsCount,
  ]);

  const displayedLessons = useMemo(() => {
    if (showAllLessons) return filteredLessons;
    const start = (safePage - 1) * pageSize;
    return filteredLessons.slice(start, start + pageSize);
  }, [filteredLessons, showAllLessons, safePage, pageSize]);

  const subjectAssessments = useMemo(() => {
    if (!currentSubject) return [];
    return assessments.filter((a) => {
      if (a.subjectId !== currentSubject.id) return false;
      if (lockedRole === 'learner') {
        if (a.status !== 'published') return false;
        if (profile.grade && a.grade && a.grade !== profile.grade) return false;
      }
      if (isParent && activeChild) {
        if (a.status !== 'published') return false;
        if (activeChild.grade && a.grade && a.grade !== activeChild.grade) return false;
      }
      return true;
    });
  }, [assessments, currentSubject, lockedRole, isParent, activeChild, profile.grade]);

  const subjectEvents = useMemo(() => {
    if (!currentSubject) return [];
    return calendarEvents.filter((e) => e.subjectId === currentSubject.id);
  }, [calendarEvents, currentSubject]);

  const subjectSubmissions = useMemo(() => {
    if (!currentSubject) return [];
    if (isParent && activeChild) {
      const childIds = new Set<string>(
        [activeChild.id, activeChild.authUid].filter((v): v is string => Boolean(v))
      );
      return submissions.filter(
        (s) =>
          s.subjectId === currentSubject.id &&
          (childIds.has(s.learnerUid) || s.learnerName === activeChild.fullName)
      );
    }
    return submissions.filter(
      (s) =>
        s.subjectId === currentSubject.id &&
        (lockedRole !== 'learner' || s.learnerUid === profile.uid)
    );
  }, [submissions, currentSubject, lockedRole, isParent, activeChild, profile.uid]);

  const subjectAvg = useMemo(() => {
    const scored = subjectSubmissions.filter((s) => typeof s.percentage === 'number');
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, s) => acc + (s.percentage ?? 0), 0);
    return Math.round(sum / scored.length);
  }, [subjectSubmissions]);

  const isCompleted = (lessonId: string) => {
    if (isParent && activeChild) {
      const childIds = new Set<string>(
        [activeChild.id, activeChild.authUid].filter((v): v is string => Boolean(v))
      );
      return lessonProgress.some(
        (p) => p.lessonId === lessonId && p.completed && childIds.has(p.learnerUid)
      );
    }
    return lessonProgress.some((p) => p.lessonId === lessonId && p.completed);
  };

  const canModifyLesson = (lesson: Lesson) =>
    lockedRole === 'admin' || (lockedRole === 'teacher' && lesson.teacherUid === profile.uid);

  const priorityLabel: Record<PriorityLevel, { text: string; cls: string }> = {
    high: { text: 'High Priority · Exam Prep', cls: 'text-red-700 bg-red-50' },
    medium: { text: 'Medium Priority · Upcoming', cls: 'text-amber-800 bg-amber-50' },
    normal: { text: 'Normal · Study Resource', cls: 'text-slate-600 bg-slate-100' },
  };

  const subjectTopicsToDisplay = useMemo(() => {
    if (!currentSubject?.topicsByGrade) return [];
    if (lockedRole === 'learner' && profile.grade) {
      return currentSubject.topicsByGrade[profile.grade]
        ? [[profile.grade, currentSubject.topicsByGrade[profile.grade]] as [string, string[]]]
        : [];
    }
    if (isParent && activeChild?.grade && currentSubject.topicsByGrade[activeChild.grade]) {
      return [[activeChild.grade, currentSubject.topicsByGrade[activeChild.grade]] as [string, string[]]];
    }
    if (gradeFilter !== 'All' && currentSubject.topicsByGrade[gradeFilter]) {
      return [[gradeFilter, currentSubject.topicsByGrade[gradeFilter]] as [string, string[]]];
    }
    return Object.entries(currentSubject.topicsByGrade);
  }, [currentSubject, gradeFilter, lockedRole, isParent, activeChild, profile.grade]);

  const resetLessonForm = () => {
    setEditingLesson(null);
    setLesSubject(selectedSubjectId || visibleSubjects[0]?.id || subjects[0]?.id || '');
    setLesGrade(gradeFilter !== 'All' ? gradeFilter : 'Grade 11');
    setLesTerm(termFilter !== 'All' ? termFilter : 'Term 1');
    setLesTopic('');
    setLesModule('');
    setLesTitle('');
    setLesDesc('');
    setLesContent('');
    setLesType('lesson');
    setLesPriority('high');
    setLesFileName('');
    setLesFileUrl('');
    setLesVideoUrl('');
    setVideoInputMode('link');
    setUploadedVideoName('');
    setVideoUploadError(null);
    setMaterialUploadError(null);
    setLessonFormError(null);
  };

  const openCreateForm = () => {
    if (showAddLesson && !editingLesson) {
      setShowAddLesson(false);
      resetLessonForm();
      return;
    }
    resetLessonForm();
    setShowAddLesson(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const openEditForm = (lesson: Lesson) => {
    setEditingLesson(lesson);
    setLesSubject(lesson.subjectId);
    setLesGrade(lesson.grade || 'Grade 11');
    setLesTerm(lesson.term || 'Term 1');
    setLesTopic(lesson.topic || '');
    setLesModule(lesson.moduleTitle || '');
    setLesTitle(lesson.title || '');
    setLesDesc(lesson.description || '');
    setLesContent(lesson.content || '');
    setLesType(lesson.materialType || 'lesson');
    setLesPriority(lesson.priority || 'high');
    setLesFileName(lesson.fileName || '');
    setLesFileUrl(lesson.fileUrl || '');
    setLesVideoUrl(lesson.videoUrl || '');
    const embed = formatVideoEmbed(lesson.videoUrl || '');
    setVideoInputMode(embed.platform === 'supabase' ? 'upload' : 'link');
    setUploadedVideoName(embed.platform === 'supabase' && lesson.videoUrl ? 'Attached video file' : '');
    setVideoUploadError(null);
    setMaterialUploadError(null);
    setLessonFormError(null);
    setShowAddLesson(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
      selectedSubjectId ||
      (lockedRole !== 'learner' && gradeFilter !== 'All') ||
      termFilter !== 'All' ||
      typeFilter !== 'all' ||
      dateFilter !== 'all'
  );

  const clearAllFilters = () => {
    setSearch('');
    onSelectSubject(null);
    if (lockedRole !== 'learner') setGradeFilter('All');
    setTermFilter('All');
    setTypeFilter('all');
    setDateFilter('all');
    setCustomDate('');
    setSortBy('newest');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            {currentSubject
              ? `${currentSubject.name} (${currentSubject.code}) · Lessons`
              : 'Lessons, PDFs & Video Library'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {lockedRole === 'learner'
              ? `Explore Term 1–4 lessons, PDFs, past papers, and video recordings across your ${visibleSubjects.length} registered CAPS subjects (${profile.grade || 'CAPS'}).`
              : isParent
              ? activeChild
                ? `Review ${activeChild.fullName}'s lessons, PDFs, and video progress (${activeChild.grade || 'CAPS'}).`
                : 'Your parent account does not have a linked learner yet.'
              : 'Manage, filter, and watch structured lessons, PDF documents, worksheets, past papers, and video lessons in one library.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isParent && parentChildren.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl">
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
                  {child.fullName}
                </button>
              ))}
            </div>
          )}
          {canManageContent && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showAddLesson && !editingLesson ? 'Close Form' : 'Upload Lesson / Video'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Teacher / Admin Create or Edit Lesson / Material / Video Form */}
      {showAddLesson && canManageContent && (
        <form
          ref={formRef}
          onSubmit={async (e) => {
            e.preventDefault();
            setLessonFormError(null);
            const targetSubjectId = lesSubject || visibleSubjects[0]?.id || subjects[0]?.id || '';
            if (!targetSubjectId) {
              setLessonFormError('Please create or enable at least one CAPS subject before publishing a lesson.');
              return;
            }
            if (!lesTitle.trim()) return;
            setSavingLesson(true);
            try {
              const rawFileUrl = lesFileUrl.trim();
              const fileAsVideo = rawFileUrl ? formatVideoEmbed(rawFileUrl) : null;
              const isVideoLinkInFileField = Boolean(
                fileAsVideo &&
                  (fileAsVideo.platform === 'youtube' || fileAsVideo.platform === 'facebook')
              );
              const normalizedFileUrl = isVideoLinkInFileField ? '' : rawFileUrl;
              const normalizedVideoUrl =
                (isPdfSelectedOrAttached && !isVideoLinkInFileField ? '' : lesVideoUrl.trim()) ||
                (isVideoLinkInFileField ? rawFileUrl : '');
              const videoInfo = formatVideoEmbed(normalizedVideoUrl);
              const payload = {
                subjectId: targetSubjectId,
                grade: lesGrade,
                term: lesTerm,
                topic: lesTopic.trim() || 'General',
                moduleTitle: lesModule.trim() || 'Module 1',
                title: lesTitle.trim(),
                description: lesDesc.trim(),
                content: lesContent.trim(),
                materialType: isVideoLinkInFileField && lesType === 'pdf' ? 'video' : lesType,
                fileName: isVideoLinkInFileField ? '' : lesFileName.trim(),
                fileUrl: normalizedFileUrl,
                videoUrl: normalizedVideoUrl,
                videoPlatform: normalizedVideoUrl ? videoInfo.platform : 'none',
                priority: lesPriority,
                orderIndex: editingLesson ? editingLesson.orderIndex : lessons.length + 1,
                isPublished: editingLesson ? editingLesson.isPublished : true,
                groupIds: editingLesson?.groupIds ?? [],
              };

              if (editingLesson) {
                await onUpdateLesson(editingLesson.id, payload);
              } else {
                await onCreateLesson({
                  ...payload,
                  teacherUid: profile.uid,
                  teacherName: profile.fullName,
                });
              }

              resetLessonForm();
              setShowAddLesson(false);
            } catch (err) {
              setLessonFormError(err instanceof Error ? err.message : 'Unable to save material.');
            } finally {
              setSavingLesson(false);
            }
          }}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              {editingLesson ? `Edit Lesson: ${editingLesson.title}` : 'Publish Lesson, PDF, or Video'}
            </h2>
            <button
              type="button"
              onClick={() => {
                resetLessonForm();
                setShowAddLesson(false);
              }}
              aria-label="Close form"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {lessonFormError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2.5 text-xs">
              {lessonFormError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={lesSubject}
              onChange={(e) => setLesSubject(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              {subjects.length === 0 ? (
                <option value="">No subjects available yet</option>
              ) : (
                subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.phase})
                  </option>
                ))
              )}
            </select>
            <select
              value={lesGrade}
              onChange={(e) => setLesGrade(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              value={lesType}
              onChange={(e) => {
                const nextType = e.target.value as MaterialType;
                setLesType(nextType);
                if (nextType === 'pdf') {
                  setLesVideoUrl('');
                  setUploadedVideoName('');
                  setVideoUploadError(null);
                }
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="lesson">Structured Lesson</option>
              <option value="pdf">PDF Document</option>
              <option value="word">Word Document</option>
              <option value="slides">PowerPoint Slides</option>
              <option value="worksheet">Worksheet</option>
              <option value="revision_guide">Revision Guide</option>
              <option value="past_paper">Past Exam Paper</option>
              <option value="video">Video Lesson</option>
              <option value="image">Educational Image</option>
            </select>
            <select
              value={lesPriority}
              onChange={(e) => setLesPriority(e.target.value as PriorityLevel)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="high">High Priority (Exam Prep)</option>
              <option value="medium">Medium Priority (Assessment)</option>
              <option value="normal">Normal Priority (Additional)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={lesTerm}
              onChange={(e) => setLesTerm(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              {['Term 1', 'Term 2', 'Term 3', 'Term 4'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="CAPS Topic (e.g. Algebra)"
              value={lesTopic}
              onChange={(e) => setLesTopic(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Module title (e.g. Module 1)"
              value={lesModule}
              onChange={(e) => setLesModule(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <input
            type="text"
            required
            placeholder="Lesson or material title (e.g. Quadratic Equations Worked Examples)"
            value={lesTitle}
            onChange={(e) => setLesTitle(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Short summary for learners (e.g. Step-by-step notes & worksheet for Term 1 revision)"
            value={lesDesc}
            onChange={(e) => setLesDesc(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <textarea
            rows={4}
            placeholder="Lesson notes, step-by-step explanations, or study instructions..."
            value={lesContent}
            onChange={(e) => setLesContent(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />

          {/* PDF / Image Upload Box */}
          <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#26334A]">
                Upload PDF or Image Resource (Optional, max 25 MB)
              </span>
              <div className="flex items-center gap-2">
                {(lesFileUrl || lesFileName) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLesFileUrl('');
                      setLesFileName('');
                      setMaterialUploadError(null);
                      if (lesType === 'pdf') setLesType('lesson');
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-red-600 cursor-pointer"
                  >
                    Remove File
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingMaterial ? 'Uploading...' : 'Choose PDF / Image'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp,image/gif"
                    disabled={uploadingMaterial}
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setMaterialUploadError(null);
                      setUploadingMaterial(true);
                      try {
                        const data = await uploadAssetWithVercelFallback(file, 'material');
                        const uploadedName = data.fileName || file.name;
                        const looksLikePdf =
                          data.materialType === 'pdf' ||
                          file.type === 'application/pdf' ||
                          /\.pdf$/i.test(uploadedName);
                        setLesFileUrl(data.url);
                        setLesFileName(uploadedName);
                        if (looksLikePdf) {
                          setLesType('pdf');
                          setLesVideoUrl('');
                          setUploadedVideoName('');
                          setVideoUploadError(null);
                        } else if (data.materialType && (lesType === 'lesson' || lesType === 'image' || lesType === 'video')) {
                          setLesType(data.materialType);
                        }
                      } catch (err) {
                        setMaterialUploadError(
                          err instanceof Error ? err.message : 'Unable to upload PDF or image.'
                        );
                      } finally {
                        setUploadingMaterial(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            {materialUploadError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {materialUploadError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Attachment filename (e.g. Grade10_History_Notes.pdf)"
                value={lesFileName}
                onChange={(e) => setLesFileName(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Uploaded file path or document link (https://... or /api/materials/file/...)"
                value={lesFileUrl}
                onChange={(e) => setLesFileUrl(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </div>
            {lesFileUrl && /\.(png|jpg|jpeg|webp|gif)(\?|$)/i.test(lesFileUrl) && (
              <img
                src={resolveMediaAssetUrl(lesFileUrl)}
                alt={lesFileName || 'Uploaded preview'}
                className="max-h-40 rounded-xl border border-slate-200 object-contain bg-white"
              />
            )}
          </div>

          {/* Video Source Selector — hidden automatically when a PDF is uploaded or selected */}
          {!isPdfSelectedOrAttached && (
            <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#26334A]">
                  Video Source (Optional)
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoInputMode('link');
                      setVideoUploadError(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      videoInputMode === 'link'
                        ? 'bg-[#2457A6] text-white'
                        : 'text-slate-600 hover:text-[#26334A]'
                    }`}
                  >
                    YouTube / Facebook Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoInputMode('upload');
                      setVideoUploadError(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      videoInputMode === 'upload'
                        ? 'bg-[#2457A6] text-white'
                        : 'text-slate-600 hover:text-[#26334A]'
                    }`}
                  >
                    Upload Video File (Supabase)
                  </button>
                </div>
              </div>

              {videoInputMode === 'link' ? (
                <input
                  type="url"
                  placeholder="Paste video URL (e.g. https://www.youtube.com/watch?v=... or public Facebook video link)"
                  value={lesVideoUrl}
                  onChange={(e) => setLesVideoUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              ) : (
                <div className="space-y-2.5">
                  <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-dashed border-[#2457A6]/40 bg-white px-4 py-3 cursor-pointer hover:border-[#2457A6]">
                    <div className="text-xs text-slate-600">
                      <p className="font-medium text-[#26334A]">
                        {uploadingVideo
                          ? 'Uploading video to Supabase Storage...'
                          : uploadedVideoName
                          ? `Uploaded: ${uploadedVideoName}`
                          : 'Choose MP4, WebM, MOV, or OGG video (max 150 MB)'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Stored securely in your configured Supabase video bucket and linked to this lesson.
                      </p>
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium shrink-0 text-center">
                      {uploadingVideo ? 'Uploading...' : 'Select Video'}
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/ogg,video/x-msvideo,video/x-matroska"
                      disabled={uploadingVideo}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setVideoUploadError(null);
                        setUploadingVideo(true);
                        try {
                          const data = await uploadAssetWithVercelFallback(file, 'video');
                          setLesVideoUrl(data.url);
                          setUploadedVideoName(data.fileName || file.name);
                          if (!lesType || lesType === 'lesson') {
                            setLesType('video');
                          }
                        } catch (err) {
                          setVideoUploadError(
                            err instanceof Error ? err.message : 'Unable to upload video file.'
                          );
                        } finally {
                          setUploadingVideo(false);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>

                  {videoUploadError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {videoUploadError}
                    </p>
                  )}

                  {lesVideoUrl && formatVideoEmbed(lesVideoUrl).directVideoUrl && (
                    <div className="rounded-xl overflow-hidden bg-black aspect-video max-h-56">
                      <video
                        src={lesVideoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                resetLessonForm();
                setShowAddLesson(false);
              }}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingLesson || uploadingVideo || uploadingMaterial}
              className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
            >
              {savingLesson
                ? editingLesson
                  ? 'Saving Changes...'
                  : 'Publishing...'
                : editingLesson
                ? 'Save Lesson Changes'
                : 'Publish Material'}
            </button>
          </div>
        </form>
      )}

      {/* Selected Subject Snapshot (only when filtered to a specific subject) */}
      {currentSubject && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A]">
                {currentSubject.phase} Phase · {currentSubject.category}
                {currentSubject.isHomeLanguage ? ' (Home Language)' : ''}
                {findSubjectTeacher(currentSubject)
                  ? ` · Teacher: ${findSubjectTeacher(currentSubject)}`
                  : ''}
              </p>
              <h2 className="font-display text-lg font-bold text-[#26334A]">
                {currentSubject.name} ({currentSubject.code})
              </h2>
              {currentSubject.description && (
                <p className="text-xs text-slate-600 max-w-3xl">{currentSubject.description}</p>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="grid grid-cols-3 gap-3 text-center bg-[#F6F8FC] rounded-xl px-4 py-2.5">
                <div>
                  <p className="font-display text-base font-bold text-[#2457A6] tabular-nums">
                    {filteredLessons.length}
                  </p>
                  <p className="text-[11px] text-slate-500">Materials</p>
                </div>
                <div>
                  <p className="font-display text-base font-bold text-[#25A89A] tabular-nums">
                    {subjectAssessments.length}
                  </p>
                  <p className="text-[11px] text-slate-500">Quizzes</p>
                </div>
                <div>
                  <p className="font-display text-base font-bold text-[#26334A] tabular-nums">
                    {subjectAvg !== null ? `${subjectAvg}%` : '—'}
                  </p>
                  <p className="text-[11px] text-slate-500">Avg Score</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectSubject(null)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                All Subjects
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-[#F6F8FC] rounded-xl p-3.5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#2457A6] flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" />
                <span>CAPS Grade Topics</span>
              </p>
              {subjectTopicsToDisplay.length === 0 ? (
                <p className="text-xs text-slate-500">Topics configured by teacher per term.</p>
              ) : (
                <div className="space-y-1.5 text-xs text-slate-700">
                  {subjectTopicsToDisplay.slice(0, 3).map(([gr, topics]) => (
                    <div key={gr}>
                      <span className="font-semibold text-[#26334A]">{gr}: </span>
                      <span>{topics.join(' · ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#F6F8FC] rounded-xl p-3.5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A] flex items-center gap-1.5">
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Quizzes &amp; Revision</span>
              </p>
              {subjectAssessments.length === 0 ? (
                <p className="text-xs text-slate-500">No published quizzes yet.</p>
              ) : (
                <ul className="space-y-1 text-xs text-slate-700">
                  {subjectAssessments.slice(0, 3).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{a.title}</span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('assessments')}
                          className="text-[#2457A6] hover:underline shrink-0 cursor-pointer"
                        >
                          Open
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-[#F6F8FC] rounded-xl p-3.5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#D97706] flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Subject Activities</span>
              </p>
              {subjectEvents.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming scheduled deadlines.</p>
              ) : (
                <ul className="space-y-1 text-xs text-slate-700">
                  {subjectEvents.slice(0, 3).map((ev) => (
                    <li key={ev.id}>
                      <span className="font-semibold">{ev.startDate}: </span>
                      <span>{ev.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unified Filter Bar (Search, Subject, Format/Type, Grade, Term, Date, Sort) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#26334A]">
            <Filter className="w-3.5 h-3.5 text-[#2457A6]" />
            <span>Filter Lessons &amp; Study Library</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="tabular-nums">
              Showing {filteredLessons.length} of {lessons.length} item{lessons.length === 1 ? '' : 's'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="font-semibold text-[#2457A6] hover:underline cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="relative lg:col-span-4">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lessons, PDFs, videos, topics..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#2457A6]"
            />
          </div>

          <select
            value={selectedSubjectId ?? ''}
            onChange={(e) => onSelectSubject(e.target.value || null)}
            aria-label="Filter by subject"
            className="lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
          >
            <option value="">All Subjects ({visibleSubjects.length})</option>
            {visibleSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by material format"
            className="lg:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
          >
            <option value="all">All Types</option>
            <option value="lesson">Lessons</option>
            <option value="pdf">PDF Documents</option>
            <option value="video">Videos</option>
            <option value="past_paper">Past Papers</option>
            <option value="worksheet">Worksheets</option>
            <option value="revision_guide">Revision Guides</option>
            <option value="slides">Slides</option>
            <option value="word">Word Docs</option>
            <option value="image">Images</option>
          </select>

          {lockedRole !== 'learner' && (
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              aria-label="Filter by grade"
              className="lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="All">All Grades (R–12)</option>
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <select
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
            aria-label="Filter by term"
            className="lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
          >
            <option value="All">All Terms (1–4)</option>
            {['Term 1', 'Term 2', 'Term 3', 'Term 4'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => {
              const v = e.target.value as 'all' | 'today' | '7d' | '30d' | 'custom';
              setDateFilter(v);
              if (v !== 'custom') setCustomDate('');
            }}
            aria-label="Filter by upload date"
            className="lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
          >
            <option value="all">All Dates</option>
            <option value="today">Uploaded Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="custom">Specific Date...</option>
          </select>

          {dateFilter === 'custom' && (
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              aria-label="Specific upload date"
              className="lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            />
          )}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'priority' | 'oldest' | 'title')}
            aria-label="Sort lessons"
            className={`${dateFilter === 'custom' ? 'lg:col-span-3' : 'lg:col-span-6'} rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white`}
          >
            <option value="newest">Sort: Newest First</option>
            <option value="priority">Sort: Priority Order</option>
            <option value="oldest">Sort: Oldest First</option>
            <option value="title">Sort: Title A–Z</option>
          </select>
        </div>
      </div>

      {/* Unified Lessons / PDFs / Videos Shopping-Style Product Grid */}
      {filteredLessons.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-[#26334A]">No lessons or materials match your filters.</p>
          <p className="text-xs text-slate-500 mt-1">
            Try resetting your subject, type, or date filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5 lg:gap-6">
            {displayedLessons.map((lesson) => {
              const subj = subjects.find((s) => s.id === lesson.subjectId);
              const completed = isCompleted(lesson.id);
              const pMeta = priorityLabel[lesson.priority];
              const dateLabel = formatLessonDate(lesson);
              const hasVideo = lessonHasVideo(lesson);
              const hasPdf = lessonHasPdf(lesson);
              const allowEditDelete = canModifyLesson(lesson);
              const formatText = hasVideo
                ? 'Video Lesson'
                : hasPdf
                ? 'PDF Document'
                : lesson.materialType.replace('_', ' ');

              return (
                <article
                  key={lesson.id}
                  className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl overflow-hidden flex flex-col h-full transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300 min-w-0"
                >
                  {/* Product Showcase Media: Direct Video Player, Image, or Document Cover Page */}
                  <LessonMediaShowcase
                    lesson={lesson}
                    subject={subj}
                    hasVideo={hasVideo}
                    hasPdf={hasPdf}
                    onOpenLesson={setActiveLesson}
                  />

                  {/* Card Body */}
                  <div className="p-2.5 sm:p-4 flex-1 flex flex-col gap-1.5 sm:gap-2 min-w-0">
                    <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-slate-500">
                      <span className="font-semibold uppercase tracking-wider text-[#2457A6] truncate">
                        {subj?.name ?? 'Subject'} · {lesson.grade}
                      </span>
                      {dateLabel && (
                        <span className="hidden sm:inline tabular-nums text-slate-400 shrink-0">
                          {dateLabel}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveLesson(lesson)}
                      className="text-left font-display font-semibold text-xs sm:text-base text-[#26334A] leading-snug line-clamp-2 hover:text-[#2457A6] transition-colors cursor-pointer"
                    >
                      {lesson.title}
                    </button>

                    {(lesson.description || lesson.topic || lesson.moduleTitle) && (
                      <p className="text-[11px] sm:text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {lesson.description || lesson.topic || lesson.moduleTitle}
                      </p>
                    )}

                    <div className="mt-auto pt-1.5 sm:pt-2 flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-slate-500">
                      <span className="capitalize truncate font-medium text-[#26334A]">
                        {formatText}
                        {lesson.term ? ` · ${lesson.term}` : ''}
                      </span>
                      <span
                        className={`hidden sm:inline shrink-0 font-medium ${
                          lesson.priority === 'high'
                            ? 'text-red-700'
                            : lesson.priority === 'medium'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {pMeta.text.split(' · ')[0]}
                      </span>
                    </div>

                    {(lesson.fileName || lesson.teacherName) && (
                      <p className="hidden sm:block text-[11px] text-slate-400 truncate">
                        {lesson.teacherName ? `By ${lesson.teacherName}` : ''}
                        {lesson.teacherName && lesson.fileName ? ' · ' : ''}
                        {lesson.fileName ? lesson.fileName : ''}
                      </p>
                    )}
                  </div>

                  {/* Primary E-Commerce Action Bar */}
                  <div className="px-2.5 py-2 sm:px-4 sm:py-3 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveLesson(lesson)}
                      className={`${
                        isLearner || isParent ? 'w-full sm:w-auto' : 'w-full'
                      } px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-lg sm:rounded-xl bg-[#2457A6] text-white text-[11px] sm:text-xs font-medium hover:bg-[#1D4687] whitespace-nowrap cursor-pointer text-center`}
                    >
                      {hasVideo ? 'Notes & Details' : hasPdf ? 'Open Document' : 'Open Lesson'}
                    </button>

                    {isParent ? (
                      <span
                        className={`inline-flex items-center justify-center sm:justify-start gap-1 text-[11px] sm:text-xs font-medium whitespace-nowrap ${
                          completed ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{completed ? 'Completed' : 'Pending'}</span>
                      </span>
                    ) : isLearner ? (
                      <button
                        type="button"
                        onClick={() => void onToggleLessonComplete(lesson, !completed)}
                        className={`w-full sm:w-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer ${
                          completed
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{completed ? 'Completed' : 'Mark Done'}</span>
                      </button>
                    ) : null}
                  </div>

                  {/* Educator / Admin Management Strip */}
                  {allowEditDelete && (
                    <div className="px-2.5 py-1.5 sm:px-4 sm:py-2 border-t border-slate-100 bg-white flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void onReorderLesson(lesson, 'up')}
                          aria-label="Move material up"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onReorderLesson(lesson, 'down')}
                          aria-label="Move material down"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(lesson)}
                          aria-label={`Edit ${lesson.title}`}
                          className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-[#2457A6] hover:border-[#2457A6] text-xs font-medium cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span className="hidden sm:inline">Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLesson(lesson)}
                          aria-label={`Delete ${lesson.title}`}
                          className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 text-xs font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span className="hidden sm:inline">Delete</span>
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {filteredLessons.length > pageSize && (
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-600 tabular-nums">
                {showAllLessons
                  ? `Showing all ${filteredLessons.length} items`
                  : `Page ${safePage} of ${totalPages} · ${lessonsPerColumn} per column`}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                {!showAllLessons && (
                  <>
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-[#26334A] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-[#26334A] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAllLessons((prev) => !prev)}
                  className="px-3 py-1.5 rounded-xl bg-[#EBF2FC] text-[#2457A6] text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                >
                  {showAllLessons
                    ? `Show ${lessonsPerColumn} per column`
                    : `View all (${filteredLessons.length})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteLesson && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display font-bold text-base text-[#26334A]">
                  Are you sure you want to remove this lesson?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  You are about to permanently remove{' '}
                  <span className="font-semibold text-[#26334A]">
                    &ldquo;{confirmDeleteLesson.title}&rdquo;
                  </span>
                  . Learners and parents will no longer see it in the library.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingLesson}
                onClick={() => setConfirmDeleteLesson(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingLesson}
                onClick={async () => {
                  setDeletingLesson(true);
                  try {
                    await onDeleteLesson(confirmDeleteLesson.id);
                    if (activeLesson?.id === confirmDeleteLesson.id) {
                      setActiveLesson(null);
                    }
                    setConfirmDeleteLesson(null);
                  } finally {
                    setDeletingLesson(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                {deletingLesson ? 'Removing...' : 'Yes, Remove Lesson'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lesson Detail Modal */}
      {activeLesson && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs text-[#25A89A] font-medium">
                  {subjects.find((s) => s.id === activeLesson.subjectId)?.name} · {activeLesson.grade} ·{' '}
                  {activeLesson.moduleTitle || activeLesson.topic}
                  {formatLessonDate(activeLesson) ? ` · ${formatLessonDate(activeLesson)}` : ''}
                </p>
                <h2 className="font-display text-xl font-bold text-[#26334A] mt-1">
                  {activeLesson.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveLesson(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            {activeLesson.description && (
              <p className="text-sm text-slate-600">{activeLesson.description}</p>
            )}
            <div className="bg-[#F6F8FC] rounded-xl p-4 text-sm text-[#26334A] whitespace-pre-line leading-relaxed">
              {activeLesson.content || 'Refer to the attached document, image, or video resource below.'}
            </div>
            {activeLesson.fileUrl && (() => {
              const resolvedActiveFileUrl = resolveMediaAssetUrl(activeLesson.fileUrl);
              const fileAsVideo = formatVideoEmbed(resolvedActiveFileUrl);
              if (fileAsVideo.platform === 'youtube' || fileAsVideo.platform === 'facebook') {
                return null;
              }
              const isImageFile =
                activeLesson.materialType === 'image' ||
                /\.(png|jpg|jpeg|webp|gif)(\?|$)/i.test(
                  `${resolvedActiveFileUrl} ${activeLesson.fileName || ''}`
                );
              const isPdfFile =
                activeLesson.materialType === 'pdf' ||
                /\.pdf(\?|$)/i.test(`${resolvedActiveFileUrl} ${activeLesson.fileName || ''}`);
              return (
                <div className="space-y-3 rounded-xl border border-slate-200 p-4 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#26334A]">
                      {isImageFile ? (
                        <ImageIcon className="w-4 h-4 text-[#25A89A]" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#2457A6]" />
                      )}
                      <span>
                        {activeLesson.fileName ||
                          (isPdfFile ? 'PDF Document' : isImageFile ? 'Image Resource' : 'Attached File')}
                      </span>
                    </span>
                    <a
                      href={resolvedActiveFileUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={activeLesson.fileName || undefined}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium hover:bg-blue-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Open / Download</span>
                    </a>
                  </div>
                  {isImageFile && (
                    <img
                      src={resolvedActiveFileUrl}
                      alt={activeLesson.fileName || activeLesson.title}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[420px] object-contain rounded-lg bg-slate-50 border border-slate-100"
                    />
                  )}
                  {isPdfFile && (
                    <iframe
                      src={resolvedActiveFileUrl}
                      title={activeLesson.fileName || activeLesson.title}
                      className="w-full h-[420px] rounded-lg border border-slate-200 bg-slate-50"
                    />
                  )}
                </div>
              );
            })()}
            {(() => {
              const resolvedVideoUrl = resolveMediaAssetUrl(activeLesson.videoUrl);
              const modalVideoCandidate =
                resolvedVideoUrl ||
                (() => {
                  const f = resolveMediaAssetUrl(activeLesson.fileUrl);
                  const e = formatVideoEmbed(f);
                  return e.platform === 'youtube' || e.platform === 'facebook' ? f : '';
                })();
              if (!modalVideoCandidate) return null;
              const modalEmbed = formatVideoEmbed(modalVideoCandidate);
              return (
                <div className="aspect-video rounded-xl overflow-hidden bg-slate-900">
                  {modalEmbed.directVideoUrl ? (
                    <video
                      src={modalEmbed.directVideoUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : modalEmbed.embedUrl ? (
                    <iframe
                      src={modalEmbed.embedUrl}
                      title={activeLesson.title}
                      className="w-full h-full border-0"
                      allowFullScreen
                    />
                  ) : (
                    <a
                      href={modalVideoCandidate}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-full items-center justify-center text-white text-sm underline"
                    >
                      Open Video Resource
                    </a>
                  )}
                </div>
              );
            })()}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <span className="text-xs text-slate-500">
                Teacher: {activeLesson.teacherName || 'Ithuteng Educator'}
              </span>
              {isLearner && (
                <button
                  type="button"
                  onClick={async () => {
                    await onToggleLessonComplete(activeLesson, true);
                    setActiveLesson(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer"
                >
                  Mark Lesson Completed
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
