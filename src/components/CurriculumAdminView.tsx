import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Globe2, GraduationCap, Layers, Plus, Save, Search, Sparkles, Trash2, Users } from 'lucide-react';
import type {
  CurriculumConfig,
  DirectoryMember,
  GradeBundle,
  GradeLevel,
  OfficialLanguageSetting,
  SchoolPhase,
  Subject,
  SubjectCategory,
  SubjectStream,
  UserProfile,
} from '../types/lms';
import {
  GRADE_LEVELS,
  OFFICIAL_SA_LANGUAGES,
  SCHOOL_PHASES,
  computeLearnerSubjectsForGrade,
  computeLearnerSubjectsForStream,
  createDefaultGradeStreams,
  getPhaseForGrade,
} from '../data/capsCurriculum';

function suggestSubjectCode(name: string): string {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['AND', 'OF', 'THE', 'FOR', 'IN'].includes(w));
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 4);
  if (words.length === 2) return `${words[0].slice(0, 2)}${words[1].slice(0, 2)}`;
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 4);
}

function getDefaultGradesForPhase(phase: SchoolPhase): string[] {
  const found = SCHOOL_PHASES.find((p) => p.phase === phase);
  return found ? [...found.grades] : ['Grade 10', 'Grade 11', 'Grade 12'];
}

const CAPS_QUICK_PRESETS: Array<{
  name: string;
  code: string;
  phase: SchoolPhase;
  category: SubjectCategory;
  learningAreas: string;
}> = [
  { name: 'Tourism', code: 'TOUR', phase: 'FET', category: 'Elective', learningAreas: 'Map Work, Tourism Sectors, SA Attractions' },
  { name: 'Computer Applications Technology', code: 'CAT', phase: 'FET', category: 'Elective', learningAreas: 'Systems Technologies, Word Processing, Spreadsheets, Databases' },
  { name: 'Mathematical Literacy', code: 'MLIT', phase: 'FET', category: 'Compulsory', learningAreas: 'Finance, Measurement, Maps & Plans, Data Handling' },
  { name: 'Engineering Graphics and Design', code: 'EGD', phase: 'FET', category: 'Elective', learningAreas: 'Geometrical Drawing, Civil, Mechanical, Isometric' },
  { name: 'Agricultural Sciences', code: 'AGRI', phase: 'FET', category: 'Elective', learningAreas: 'Soil Science, Animal Nutrition, Plant Studies, Genetics' },
  { name: 'Consumer Studies', code: 'CONS', phase: 'FET', category: 'Elective', learningAreas: 'The Consumer, Food & Nutrition, Entrepreneurship' },
  { name: 'Dramatic Arts', code: 'DRAM', phase: 'FET', category: 'Elective', learningAreas: 'Dramatic Theory, Performance, Stagecraft' },
  { name: 'Information Technology', code: 'IT', phase: 'FET', category: 'Elective', learningAreas: 'Programming, Algorithms, Databases, Networks' },
];

interface CurriculumAdminViewProps {
  profile: UserProfile;
  subjects: Subject[];
  gradeBundles: GradeBundle[];
  subjectStreams: SubjectStream[];
  curriculumConfig: CurriculumConfig | null;
  directory: DirectoryMember[];
  onSaveSubject: (subject: Omit<Subject, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteSubject: (id: string) => Promise<void>;
  onSaveGradeBundle: (bundle: Omit<GradeBundle, 'updatedAt'>) => Promise<void>;
  onSaveStream: (stream: Omit<SubjectStream, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteStream: (id: string) => Promise<void>;
  onSaveCurriculumConfig: (config: Omit<CurriculumConfig, 'updatedAt'>) => Promise<void>;
  onUpdateMemberSubjects: (
    memberId: string,
    updates: {
      grade: string;
      schoolPhase: SchoolPhase;
      streamId?: string;
      streamName?: string;
      homeLanguageId: string;
      subjectIds: string[];
    },
  ) => Promise<void>;
}

type AdminSection = 'subjects' | 'streams' | 'bundles' | 'languages_terms' | 'combinations';

export function CurriculumAdminView({
  profile,
  subjects,
  gradeBundles,
  subjectStreams,
  curriculumConfig,
  directory,
  onSaveSubject,
  onDeleteSubject,
  onSaveGradeBundle,
  onSaveStream,
  onDeleteStream,
  onSaveCurriculumConfig,
  onUpdateMemberSubjects,
}: CurriculumAdminViewProps) {
  const [section, setSection] = useState<AdminSection>('subjects');
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | SchoolPhase>('ALL');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Add/Edit Subject Modal State
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [isAddingSubject, setIsAddingSubject] = useState(false);
  const [formId, setFormId] = useState('');
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formPhase, setFormPhase] = useState<SchoolPhase>('FET');
  const [formGrades, setFormGrades] = useState<string[]>(['Grade 10', 'Grade 11', 'Grade 12']);
  const [formCategory, setFormCategory] = useState<SubjectCategory>('Elective');
  const [formIsHl, setFormIsHl] = useState(false);
  const [formLangLevel, setFormLangLevel] = useState<'None' | 'HL' | 'FAL'>('None');
  const [formOfficialLang, setFormOfficialLang] = useState('');
  const [formLearningAreas, setFormLearningAreas] = useState('');
  const [formTopicsText, setFormTopicsText] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formTeachers, setFormTeachers] = useState<string[]>([]);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [showAdvancedSubjectFields, setShowAdvancedSubjectFields] = useState(false);
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectModalError, setSubjectModalError] = useState<string | null>(null);

  // Inline Quick Add Subject inside Streams / Bundles / Combinations lists
  const [inlineAddTarget, setInlineAddTarget] = useState<'stream' | 'bundle' | 'combo' | null>(null);
  const [inlineSubjName, setInlineSubjName] = useState('');
  const [inlineSubjCode, setInlineSubjCode] = useState('');
  const [inlineCodeEdited, setInlineCodeEdited] = useState(false);
  const [inlineSubjCategory, setInlineSubjCategory] = useState<SubjectCategory>('Elective');
  const [inlineSubjSaving, setInlineSubjSaving] = useState(false);
  const [streamSubjectSearch, setStreamSubjectSearch] = useState('');

  // Grade Bundle Editor State
  const [bundleGrade, setBundleGrade] = useState<GradeLevel>('Grade 6');
  const [savingBundle, setSavingBundle] = useState(false);

  // Language & Terms Config State
  const defaultTerms = [
    { name: 'Term 1', startDate: '2027-01-13', endDate: '2027-03-26' },
    { name: 'Term 2', startDate: '2027-04-06', endDate: '2027-06-25' },
    { name: 'Term 3', startDate: '2027-07-20', endDate: '2027-09-23' },
    { name: 'Term 4', startDate: '2027-10-05', endDate: '2027-12-08' },
  ];
  const [activeTerm, setActiveTerm] = useState(curriculumConfig?.activeTerm ?? 'Term 1');
  const [terms, setTerms] = useState(
    curriculumConfig?.terms?.length ? curriculumConfig.terms : defaultTerms,
  );
  const [languages, setLanguages] = useState<OfficialLanguageSetting[]>(
    curriculumConfig?.enabledLanguages?.length
      ? curriculumConfig.enabledLanguages
      : OFFICIAL_SA_LANGUAGES,
  );
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    setActiveTerm(curriculumConfig?.activeTerm ?? 'Term 1');
    setTerms(curriculumConfig?.terms?.length ? curriculumConfig.terms : defaultTerms);
    setLanguages(
      curriculumConfig?.enabledLanguages?.length
        ? curriculumConfig.enabledLanguages
        : OFFICIAL_SA_LANGUAGES,
    );
  }, [curriculumConfig]);

  // Learner Subject Combination State
  const learners = useMemo(
    () => directory.filter((m) => m.role === 'learner'),
    [directory],
  );
  const teachers = useMemo(
    () => directory.filter((m) => m.role === 'teacher' || m.role === 'admin'),
    [directory],
  );
  const [selectedLearnerId, setSelectedLearnerId] = useState<string>(learners[0]?.id ?? '');
  const selectedLearner = learners.find((l) => l.id === selectedLearnerId) ?? learners[0] ?? null;

  const [comboGrade, setComboGrade] = useState<string>(selectedLearner?.grade ?? 'Grade 11');
  const [comboStreamId, setComboStreamId] = useState<string>(selectedLearner?.streamId ?? '');
  const [comboHlId, setComboHlId] = useState<string>(selectedLearner?.homeLanguageId ?? '');
  const [comboSubjectIds, setComboSubjectIds] = useState<string[]>(selectedLearner?.subjectIds ?? []);
  const [savingCombo, setSavingCombo] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  // Academic Stream Manager State
  const [streamGradeFilter, setStreamGradeFilter] = useState<string>('Grade 10');
  const [editingStream, setEditingStream] = useState<SubjectStream | null>(null);
  const [isAddingStream, setIsAddingStream] = useState(false);
  const [streamName, setStreamName] = useState('');
  const [streamGrade, setStreamGrade] = useState<string>('Grade 10');
  const [streamDescription, setStreamDescription] = useState('');
  const [streamCompulsoryIds, setStreamCompulsoryIds] = useState<string[]>([
    'subj-fet-fal-eng',
    'subj-math',
    'subj-lo',
  ]);
  const [savingStream, setSavingStream] = useState(false);

  useEffect(() => {
    if (learners.length === 0) {
      setSelectedLearnerId('');
      return;
    }
    const found = learners.find((l) => l.id === selectedLearnerId);
    const target = found ?? learners[0];
    if (!found && target) {
      setSelectedLearnerId(target.id);
      setComboGrade(target.grade || 'Grade 11');
      setComboStreamId(target.streamId || '');
      setComboHlId(target.homeLanguageId || '');
      setComboSubjectIds(target.subjectIds ?? []);
    }
  }, [learners, selectedLearnerId]);

  const handleSelectLearnerForCombo = (id: string) => {
    setSelectedLearnerId(id);
    const l = learners.find((m) => m.id === id);
    if (l) {
      setComboGrade(l.grade || 'Grade 11');
      setComboStreamId(l.streamId || '');
      setComboHlId(l.homeLanguageId || '');
      setComboSubjectIds(l.subjectIds ?? []);
    }
  };

  const filteredSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (phaseFilter !== 'ALL' && s.phase !== phaseFilter) return false;
      if (gradeFilter !== 'ALL' && !(s.grades ?? []).includes(gradeFilter)) return false;
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!s.name.toLowerCase().includes(q) && !s.code.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [subjects, phaseFilter, gradeFilter, statusFilter, searchQuery]);

  const openNewSubjectModal = () => {
    setEditingSubject(null);
    setSubjectModalError(null);
    setIsAddingSubject(true);
    setCodeManuallyEdited(false);
    setShowAdvancedSubjectFields(false);
    setFormId('');
    setFormName('');
    setFormCode('');
    const defaultPhase: SchoolPhase = phaseFilter !== 'ALL' ? phaseFilter : 'FET';
    setFormPhase(defaultPhase);
    setFormGrades(
      gradeFilter !== 'ALL' && getPhaseForGrade(gradeFilter) === defaultPhase
        ? [gradeFilter]
        : getDefaultGradesForPhase(defaultPhase)
    );
    setFormCategory('Elective');
    setFormIsHl(false);
    setFormLangLevel('None');
    setFormOfficialLang('');
    setFormLearningAreas('');
    setFormTopicsText('');
    setFormDescription('');
    setFormStatus('active');
    setFormTeachers([]);
  };

  const openEditSubjectModal = (s: Subject) => {
    setIsAddingSubject(false);
    setSubjectModalError(null);
    setEditingSubject(s);
    setCodeManuallyEdited(true);
    setShowAdvancedSubjectFields(
      Boolean((s.learningAreas ?? []).length || Object.keys(s.topicsByGrade ?? {}).length || (s.teacherUids ?? []).length || s.description)
    );
    setFormId(s.id);
    setFormName(s.name);
    setFormCode(s.code);
    setFormPhase(s.phase);
    setFormGrades(s.grades ?? []);
    setFormCategory(s.category);
    setFormIsHl(Boolean(s.isHomeLanguage));
    setFormLangLevel(s.languageLevel ?? 'None');
    setFormOfficialLang(s.officialLanguageName ?? '');
    setFormLearningAreas((s.learningAreas ?? []).join(', '));
    const lines = Object.entries(s.topicsByGrade ?? {}).map(
      ([g, topics]) => `${g}: ${topics.join(', ')}`,
    );
    setFormTopicsText(lines.join('\n'));
    setFormDescription(s.description ?? '');
    setFormStatus(s.status);
    setFormTeachers(s.teacherUids ?? []);
  };

  const handleInlineAddSubjectToList = async (target: 'stream' | 'bundle' | 'combo', targetGrade: string) => {
    const cleanName = inlineSubjName.trim().slice(0, 120);
    const cleanCode = (inlineSubjCode.trim() || suggestSubjectCode(cleanName)).toUpperCase().slice(0, 24);
    if (!cleanName || !cleanCode) {
      setErrorNotice('Please enter a subject name and code.');
      return;
    }
    const targetPhase = getPhaseForGrade(targetGrade);
    const phaseGrades = getDefaultGradesForPhase(targetPhase);
    const codeSlug = cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '') || 'subj';
    const newId = `subj-${codeSlug}-${Date.now().toString().slice(-4)}`;
    setInlineSubjSaving(true);
    setErrorNotice(null);
    try {
      await onSaveSubject(
        {
          id: newId,
          name: cleanName,
          code: cleanCode,
          phase: targetPhase,
          grades: phaseGrades.includes(targetGrade) ? phaseGrades : [targetGrade],
          category: inlineSubjCategory,
          isHomeLanguage: false,
          languageLevel: 'None',
          officialLanguageName: '',
          learningAreas: [],
          topicsByGrade: {},
          description: '',
          status: 'active',
          accentColor: '#2457A6',
          teacherUids: [],
        },
        true
      );
      if (target === 'stream') {
        setStreamCompulsoryIds((prev) => Array.from(new Set([...prev, newId])));
      } else if (target === 'bundle') {
        const nextIds = Array.from(new Set([...currentBundleIds, newId]));
        setBundleDraftIds(nextIds);
      } else if (target === 'combo') {
        setComboSubjectIds((prev) => Array.from(new Set([...prev, newId])));
      }
      setInlineSubjName('');
      setInlineSubjCode('');
      setInlineCodeEdited(false);
      setInlineAddTarget(null);
      setStatusNotice(`Added "${cleanName}" (${cleanCode}) and selected it in the list.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to add subject.');
    } finally {
      setInlineSubjSaving(false);
    }
  };

  const handleSaveSubjectForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubjectModalError(null);
    setErrorNotice(null);
    const cleanName = formName.trim().slice(0, 120);
    const cleanCode = formCode.trim().toUpperCase().slice(0, 24);
    if (!cleanName || !cleanCode) {
      setSubjectModalError('Subject name and subject code are required.');
      return;
    }
    setSavingSubject(true);
    try {
      const codeSlug = cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '') || 'subj';
      const generatedId =
        editingSubject?.id ||
        (formId.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') ||
          `subj-${codeSlug}-${Date.now().toString().slice(-4)}`);

      const topicsMap: Record<string, string[]> = {};
      for (const line of formTopicsText.split('\n')) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const g = line.slice(0, idx).trim();
          const items = line
            .slice(idx + 1)
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
          if (g && items.length > 0) {
            topicsMap[g] = items;
          }
        }
      }

      await onSaveSubject(
        {
          id: generatedId,
          name: cleanName,
          code: cleanCode,
          phase: formPhase,
          grades: formGrades.slice(0, 20),
          category: formIsHl ? 'Home Language' : formCategory,
          isHomeLanguage: formIsHl,
          languageLevel: formIsHl ? 'HL' : formLangLevel,
          officialLanguageName: formOfficialLang.trim().slice(0, 60),
          learningAreas: formLearningAreas
            .split(',')
            .map((x) => x.trim().slice(0, 128))
            .filter(Boolean)
            .slice(0, 24),
          topicsByGrade: topicsMap,
          description: formDescription.trim().slice(0, 1000),
          status: formStatus,
          accentColor: '#2457A6',
          teacherUids: formTeachers.slice(0, 100),
        },
        !editingSubject,
      );
      setIsAddingSubject(false);
      setEditingSubject(null);
      setStatusNotice(`Saved subject "${cleanName}".`);
    } catch (err) {
      setSubjectModalError(err instanceof Error ? err.message : 'Unable to save subject.');
    } finally {
      setSavingSubject(false);
    }
  };

  const activeBundle = gradeBundles.find((b) => b.grade === bundleGrade);
  const [bundleDraftIds, setBundleDraftIds] = useState<string[] | null>(null);
  const currentBundleIds = bundleDraftIds ?? activeBundle?.autoSubjectIds ?? [];

  const bundleEligibleSubjects = useMemo(() => {
    const phase = getPhaseForGrade(bundleGrade);
    return subjects.filter(
      (s) => s.phase === phase && !s.isHomeLanguage && s.status === 'active' && s.grades.includes(bundleGrade),
    );
  }, [subjects, bundleGrade]);

  const handleToggleBundleSubject = (subjId: string) => {
    const next = currentBundleIds.includes(subjId)
      ? currentBundleIds.filter((id) => id !== subjId)
      : [...currentBundleIds, subjId];
    setBundleDraftIds(next);
  };

  const handleSaveBundle = async () => {
    setSavingBundle(true);
    setErrorNotice(null);
    setStatusNotice(null);
    try {
      const id = activeBundle?.id ?? `bundle-${bundleGrade.toLowerCase().replace(/\s+/g, '-')}`;
      await onSaveGradeBundle({
        id,
        grade: bundleGrade,
        phase: getPhaseForGrade(bundleGrade),
        autoSubjectIds: currentBundleIds.slice(0, 32),
        updatedByUid: profile.uid,
      });
      setBundleDraftIds(null);
      setStatusNotice(`Updated default non-Home-Language subject bundle for ${bundleGrade}.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save grade bundle.');
    } finally {
      setSavingBundle(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setErrorNotice(null);
    setStatusNotice(null);
    try {
      await onSaveCurriculumConfig({
        id: 'global',
        activeTerm,
        terms,
        enabledLanguages: languages,
        updatedByUid: profile.uid,
      });
      setStatusNotice('Saved CAPS terms and official South African language configuration.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save curriculum configuration.');
    } finally {
      setSavingConfig(false);
    }
  };

  const comboPhase = getPhaseForGrade(comboGrade);
  const comboHlOptions = useMemo(
    () =>
      subjects.filter(
        (s) => s.isHomeLanguage && s.phase === comboPhase && s.status === 'active',
      ),
    [subjects, comboPhase],
  );
  const comboPhaseSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          !s.isHomeLanguage &&
          s.phase === comboPhase &&
          s.status === 'active' &&
          s.grades.includes(comboGrade),
      ),
    [subjects, comboPhase, comboGrade],
  );

  const handleApplyGradeToCombo = (newGrade: string) => {
    setComboGrade(newGrade);
    setComboStreamId('');
    const nextPhase = getPhaseForGrade(newGrade);
    const nextHl = subjects.find((s) => s.isHomeLanguage && s.phase === nextPhase)?.id ?? '';
    setComboHlId(nextHl);
    const nextIds = computeLearnerSubjectsForGrade(newGrade, nextHl, [], subjects, gradeBundles);
    setComboSubjectIds(nextIds);
  };

  const handleApplyStreamToCombo = (nextStreamId: string) => {
    setComboStreamId(nextStreamId);
    const chosenStream = subjectStreams.find((st) => st.id === nextStreamId);
    if (!chosenStream) return;
    const nextIds = computeLearnerSubjectsForStream(chosenStream, comboHlId, subjects);
    setComboSubjectIds(nextIds);
  };

  const handleChangeComboHl = (newHlId: string) => {
    const withoutOldHl = comboSubjectIds.filter((id) => {
      const s = subjects.find((subj) => subj.id === id);
      return !s?.isHomeLanguage;
    });
    setComboHlId(newHlId);
    setComboSubjectIds(newHlId ? [...withoutOldHl, newHlId] : withoutOldHl);
  };

  const handleSaveLearnerCombo = async () => {
    if (!selectedLearner) return;
    setSavingCombo(true);
    setErrorNotice(null);
    setStatusNotice(null);
    try {
      const chosenStream = subjectStreams.find((st) => st.id === comboStreamId);
      const finalIds = chosenStream
        ? Array.from(new Set([...comboSubjectIds, ...(comboHlId ? [comboHlId] : [])]))
        : computeLearnerSubjectsForGrade(
            comboGrade,
            comboHlId,
            comboSubjectIds,
            subjects,
            gradeBundles,
          );
      await onUpdateMemberSubjects(selectedLearner.id, {
        grade: comboGrade,
        schoolPhase: getPhaseForGrade(comboGrade),
        streamId: chosenStream?.id ?? '',
        streamName: chosenStream?.name ?? '',
        homeLanguageId: comboHlId,
        subjectIds: finalIds,
      });
      setComboSubjectIds(finalIds);
      setStatusNotice(`Updated CAPS subject combination for ${selectedLearner.fullName}.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to update learner subjects.');
    } finally {
      setSavingCombo(false);
    }
  };

  const openNewStreamForm = (defaultGrade?: string) => {
    const g = defaultGrade && defaultGrade !== 'ALL' ? defaultGrade : 'Grade 10';
    setEditingStream(null);
    setIsAddingStream(true);
    setStreamName('');
    setStreamGrade(g);
    setStreamDescription('');
    setStreamSubjectSearch('');
    setInlineAddTarget(null);
    setStreamCompulsoryIds(
      getPhaseForGrade(g) === 'FET' ? ['subj-fet-fal-eng', 'subj-math', 'subj-lo'] : []
    );
  };

  const openEditStreamForm = (st: SubjectStream) => {
    setIsAddingStream(false);
    setEditingStream(st);
    setStreamName(st.name);
    setStreamGrade(st.grade);
    setStreamDescription(st.description ?? '');
    setStreamSubjectSearch('');
    setInlineAddTarget(null);
    setStreamCompulsoryIds(
      Array.from(new Set([...(st.compulsorySubjectIds ?? []), ...(st.streamSubjectIds ?? [])]))
    );
  };

  const handleSaveStreamForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamName.trim()) return;
    setSavingStream(true);
    setErrorNotice(null);
    setStatusNotice(null);
    try {
      const isNew = !editingStream;
      const slug = `${streamGrade}-${streamName}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      const id = editingStream?.id || `stream-${slug}-${Date.now().toString().slice(-4)}`;
      const selectedIds = Array.from(new Set(streamCompulsoryIds));
      await onSaveStream(
        {
          id,
          name: streamName.trim().slice(0, 100),
          grade: streamGrade,
          phase: getPhaseForGrade(streamGrade),
          compulsorySubjectIds: selectedIds,
          streamSubjectIds: [],
          subjectIds: selectedIds,
          description: streamDescription.trim().slice(0, 400),
          createdByUid: editingStream?.createdByUid || profile.uid,
        },
        isNew
      );
      setIsAddingStream(false);
      setEditingStream(null);
      setStatusNotice(`Saved academic stream "${streamName.trim()}" (${streamGrade}).`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save academic stream.');
    } finally {
      setSavingStream(false);
    }
  };

  const handleSeedDefaultStreams = async () => {
    setSavingStream(true);
    setErrorNotice(null);
    try {
      const defaults = createDefaultGradeStreams(profile.uid);
      for (const st of defaults) {
        const exists = subjectStreams.some((existing) => existing.id === st.id);
        await onSaveStream(st, !exists);
      }
      setStatusNotice(`Synced ${defaults.length} default Grade 10–12 academic streams.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to sync default streams.');
    } finally {
      setSavingStream(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            South African CAPS Curriculum Manager (Grade R–12)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage Foundation, Intermediate, Senior, and FET subjects, grade bundles, 12 official SA languages, terms, and learner elective combinations.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewSubjectModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add CAPS / Specialist Subject</span>
        </button>
      </div>

      {statusNotice && (
        <div className="bg-[#E8F7F5] border border-[#25A89A]/30 text-[#1A5E56] rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {errorNotice && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
          <span>{errorNotice}</span>
          <button type="button" onClick={() => setErrorNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'subjects' as AdminSection, label: `Subjects Catalog (${subjects.length})`, icon: BookOpen },
          { id: 'streams' as AdminSection, label: `Academic Streams (${subjectStreams.length})`, icon: Layers },
          { id: 'bundles' as AdminSection, label: 'Grade Bundles (Auto-Assign)', icon: Layers },
          { id: 'combinations' as AdminSection, label: 'Learner FET & HL Combinations', icon: Users },
          { id: 'languages_terms' as AdminSection, label: '12 SA Languages & Terms', icon: Globe2 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#2457A6] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: SUBJECTS CATALOG */}
      {section === 'subjects' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search subject name or code..."
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm min-w-[220px]"
            />
            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value as 'ALL' | SchoolPhase)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
            >
              <option value="ALL">All 4 Phases</option>
              {SCHOOL_PHASES.map((p) => (
                <option key={p.phase} value={p.phase}>{p.label}</option>
              ))}
            </select>
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
            >
              <option value="ALL">All Grades</option>
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
            >
              <option value="ALL">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Subject &amp; Code</th>
                    <th className="py-3 px-4">Phase &amp; Grades</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Learning Areas</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSubjects.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#26334A]">{s.name}</p>
                        <p className="font-mono text-xs text-[#25A89A]">{s.code}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <p className="font-medium text-[#2457A6]">{s.phase} Phase</p>
                        <p>{(s.grades ?? []).join(', ')}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {s.category}
                        {s.isHomeLanguage ? ' (Selected Separately)' : ''}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {(s.learningAreas ?? []).length > 0
                          ? s.learningAreas!.join(' · ')
                          : 'Standard CAPS strands'}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorNotice(null);
                            try {
                              await onSaveSubject(
                                {
                                  id: s.id,
                                  name: s.name,
                                  code: s.code,
                                  phase: s.phase,
                                  grades: s.grades,
                                  category: s.category,
                                  isHomeLanguage: s.isHomeLanguage,
                                  languageLevel: s.languageLevel,
                                  officialLanguageName: s.officialLanguageName,
                                  learningAreas: s.learningAreas,
                                  topicsByGrade: s.topicsByGrade,
                                  description: s.description,
                                  status: s.status === 'active' ? 'inactive' : 'active',
                                  accentColor: s.accentColor,
                                  teacherUids: s.teacherUids,
                                },
                                false,
                              );
                            } catch (err) {
                              setErrorNotice(err instanceof Error ? err.message : 'Unable to update subject status.');
                            }
                          }}
                          className={`text-xs font-medium underline cursor-pointer ${
                            s.status === 'active' ? 'text-[#16A34A]' : 'text-slate-400'
                          }`}
                        >
                          {s.status === 'active' ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openEditSubjectModal(s)}
                          className="text-xs font-medium text-[#2457A6] hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorNotice(null);
                            try {
                              await onDeleteSubject(s.id);
                              setStatusNotice(`Deleted subject "${s.name}".`);
                            } catch (err) {
                              setErrorNotice(err instanceof Error ? err.message : 'Unable to delete subject.');
                            }
                          }}
                          aria-label={`Delete ${s.name}`}
                          className="text-slate-400 hover:text-red-600 inline-flex align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1B: ACADEMIC STREAMS BY GRADE */}
      {section === 'streams' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#26334A]">
                Grade-Based Subject Streams (e.g. Physical Sciences, Life Sciences, Economics, History)
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Group compulsory subjects (English, Maths/Maths Lit, Life Orientation) with stream electives so adding a learner only requires choosing their Grade and Stream.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={streamGradeFilter}
                onChange={(e) => setStreamGradeFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
              >
                <option value="ALL">All Grades</option>
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={savingStream}
                onClick={() => void handleSeedDefaultStreams()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#26334A] hover:bg-slate-50 cursor-pointer"
              >
                Sync Default Streams
              </button>
              <button
                type="button"
                onClick={() => openNewStreamForm(streamGradeFilter)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Stream</span>
              </button>
            </div>
          </div>

          {(isAddingStream || editingStream) && (
            <form
              onSubmit={(e) => void handleSaveStreamForm(e)}
              className="bg-white border border-[#2457A6]/30 rounded-2xl p-6 space-y-4"
            >
              <h3 className="font-display font-semibold text-base text-[#26334A]">
                {editingStream ? `Edit Stream: ${editingStream.name}` : 'Create Grade Subject Stream'}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={streamName}
                  onChange={(e) => setStreamName(e.target.value)}
                  placeholder="Stream name (e.g. Physical Sciences Stream)"
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
                <select
                  value={streamGrade}
                  onChange={(e) => setStreamGrade(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g} ({getPhaseForGrade(g)})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={streamDescription}
                  onChange={(e) => setStreamDescription(e.target.value)}
                  placeholder="Short description (e.g. Science & Engineering pathway)"
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#26334A]">
                    Subjects in Stream ({streamCompulsoryIds.length} selected)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={streamSubjectSearch}
                        onChange={(e) => setStreamSubjectSearch(e.target.value)}
                        placeholder="Filter subjects..."
                        className="pl-7 pr-2.5 py-1 rounded-lg border border-slate-200 text-xs bg-white w-40"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInlineAddTarget((prev) => (prev === 'stream' ? null : 'stream'));
                        setInlineSubjName('');
                        setInlineSubjCode('');
                        setInlineCodeEdited(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F7F5] text-[#1A5E56] border border-[#25A89A]/30 text-xs font-semibold hover:bg-[#d5f0ec] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Subject to List</span>
                    </button>
                  </div>
                </div>

                {inlineAddTarget === 'stream' && (
                  <div className="bg-[#E8F7F5]/60 border border-[#25A89A]/30 rounded-xl p-3 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={inlineSubjName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setInlineSubjName(val);
                        if (!inlineCodeEdited) setInlineSubjCode(suggestSubjectCode(val));
                      }}
                      placeholder={`New ${getPhaseForGrade(streamGrade)} subject name...`}
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={inlineSubjCode}
                      onChange={(e) => {
                        setInlineCodeEdited(true);
                        setInlineSubjCode(e.target.value.toUpperCase());
                      }}
                      placeholder="Code"
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                    <select
                      value={inlineSubjCategory}
                      onChange={(e) => setInlineSubjCategory(e.target.value as SubjectCategory)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="Elective">Elective</option>
                      <option value="Core">Core</option>
                      <option value="Compulsory">Compulsory</option>
                      <option value="Specialist">Specialist</option>
                    </select>
                    <button
                      type="button"
                      disabled={inlineSubjSaving || !inlineSubjName.trim()}
                      onClick={() => void handleInlineAddSubjectToList('stream', streamGrade)}
                      className="px-3 py-1.5 rounded-lg bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] disabled:opacity-60 cursor-pointer"
                    >
                      {inlineSubjSaving ? 'Adding...' : 'Add & Select'}
                    </button>
                  </div>
                )}

                <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 bg-[#F6F8FC]">
                  {subjects
                    .filter((s) => {
                      if (s.status !== 'active' || s.isHomeLanguage) return false;
                      if (s.phase !== getPhaseForGrade(streamGrade)) return false;
                      if (streamSubjectSearch.trim()) {
                        const q = streamSubjectSearch.toLowerCase();
                        return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
                      }
                      return true;
                    })
                    .map((s) => {
                      const checked = streamCompulsoryIds.includes(s.id);
                      return (
                        <label
                          key={`stream-subj-${s.id}`}
                          className={`flex items-center gap-2 text-xs px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-white border-[#2457A6] text-[#26334A] font-medium'
                              : 'bg-white/70 border-slate-200 text-slate-700 hover:bg-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setStreamCompulsoryIds((prev) =>
                                prev.includes(s.id)
                                  ? prev.filter((id) => id !== s.id)
                                  : [...prev, s.id]
                              )
                            }
                          />
                          <span className="truncate">
                            {s.name} ({s.code})
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingStream(false);
                    setEditingStream(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStream}
                  className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
                >
                  {savingStream ? 'Saving...' : 'Save Stream'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subjectStreams
              .filter((st) => streamGradeFilter === 'ALL' || st.grade === streamGradeFilter)
              .map((st) => {
                const allSubjIds = Array.from(
                  new Set([...(st.compulsorySubjectIds ?? []), ...(st.streamSubjectIds ?? [])])
                );
                const subjNames = allSubjIds.map(
                  (id) => subjects.find((s) => s.id === id)?.name ?? id
                );
                return (
                  <div
                    key={st.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#25A89A]">
                            {st.grade} · {st.phase} Phase
                          </p>
                          <h3 className="font-display font-semibold text-base text-[#26334A]">
                            {st.name}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditStreamForm(st)}
                            className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                          >
                            Edit / Add Subjects
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteStream(st.id)}
                            aria-label={`Delete ${st.name}`}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {st.description && (
                        <p className="text-xs text-slate-600">{st.description}</p>
                      )}
                      <div className="pt-1 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Stream Subjects ({subjNames.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {subjNames.map((n) => (
                            <span
                              key={n}
                              className="px-2.5 py-1 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium"
                            >
                              {n}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            {subjectStreams.filter((st) => streamGradeFilter === 'ALL' || st.grade === streamGradeFilter).length === 0 && (
              <div className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                No streams configured for {streamGradeFilter} yet. Click “Add Stream” or “Sync Default Streams”.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: GRADE BUNDLES */}
      {section === 'bundles' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#26334A]">
                Automatic Grade Subject Grouping ({bundleGrade})
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                When a learner is assigned {bundleGrade}, these core subjects are assigned automatically. <strong>Home Language is always excluded here</strong> and selected separately per learner.
              </p>
            </div>
            <select
              value={bundleGrade}
              onChange={(e) => {
                setBundleGrade(e.target.value as GradeLevel);
                setBundleDraftIds(null);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-medium"
            >
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>{g} ({getPhaseForGrade(g)})</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              {bundleEligibleSubjects.length} subjects in {bundleGrade} ({currentBundleIds.length} selected)
            </p>
            <button
              type="button"
              onClick={() => {
                setInlineAddTarget((prev) => (prev === 'bundle' ? null : 'bundle'));
                setInlineSubjName('');
                setInlineSubjCode('');
                setInlineCodeEdited(false);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E8F7F5] text-[#1A5E56] border border-[#25A89A]/30 text-xs font-semibold hover:bg-[#d5f0ec] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Subject to {bundleGrade} List</span>
            </button>
          </div>

          {inlineAddTarget === 'bundle' && (
            <div className="bg-[#E8F7F5]/60 border border-[#25A89A]/30 rounded-xl p-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={inlineSubjName}
                onChange={(e) => {
                  const val = e.target.value;
                  setInlineSubjName(val);
                  if (!inlineCodeEdited) setInlineSubjCode(suggestSubjectCode(val));
                }}
                placeholder={`New ${bundleGrade} subject name...`}
                className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <input
                type="text"
                value={inlineSubjCode}
                onChange={(e) => {
                  setInlineCodeEdited(true);
                  setInlineSubjCode(e.target.value.toUpperCase());
                }}
                placeholder="Code"
                className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
              />
              <select
                value={inlineSubjCategory}
                onChange={(e) => setInlineSubjCategory(e.target.value as SubjectCategory)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              >
                <option value="Core">Core</option>
                <option value="Compulsory">Compulsory</option>
                <option value="Elective">Elective</option>
                <option value="Specialist">Specialist</option>
              </select>
              <button
                type="button"
                disabled={inlineSubjSaving || !inlineSubjName.trim()}
                onClick={() => void handleInlineAddSubjectToList('bundle', bundleGrade)}
                className="px-3 py-1.5 rounded-lg bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] disabled:opacity-60 cursor-pointer"
              >
                {inlineSubjSaving ? 'Adding...' : 'Add & Select'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {bundleEligibleSubjects.map((s) => {
              const checked = currentBundleIds.includes(s.id);
              return (
                <label
                  key={s.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    checked ? 'border-[#2457A6] bg-[#EBF2FC]/60' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleBundleSubject(s.id)}
                    className="mt-1"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#26334A]">{s.name}</p>
                    <p className="text-xs text-slate-500">
                      {s.code} · {s.category}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingBundle}
              onClick={() => void handleSaveBundle()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingBundle ? 'Saving...' : `Save ${bundleGrade} Default Bundle`}</span>
            </button>
          </div>
        </div>
      )}

      {/* SECTION 3: LEARNER FET & HOME LANGUAGE COMBINATIONS */}
      {section === 'combinations' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#26334A]">
                Individual Learner Grade, Home Language &amp; FET Combination
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Changing a learner&apos;s grade auto-populates their phase subjects without Home Language; choose Home Language separately and pick FET electives for Grades 10–12.
              </p>
            </div>
            <select
              value={selectedLearner?.id ?? ''}
              onChange={(e) => handleSelectLearnerForCombo(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-medium min-w-[230px]"
            >
              {learners.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.fullName} ({l.grade || 'Unassigned'})
                </option>
              ))}
            </select>
          </div>

          {selectedLearner ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Assigned Grade (Auto-applies Grade Bundle)
                  </label>
                  <select
                    value={comboGrade}
                    onChange={(e) => handleApplyGradeToCombo(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    {GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>{g} — {getPhaseForGrade(g)} Phase</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Academic Stream (Auto-populates Stream Subjects)
                  </label>
                  <select
                    value={comboStreamId}
                    onChange={(e) => handleApplyStreamToCombo(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    <option value="">Custom / Manual Selection</option>
                    {subjectStreams
                      .filter((st) => st.grade === comboGrade)
                      .map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Home Language (Chosen &amp; Added Separately)
                  </label>
                  <select
                    value={comboHlId}
                    onChange={(e) => handleChangeComboHl(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    <option value="">Select Home Language...</option>
                    {comboHlOptions.map((hl) => (
                      <option key={hl.id} value={hl.id}>
                        {hl.name} ({hl.officialLanguageName || hl.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {comboPhase} Phase Core &amp; Elective Subjects ({comboGrade})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineAddTarget((prev) => (prev === 'combo' ? null : 'combo'));
                      setInlineSubjName('');
                      setInlineSubjCode('');
                      setInlineCodeEdited(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F7F5] text-[#1A5E56] border border-[#25A89A]/30 text-xs font-semibold hover:bg-[#d5f0ec] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Subject to List</span>
                  </button>
                </div>
                {inlineAddTarget === 'combo' && (
                  <div className="mb-3 bg-[#E8F7F5]/60 border border-[#25A89A]/30 rounded-xl p-3 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={inlineSubjName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setInlineSubjName(val);
                        if (!inlineCodeEdited) setInlineSubjCode(suggestSubjectCode(val));
                      }}
                      placeholder={`New ${comboGrade} subject name...`}
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={inlineSubjCode}
                      onChange={(e) => {
                        setInlineCodeEdited(true);
                        setInlineSubjCode(e.target.value.toUpperCase());
                      }}
                      placeholder="Code"
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                    <select
                      value={inlineSubjCategory}
                      onChange={(e) => setInlineSubjCategory(e.target.value as SubjectCategory)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="Elective">Elective</option>
                      <option value="Core">Core</option>
                      <option value="Compulsory">Compulsory</option>
                      <option value="Specialist">Specialist</option>
                    </select>
                    <button
                      type="button"
                      disabled={inlineSubjSaving || !inlineSubjName.trim()}
                      onClick={() => void handleInlineAddSubjectToList('combo', comboGrade)}
                      className="px-3 py-1.5 rounded-lg bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] disabled:opacity-60 cursor-pointer"
                    >
                      {inlineSubjSaving ? 'Adding...' : 'Add & Select'}
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-96 overflow-y-auto pr-1">
                  {comboPhaseSubjects.map((s) => {
                    const checked = comboSubjectIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                          checked ? 'border-[#25A89A] bg-[#E8F7F5]/60' : 'border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setComboSubjectIds((prev) =>
                              prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                            )
                          }
                          className="mt-1"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#26334A]">{s.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {s.code} · {s.category}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingCombo}
                  onClick={() => void handleSaveLearnerCombo()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>{savingCombo ? 'Saving...' : 'Save Learner Subject Combination'}</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No learners registered in the directory yet.</p>
          )}
        </div>
      )}

      {/* SECTION 4: 12 OFFICIAL SA LANGUAGES & TERMS */}
      {section === 'languages_terms' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display font-semibold text-lg text-[#26334A]">
              South African School Terms (Term 1–4)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {terms.map((t, idx) => (
                <div key={t.name} className="bg-[#F6F8FC] rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm text-[#26334A]">{t.name}</span>
                    <label className="text-xs flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="activeTerm"
                        checked={activeTerm === t.name}
                        onChange={() => setActiveTerm(t.name)}
                      />
                      <span>Active</span>
                    </label>
                  </div>
                  <input
                    type="date"
                    value={t.startDate}
                    onChange={(e) =>
                      setTerms((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, startDate: e.target.value } : item)),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                  <input
                    type="date"
                    value={t.endDate}
                    onChange={(e) =>
                      setTerms((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, endDate: e.target.value } : item)),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#26334A]">
                11 Official Spoken Languages &amp; South African Sign Language (SASL)
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Configure Home Language (HL) and First Additional Language (FAL) availability across Ithuteng Extra Lessons.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {languages.map((lang, idx) => (
                <div
                  key={lang.code}
                  className="border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#26334A]">{lang.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{lang.code}</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lang.hlEnabled}
                        onChange={(e) =>
                          setLanguages((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, hlEnabled: e.target.checked } : item,
                            ),
                          )
                        }
                      />
                      <span>HL</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lang.falEnabled}
                        onChange={(e) =>
                          setLanguages((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, falEnabled: e.target.checked } : item,
                            ),
                          )
                        }
                      />
                      <span>FAL</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{savingConfig ? 'Saving...' : 'Save Languages & Terms'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT SUBJECT MODAL */}
      {(isAddingSubject || editingSubject) && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveSubjectForm(e)}
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#26334A]">
                  {editingSubject ? `Edit Subject: ${editingSubject.name}` : 'Add CAPS Subject'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter the name, auto-suggested code, and phase—or pick a CAPS quick preset below.
                </p>
              </div>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'active' | 'inactive')}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            {!editingSubject && (
              <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#2457A6] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>1-Click CAPS Subject Presets</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CAPS_QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.code}
                      type="button"
                      onClick={() => {
                        setFormName(preset.name);
                        setFormCode(preset.code);
                        setCodeManuallyEdited(true);
                        setFormPhase(preset.phase);
                        setFormGrades(getDefaultGradesForPhase(preset.phase));
                        setFormCategory(preset.category);
                        setFormIsHl(false);
                        setFormLearningAreas(preset.learningAreas);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-medium text-[#26334A] hover:border-[#2457A6] hover:text-[#2457A6] cursor-pointer"
                    >
                      + {preset.name} ({preset.code})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {subjectModalError && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-2.5 text-xs">
                {subjectModalError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Subject Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormName(val);
                    if (!codeManuallyEdited && !editingSubject) {
                      setFormCode(suggestSubjectCode(val));
                    }
                  }}
                  placeholder="e.g. Tourism or Agricultural Sciences"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Subject Code (Auto-suggested)</label>
                <input
                  type="text"
                  required
                  value={formCode}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setFormCode(e.target.value.toUpperCase());
                  }}
                  placeholder="e.g. TOUR"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">School Phase</label>
                <select
                  value={formPhase}
                  onChange={(e) => {
                    const nextPhase = e.target.value as SchoolPhase;
                    setFormPhase(nextPhase);
                    setFormGrades(getDefaultGradesForPhase(nextPhase));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {SCHOOL_PHASES.map((p) => (
                    <option key={p.phase} value={p.phase}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as SubjectCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {['Elective', 'Core', 'Compulsory', 'Home Language', 'First Additional Language', 'Specialist'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600">
                  Applicable Grades ({formGrades.length} selected)
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFormGrades(getDefaultGradesForPhase(formPhase))}
                    className="text-[#2457A6] font-medium hover:underline cursor-pointer"
                  >
                    Select {formPhase} Grades
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormGrades([...GRADE_LEVELS])}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    All R–12
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {GRADE_LEVELS.map((g) => {
                  const active = formGrades.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setFormGrades((prev) =>
                          prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g],
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        active ? 'bg-[#2457A6] text-white border-[#2457A6]' : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={formIsHl}
                onChange={(e) => setFormIsHl(e.target.checked)}
              />
              <span>Home Language subject (chosen separately per learner)</span>
            </label>

            <div className="border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedSubjectFields((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2457A6] hover:underline cursor-pointer"
              >
                {showAdvancedSubjectFields ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
                <span>
                  {showAdvancedSubjectFields
                    ? 'Hide Optional CAPS Details (Topics, Teachers & Description)'
                    : 'Optional CAPS Details (Learning Areas, Topics, Teachers & Description)'}
                </span>
              </button>

              {showAdvancedSubjectFields && (
                <div className="mt-3 space-y-3 bg-[#F6F8FC] border border-slate-200 rounded-xl p-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Learning Areas (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={formLearningAreas}
                      onChange={(e) => setFormLearningAreas(e.target.value)}
                      placeholder="e.g. Algebra, Geometry, Trigonometry"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      CAPS Topics by Grade (Grade 10: Topic 1, Topic 2)
                    </label>
                    <textarea
                      rows={2}
                      value={formTopicsText}
                      onChange={(e) => setFormTopicsText(e.target.value)}
                      placeholder={'Grade 10: Algebra, Equations\nGrade 11: Functions, Geometry'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                  {teachers.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Assigned Teachers</label>
                      <div className="flex flex-wrap gap-2">
                        {teachers.map((t) => {
                          const uid = t.authUid || t.id;
                          const assigned = formTeachers.includes(uid);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() =>
                                setFormTeachers((prev) =>
                                  prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid],
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                                assigned ? 'bg-[#25A89A] text-white border-[#25A89A]' : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {t.fullName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                    <textarea
                      rows={2}
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsAddingSubject(false);
                  setEditingSubject(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSubject}
                className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
              >
                {savingSubject ? 'Saving...' : 'Save Subject'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
