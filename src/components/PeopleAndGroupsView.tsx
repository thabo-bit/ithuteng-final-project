import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Upload,
  Layers,
  CalendarCheck,
  KeyRound,
  Trash2,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Edit3,
  ShieldAlert,
  Eye,
  EyeOff,
  Wand2,
  Copy,
  Mail,
} from 'lucide-react';
import { generateStrongPassword } from '../lib/firebase';
import type {
  AccountStatus,
  AttendanceRecord,
  DirectoryMember,
  GradeBundle,
  LearningGroup,
  Subject,
  SubjectStream,
  TeacherSubjectAssignment,
  UserProfile,
  UserRole,
} from '../types/lms';
import {
  GRADE_LEVELS,
  computeLearnerSubjectsForGrade,
  computeLearnerSubjectsForStream,
  createDefaultGradeStreams,
  getPhaseForGrade,
} from '../data/capsCurriculum';

interface PeopleAndGroupsProps {
  profile: UserProfile;
  subjects: Subject[];
  gradeBundles: GradeBundle[];
  subjectStreams: SubjectStream[];
  directory: DirectoryMember[];
  groups: LearningGroup[];
  attendance: AttendanceRecord[];
  onCreateDirectoryMember: (
    payload: Omit<DirectoryMember, 'id' | 'createdAt' | 'updatedAt'>,
    initialPassword?: string
  ) => Promise<void>;
  onProvisionUserPassword: (
    memberId: string,
    email: string,
    password: string
  ) => Promise<void>;
  onAdminChangeUserPassword: (
    memberId: string,
    email: string,
    currentPassword: string,
    newPassword: string
  ) => Promise<void>;
  onSendUserPasswordReset: (email: string) => Promise<void>;
  onBulkImportLearners: (
    rows: Array<{
      fullName: string;
      grade: string;
      homeLanguageId?: string;
      subjectIds: string[];
      parentHint: string;
    }>
  ) => Promise<number>;
  onUpdateDirectoryMember: (id: string, partial: Partial<DirectoryMember>) => Promise<void>;
  onDeleteDirectoryMember: (id: string) => Promise<void>;
  onCreateGroup: (
    payload: Omit<LearningGroup, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateGroup: (id: string, partial: Partial<LearningGroup>) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onRecordAttendance: (
    records: Array<Omit<AttendanceRecord, 'id' | 'createdAt'>>
  ) => Promise<void>;
}

function generateUsername(fullName: string, role: UserRole, grade: string): string {
  const parts = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? 'u';
  const last = parts[parts.length - 1] ?? 'user';
  if (role === 'learner') {
    const gr = grade.toLowerCase().includes('r')
      ? 'r'
      : grade.toLowerCase().replace(/[^0-9]/g, '') || '11';
    return `${first}${last}.gr${gr}`;
  }
  return `${first}${last}.${role}`;
}

export function PeopleAndGroupsView(props: PeopleAndGroupsProps) {
  const {
    profile,
    subjects,
    gradeBundles,
    subjectStreams,
    directory,
    groups,
    attendance,
    onCreateDirectoryMember,
    onProvisionUserPassword,
    onAdminChangeUserPassword,
    onSendUserPasswordReset,
    onBulkImportLearners,
    onUpdateDirectoryMember,
    onDeleteDirectoryMember,
    onCreateGroup,
    onUpdateGroup,
    onDeleteGroup,
    onRecordAttendance,
  } = props;

  const isAdmin = profile.role === 'admin';
  const [subTab, setSubTab] = useState<'directory' | 'bulk' | 'groups' | 'attendance'>(
    isAdmin ? 'directory' : 'groups'
  );
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [search, setSearch] = useState('');

  const resolvedStreams = useMemo(
    () => (subjectStreams.length > 0 ? subjectStreams : createDefaultGradeStreams(profile.uid)),
    [subjectStreams, profile.uid]
  );

  // Create Account State
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    fullName: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('learner');
  const [grade, setGrade] = useState('Grade 10');
  const [streamId, setStreamId] = useState('');
  const [homeLanguageId, setHomeLanguageId] = useState('subj-eng');
  const [selectedSubjIds, setSelectedSubjIds] = useState<string[]>(() =>
    computeLearnerSubjectsForGrade('Grade 10', undefined, ['subj-math'], subjects, gradeBundles)
  );
  const [showManualSubjectsCreate, setShowManualSubjectsCreate] = useState(false);
  const [teacherAssignments, setTeacherAssignments] = useState<TeacherSubjectAssignment[]>([]);
  const [assignDraftGrade, setAssignDraftGrade] = useState<string>('Grade 10');
  const [assignDraftSubjectId, setAssignDraftSubjectId] = useState<string>('subj-math');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [linkedParentId, setLinkedParentId] = useState('');
  const [linkedChildIds, setLinkedChildIds] = useState<string[]>([]);
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [creatingAccount, setCreatingAccount] = useState(false);

  // Edit Account Modal State
  const [editingMember, setEditingMember] = useState<DirectoryMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('learner');
  const [editGrade, setEditGrade] = useState('Grade 11');
  const [editStreamId, setEditStreamId] = useState('');
  const [editHomeLangId, setEditHomeLangId] = useState('');
  const [editLinkedParentId, setEditLinkedParentId] = useState('');
  const [editLinkedChildIds, setEditLinkedChildIds] = useState<string[]>([]);
  const [editSubjectIds, setEditSubjectIds] = useState<string[]>([]);
  const [editTeacherAssignments, setEditTeacherAssignments] = useState<TeacherSubjectAssignment[]>([]);
  const [editAssignGrade, setEditAssignGrade] = useState<string>('Grade 10');
  const [editAssignSubjectId, setEditAssignSubjectId] = useState<string>('subj-math');
  const [editStatus, setEditStatus] = useState<AccountStatus>('active');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [managingGroupId, setManagingGroupId] = useState<string | null>(null);

  // Edit Password Management State
  const [editCurrentPassword, setEditCurrentPassword] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Bulk CSV State
  const [csvText, setCsvText] = useState(
    'fullName,grade,subjectCodes,parentUsername\nKagiso Sithole,Grade 11,ENG-HL;MATH;PHSC;LO,nmokoena.parent\nAmahle Nkosi,Grade 3,ZUL-HL-FP,'
  );
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Groups State
  const [groupName, setGroupName] = useState('');
  const [groupGrade, setGroupGrade] = useState('Grade 11');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupSubjectIds, setGroupSubjectIds] = useState<string[]>(() =>
    subjects[0]?.id ? [subjects[0].id] : []
  );
  const [groupTeacherIds, setGroupTeacherIds] = useState<string[]>([]);
  const [groupLearnerIds, setGroupLearnerIds] = useState<string[]>([]);
  const [transferSourceId, setTransferSourceId] = useState('');
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferLearnerIds, setTransferLearnerIds] = useState<string[]>([]);
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);

  // Attendance State
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attSubjectId, setAttSubjectId] = useState(subjects[0]?.id ?? 'general');
  const [attGroupId, setAttGroupId] = useState('');
  const [attStatuses, setAttStatuses] = useState<
    Record<string, { status: AttendanceRecord['status']; notes: string }>
  >({});
  const [attSaving, setAttSaving] = useState(false);
  const [attSaved, setAttSaved] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);

  useEffect(() => {
    if (
      attSubjectId !== 'general' &&
      subjects.length > 0 &&
      !subjects.some((s) => s.id === attSubjectId)
    ) {
      setAttSubjectId(subjects[0].id);
    }
    if (subjects.length > 0 && groupSubjectIds.length === 0) {
      setGroupSubjectIds([subjects[0].id]);
    }
  }, [subjects, attSubjectId, groupSubjectIds.length]);

  const learners = useMemo(() => directory.filter((d) => d.role === 'learner'), [directory]);
  const teachers = useMemo(() => directory.filter((d) => d.role === 'teacher'), [directory]);
  const parents = useMemo(() => directory.filter((d) => d.role === 'parent'), [directory]);

  const activePhase = getPhaseForGrade(grade);
  const homeLanguagesForGrade = useMemo(
    () =>
      subjects.filter(
        (s) => s.status !== 'inactive' && s.isHomeLanguage && s.phase === activePhase
      ),
    [subjects, activePhase]
  );
  const selectableSubjectsForCreate = useMemo(() => {
    const active = subjects.filter((s) => s.status !== 'inactive' && !s.isHomeLanguage);
    if (newRole === 'learner') {
      return active.filter((s) => s.phase === activePhase);
    }
    return active;
  }, [subjects, newRole, activePhase]);

  const streamsForCreateGrade = useMemo(
    () => resolvedStreams.filter((st) => st.grade === grade),
    [resolvedStreams, grade]
  );

  const handleGradeChangeForCreate = (nextGrade: string) => {
    setGrade(nextGrade);
    const phase = getPhaseForGrade(nextGrade);
    const matchingHls = subjects.filter(
      (s) => s.status !== 'inactive' && s.isHomeLanguage && s.phase === phase
    );
    const nextHl = matchingHls[0]?.id ?? '';
    setHomeLanguageId(nextHl);
    const matchingStreams = resolvedStreams.filter((st) => st.grade === nextGrade);
    if (matchingStreams.length > 0) {
      const firstStream = matchingStreams[0];
      setStreamId(firstStream.id);
      setSelectedSubjIds(computeLearnerSubjectsForStream(firstStream, undefined, subjects));
    } else {
      setStreamId('');
      const autoNonHl = computeLearnerSubjectsForGrade(
        nextGrade,
        undefined,
        [],
        subjects,
        gradeBundles
      );
      setSelectedSubjIds(autoNonHl);
    }
  };

  const handleStreamChangeForCreate = (nextStreamId: string) => {
    setStreamId(nextStreamId);
    const chosen = resolvedStreams.find((st) => st.id === nextStreamId);
    if (chosen) {
      setSelectedSubjIds(computeLearnerSubjectsForStream(chosen, undefined, subjects));
    } else {
      setSelectedSubjIds(
        computeLearnerSubjectsForGrade(grade, undefined, [], subjects, gradeBundles)
      );
    }
  };

  const filteredDirectory = useMemo(() => {
    return directory.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.username.toLowerCase().includes(q) ||
          (m.email ?? '').toLowerCase().includes(q) ||
          (m.grade ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [directory, roleFilter, search]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountMsg(null);
    setAccountError(null);
    setCreatedCredentials(null);
    setCopiedCreds(false);

    if (!fullName.trim()) {
      setAccountError('Full name is required.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAccountError('Please enter a valid login email address.');
      return;
    }
    if (initialPassword && initialPassword.length < 6) {
      setAccountError('Password must be at least 6 characters long.');
      return;
    }
    if (!initialPassword) {
      setAccountError('Please enter or generate an initial login password (min 6 characters).');
      return;
    }

    const username = generateUsername(fullName, newRole, grade);
    const schoolPhase = newRole === 'learner' ? getPhaseForGrade(grade) : undefined;
    const chosenStream =
      newRole === 'learner' ? resolvedStreams.find((st) => st.id === streamId) : undefined;
    const combinedSubjects =
      newRole === 'parent'
        ? []
        : newRole === 'teacher'
        ? Array.from(
            new Set([
              ...teacherAssignments.map((a) => a.subjectId),
              ...selectedSubjIds,
            ])
          ).slice(0, 100)
        : Array.from(
            new Set([
              ...selectedSubjIds,
              ...(homeLanguageId ? [homeLanguageId] : []),
            ])
          ).slice(0, 100);

    const teacherAssignedGrades =
      newRole === 'teacher' && teacherAssignments.length > 0
        ? Array.from(new Set(teacherAssignments.map((a) => a.grade))).join(', ')
        : 'Grade R-12';

    setCreatingAccount(true);
    try {
      await onCreateDirectoryMember(
        {
          authUid: '',
          email: cleanEmail,
          fullName: fullName.trim().slice(0, 120),
          username,
          role: newRole,
          ...(schoolPhase ? { schoolPhase } : {}),
          grade:
            newRole === 'learner'
              ? grade
              : newRole === 'teacher'
              ? teacherAssignedGrades
              : 'Parent',
          ...(newRole === 'learner' && chosenStream
            ? { streamId: chosenStream.id, streamName: chosenStream.name }
            : {}),
          ...(newRole === 'learner' && homeLanguageId ? { homeLanguageId } : {}),
          ...(newRole === 'teacher' ? { teachingAssignments: teacherAssignments } : {}),
          status: 'active',
          subjectIds: combinedSubjects,
          groupIds: selectedGroupIds.slice(0, 24),
          teacherIds: [],
          parentIds:
            newRole === 'learner' && linkedParentId
              ? (() => {
                  const p = parents.find((item) => item.id === linkedParentId || item.authUid === linkedParentId);
                  return Array.from(new Set([p?.authUid, p?.id, linkedParentId].filter((v): v is string => Boolean(v))));
                })()
              : [],
          childIds:
            newRole === 'parent'
              ? Array.from(
                  new Set(
                    linkedChildIds.flatMap((cid) => {
                      const c = learners.find((item) => item.id === cid || item.authUid === cid);
                      return [c?.id, c?.authUid, cid].filter((v): v is string => Boolean(v));
                    })
                  )
                )
              : [],
          mustChangePasscode: false,
          streakDays: 0,
          badges: [],
          createdByUid: profile.uid,
        },
        initialPassword
      );
      setCreatedCredentials({
        fullName: fullName.trim(),
        email: cleanEmail,
        password: initialPassword,
      });
      setAccountMsg(
        `Created ${newRole} login account for ${fullName.trim()} (${username} · ${cleanEmail}).`
      );
      setFullName('');
      setEmail('');
      setInitialPassword('');
      setTeacherAssignments([]);
      setLinkedParentId('');
      setLinkedChildIds([]);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setCreatingAccount(false);
    }
  };

  const openEditModal = (m: DirectoryMember) => {
    setEditingMember(m);
    setEditError(null);
    setPasswordNotice(null);
    setPasswordError(null);
    setEditCurrentPassword('');
    setEditNewPassword('');
    setShowEditPassword(false);
    setEditName(m.fullName);
    setEditEmail(m.email ?? '');
    setEditRole(m.role);
    setEditGrade(m.grade && GRADE_LEVELS.includes(m.grade as typeof GRADE_LEVELS[number]) ? m.grade : 'Grade 11');
    setEditStreamId(m.streamId ?? '');
    setEditHomeLangId(m.homeLanguageId ?? '');
    const matchedParent = parents.find(
      (p) => (m.parentIds ?? []).includes(p.id) || (p.authUid ? (m.parentIds ?? []).includes(p.authUid) : false)
    );
    setEditLinkedParentId(matchedParent?.id ?? m.parentIds?.[0] ?? '');
    const myKeys = new Set<string>([m.id, ...(m.authUid ? [m.authUid] : [])]);
    const matchedChildren = learners
      .filter(
        (l) =>
          (m.childIds ?? []).includes(l.id) ||
          (l.authUid ? (m.childIds ?? []).includes(l.authUid) : false) ||
          (l.parentIds ?? []).some((pid) => myKeys.has(pid))
      )
      .map((l) => l.id);
    setEditLinkedChildIds(Array.from(new Set(matchedChildren)));
    setEditSubjectIds((m.subjectIds ?? []).filter((id) => id !== m.homeLanguageId));
    setEditTeacherAssignments(m.teachingAssignments ?? []);
    setEditStatus(m.status);
  };

  const handleProvisionPasswordInEdit = async () => {
    if (!editingMember) return;
    setPasswordError(null);
    setPasswordNotice(null);
    const cleanEmail = editEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPasswordError('Enter a valid email address first.');
      return;
    }
    if (editNewPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onProvisionUserPassword(editingMember.id, cleanEmail, editNewPassword);
      setEditingMember((prev) => (prev ? { ...prev, email: cleanEmail, authUid: prev.authUid || 'linked' } : null));
      setPasswordNotice(`Created email/password login for ${cleanEmail} with password "${editNewPassword}".`);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not provision password login.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleChangePasswordInEdit = async () => {
    if (!editingMember) return;
    setPasswordError(null);
    setPasswordNotice(null);
    const cleanEmail = editEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPasswordError('Enter a valid email address first.');
      return;
    }
    if (!editCurrentPassword) {
      setPasswordError('Enter the current password to set a new password directly, or use Send Reset Email below.');
      return;
    }
    if (editNewPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onAdminChangeUserPassword(editingMember.id, cleanEmail, editCurrentPassword, editNewPassword);
      setEditCurrentPassword('');
      setPasswordNotice(`Password updated for ${cleanEmail}. New password: "${editNewPassword}".`);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update user password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSendResetInEdit = async () => {
    if (!editingMember) return;
    setPasswordError(null);
    setPasswordNotice(null);
    const cleanEmail = editEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPasswordError('Enter a valid email address to send a reset email.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onSendUserPasswordReset(cleanEmail);
      setPasswordNotice(`Password reset link sent to ${cleanEmail}.`);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to send reset email.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !editName.trim()) return;
    setEditError(null);
    const cleanEmail = editEmail.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEditError('Please enter a valid Google email address.');
      return;
    }
    setSavingEdit(true);
    try {
      const schoolPhase = editRole === 'learner' ? getPhaseForGrade(editGrade) : undefined;
      const chosenEditStream =
        editRole === 'learner' ? resolvedStreams.find((st) => st.id === editStreamId) : undefined;
      const finalSubjIds =
        editRole === 'parent'
          ? []
          : editRole === 'teacher'
          ? Array.from(
              new Set([
                ...editTeacherAssignments.map((a) => a.subjectId),
                ...editSubjectIds,
              ])
            ).slice(0, 100)
          : Array.from(
              new Set([
                ...editSubjectIds,
                ...(editHomeLangId ? [editHomeLangId] : []),
              ])
            ).slice(0, 100);
      const editTeacherGrade =
        editRole === 'teacher' && editTeacherAssignments.length > 0
          ? Array.from(new Set(editTeacherAssignments.map((a) => a.grade))).join(', ')
          : 'Grade R-12';
      const resolvedEditParentIds =
        editRole === 'learner' && editLinkedParentId
          ? (() => {
              const p = parents.find(
                (item) => item.id === editLinkedParentId || item.authUid === editLinkedParentId
              );
              return Array.from(
                new Set([p?.authUid, p?.id, editLinkedParentId].filter((v): v is string => Boolean(v)))
              );
            })()
          : editRole === 'learner'
          ? []
          : editingMember.parentIds ?? [];

      const resolvedEditChildIds =
        editRole === 'parent'
          ? Array.from(
              new Set(
                editLinkedChildIds.flatMap((cid) => {
                  const c = learners.find((item) => item.id === cid || item.authUid === cid);
                  return [c?.id, c?.authUid, cid].filter((v): v is string => Boolean(v));
                })
              )
            )
          : editRole === 'learner'
          ? []
          : editingMember.childIds ?? [];

      await onUpdateDirectoryMember(editingMember.id, {
        fullName: editName.trim().slice(0, 120),
        email: cleanEmail,
        role: editRole,
        grade:
          editRole === 'learner'
            ? editGrade
            : editRole === 'teacher'
            ? editTeacherGrade
            : 'Parent',
        ...(schoolPhase ? { schoolPhase } : {}),
        streamId: editRole === 'learner' ? chosenEditStream?.id ?? '' : '',
        streamName: editRole === 'learner' ? chosenEditStream?.name ?? '' : '',
        homeLanguageId: editRole === 'learner' ? editHomeLangId : '',
        parentIds: resolvedEditParentIds,
        childIds: resolvedEditChildIds,
        ...(editRole === 'teacher' ? { teachingAssignments: editTeacherAssignments } : {}),
        subjectIds: finalSubjIds,
        status: editStatus,
      });
      setEditingMember(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save account changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const parsedCsvPreview = useMemo(() => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length <= 1) return [];
    return lines
      .slice(1)
      .map((line) => {
        const cols = line.split(',').map((c) => c.trim());
        const [csvName = '', csvGrade = 'Grade 11', csvCodes = '', parentHint = ''] = cols;
        const codes = csvCodes
          .split(/[;|]/)
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean);
        const mapped = subjects.filter((s) => codes.includes(s.code.toUpperCase()));
        const hlSubj = mapped.find((s) => s.isHomeLanguage);
        const nonHlIds = mapped.filter((s) => !s.isHomeLanguage).map((s) => s.id);
        const targetGrade = csvGrade || 'Grade 11';
        const resolvedIds = computeLearnerSubjectsForGrade(
          targetGrade,
          hlSubj?.id,
          nonHlIds,
          subjects,
          gradeBundles
        );
        return {
          fullName: csvName,
          grade: targetGrade,
          homeLanguageId: hlSubj?.id,
          subjectIds: resolvedIds,
          parentHint,
        };
      })
      .filter((r) => r.fullName.length > 0);
  }, [csvText, subjects, gradeBundles]);

  const handleBulkImport = async () => {
    if (parsedCsvPreview.length === 0) return;
    setImporting(true);
    setBulkStatus(null);
    setBulkError(null);
    try {
      const count = await onBulkImportLearners(parsedCsvPreview);
      setBulkStatus(`Imported ${count} learner accounts into the Ithuteng directory.`);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Unable to import learners.');
    } finally {
      setImporting(false);
    }
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupError(null);
    if (!groupName.trim()) return;
    try {
      await onCreateGroup({
        name: groupName.trim().slice(0, 100),
        grade: groupGrade,
        description: groupDesc.trim().slice(0, 400),
        subjectIds: groupSubjectIds.slice(0, 100),
        teacherIds: Array.from(new Set([profile.uid, ...groupTeacherIds])).slice(0, 16),
        learnerIds: groupLearnerIds.slice(0, 100),
        createdByUid: profile.uid,
      });
      setGroupName('');
      setGroupDesc('');
      setGroupLearnerIds([]);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Unable to create study group.');
    }
  };

  const handleTransferLearners = async () => {
    if (!transferTargetId || transferLearnerIds.length === 0) return;
    const targetGroup = groups.find((g) => g.id === transferTargetId);
    if (!targetGroup) return;

    setGroupError(null);
    try {
      const mergedTarget = Array.from(
        new Set([...(targetGroup.learnerIds ?? []), ...transferLearnerIds])
      ).slice(0, 100);
      await onUpdateGroup(targetGroup.id, { learnerIds: mergedTarget });

      if (transferSourceId && transferSourceId !== transferTargetId) {
        const sourceGroup = groups.find((g) => g.id === transferSourceId);
        if (sourceGroup) {
          const remaining = (sourceGroup.learnerIds ?? []).filter(
            (id) => !transferLearnerIds.includes(id)
          );
          await onUpdateGroup(sourceGroup.id, { learnerIds: remaining });
        }
      }

      setTransferNotice(
        `Moved ${transferLearnerIds.length} learner(s) to "${targetGroup.name}" without duplicates.`
      );
      setTransferLearnerIds([]);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Unable to transfer learners.');
    }
  };

  const attendanceRoster = useMemo(() => {
    if (!attGroupId) return learners;
    const grp = groups.find((g) => g.id === attGroupId);
    if (!grp) return learners;
    return learners.filter(
      (l) => grp.learnerIds?.includes(l.id) || (l.authUid && grp.learnerIds?.includes(l.authUid))
    );
  }, [attGroupId, groups, learners]);

  const handleSubmitAttendance = async () => {
    setAttSaved(false);
    setAttError(null);
    if (!attSubjectId) {
      setAttError('Please select a subject or general session before saving attendance.');
      return;
    }
    if (attendanceRoster.length === 0) {
      setAttError('No learners available in the selected roster.');
      return;
    }
    setAttSaving(true);
    try {
      const payload: Array<Omit<AttendanceRecord, 'id' | 'createdAt'>> = attendanceRoster.map((l) => {
        const entry = attStatuses[l.id] ?? { status: 'present', notes: '' };
        const resolvedParents = Array.from(
          new Set(
            (l.parentIds ?? []).flatMap((pid) => {
              const parentMember = directory.find((d) => d.id === pid || d.authUid === pid);
              if (!parentMember) return [pid];
              return parentMember.authUid ? [parentMember.authUid, parentMember.id] : [parentMember.id];
            })
          )
        ).filter(Boolean);
        return {
          date: attDate,
          groupId: attGroupId,
          subjectId: attSubjectId,
          learnerUid: l.authUid || l.id,
          learnerName: l.fullName,
          parentUids: resolvedParents,
          status: entry.status,
          notes: entry.notes.slice(0, 300),
          recordedByUid: profile.uid,
        };
      });
      await onRecordAttendance(payload);
      setAttSaved(true);
    } catch (err) {
      setAttError(err instanceof Error ? err.message : 'Unable to save attendance register.');
    } finally {
      setAttSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            People, Study Groups & Attendance
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Provision Learner, Teacher, and Parent accounts, import CSV cohorts, manage study groups, and log session attendance.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 bg-slate-100 p-1 rounded-xl">
          {[
            { id: 'directory' as const, label: 'Accounts', icon: Users },
            ...(isAdmin ? [{ id: 'bulk' as const, label: 'Bulk CSV', icon: Upload }] : []),
            { id: 'groups' as const, label: 'Study Groups', icon: Layers },
            { id: 'attendance' as const, label: 'Attendance', icon: CalendarCheck },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === t.id ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* DIRECTORY & ACCOUNT PROVISIONING */}
      {subTab === 'directory' && (
        <div className="space-y-6">
          {isAdmin && (
            <form
              onSubmit={handleCreateAccount}
              className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#2457A6]" />
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Create Institutional Account (No Self-Registration)
                </h2>
              </div>

              {accountMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs space-y-2">
                  <p className="font-medium">{accountMsg}</p>
                  {createdCredentials && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-2">
                      <span className="font-mono text-[#26334A]">
                        Email: <strong>{createdCredentials.email}</strong> · Password:{' '}
                        <strong>{createdCredentials.password}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(
                            `Ithuteng Portal Login (${createdCredentials.fullName})\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}`
                          );
                          setCopiedCreds(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedCreds ? 'Copied!' : 'Copy Credentials'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {accountError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-2.5 text-xs">
                  {accountError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name (e.g. Nomsa Zulu)"
                  className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Login email (e.g. nomsa@ithuteng.co.za)"
                  className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white"
                >
                  <option value="learner">Learner</option>
                  <option value="teacher">Teacher</option>
                  <option value="parent">Parent</option>
                  <option value="admin">Administrator</option>
                </select>
                {newRole === 'learner' && (
                  <select
                    value={grade}
                    onChange={(e) => handleGradeChangeForCreate(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white"
                  >
                    {GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>
                        {g} ({getPhaseForGrade(g)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Password Creation & Generator Row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center bg-[#F6F8FC] border border-slate-200 rounded-xl p-3.5">
                <div className="lg:col-span-6">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Initial Login Password (Min 6 characters)
                  </label>
                  <div className="relative">
                    <input
                      type={showCreatePassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={initialPassword}
                      onChange={(e) => setInitialPassword(e.target.value)}
                      placeholder="Enter or click Generate Password"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-10 py-2 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePassword((p) => !p)}
                      aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-3 flex items-end pt-4 lg:pt-5 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInitialPassword(generateStrongPassword(12));
                      setShowCreatePassword(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#2457A6] bg-white text-[#2457A6] text-xs font-semibold hover:bg-[#EBF2FC] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Generate Password</span>
                  </button>
                </div>
                {newRole === 'learner' && (
                  <div className="lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Link Parent (Optional)
                    </label>
                    <select
                      value={linkedParentId}
                      onChange={(e) => setLinkedParentId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      <option value="">None</option>
                      {parents.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {newRole === 'learner' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Academic Stream for {grade} (Auto-assigns compulsory &amp; stream subjects)
                    </label>
                    <select
                      value={streamId}
                      onChange={(e) => handleStreamChangeForCreate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
                    >
                      <option value="">
                        {streamsForCreateGrade.length > 0
                          ? 'Custom / Grade Bundle Default'
                          : `Default ${grade} Bundle (No streams for this grade)`}
                      </option>
                      {streamsForCreateGrade.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      Home Language (Selected Separately)
                    </label>
                    <select
                      value={homeLanguageId}
                      onChange={(e) => setHomeLanguageId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
                    >
                      <option value="">Select Home Language...</option>
                      {homeLanguagesForGrade.map((hl) => (
                        <option key={hl.id} value={hl.id}>
                          {hl.name} ({hl.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2 bg-[#F6F8FC] border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#26334A]">
                        Assigned Subjects Preview ({selectedSubjIds.length} non-HL{homeLanguageId ? ' + Home Language' : ''})
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowManualSubjectsCreate((v) => !v)}
                        className="text-xs font-medium text-[#2457A6] hover:underline cursor-pointer"
                      >
                        {showManualSubjectsCreate ? 'Hide manual overrides' : 'Adjust subjects manually'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedSubjIds.map((id) => {
                        const subj = subjects.find((s) => s.id === id);
                        return (
                          <span
                            key={id}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-[#26334A]"
                          >
                            {subj ? `${subj.name} (${subj.code})` : id}
                          </span>
                        );
                      })}
                    </div>
                    {showManualSubjectsCreate && (
                      <div className="flex flex-wrap gap-3 max-h-40 overflow-y-auto border-t border-slate-200 pt-2.5">
                        {selectableSubjectsForCreate.map((s) => (
                          <label key={s.id} className="inline-flex items-center gap-1.5 text-xs text-[#26334A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedSubjIds.includes(s.id)}
                              onChange={() =>
                                setSelectedSubjIds((prev) =>
                                  prev.includes(s.id)
                                    ? prev.filter((x) => x !== s.id)
                                    : [...prev, s.id]
                                )
                              }
                            />
                            <span>
                              {s.name} ({s.code})
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {newRole === 'teacher' && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div>
                    <p className="text-xs font-semibold text-[#26334A]">
                      Assign Teacher to Grade &amp; Subject (e.g. Grade 10 Mathematics)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Learners enrolled in that Grade and Subject will automatically appear under this teacher.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <select
                      value={assignDraftGrade}
                      onChange={(e) => {
                        const nextG = e.target.value;
                        setAssignDraftGrade(nextG);
                        const phase = getPhaseForGrade(nextG);
                        const match = subjects.find(
                          (s) => s.status === 'active' && (s.grades.includes(nextG) || s.phase === phase)
                        );
                        if (match) setAssignDraftSubjectId(match.id);
                      }}
                      className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      {GRADE_LEVELS.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                    <select
                      value={assignDraftSubjectId}
                      onChange={(e) => setAssignDraftSubjectId(e.target.value)}
                      className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      {subjects
                        .filter(
                          (s) =>
                            s.status === 'active' &&
                            (s.grades.includes(assignDraftGrade) || s.phase === getPhaseForGrade(assignDraftGrade))
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const subj = subjects.find((s) => s.id === assignDraftSubjectId);
                        if (!subj) return;
                        setTeacherAssignments((prev) => {
                          if (prev.some((a) => a.grade === assignDraftGrade && a.subjectId === subj.id)) {
                            return prev;
                          }
                          return [
                            ...prev,
                            { grade: assignDraftGrade, subjectId: subj.id, subjectName: subj.name },
                          ];
                        });
                      }}
                      className="sm:col-span-3 px-3.5 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] cursor-pointer"
                    >
                      + Assign Subject
                    </button>
                  </div>
                  {teacherAssignments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {teacherAssignments.map((a) => {
                        const matchedCount = learners.filter(
                          (l) => l.grade === a.grade && (l.subjectIds ?? []).includes(a.subjectId)
                        ).length;
                        return (
                          <span
                            key={`${a.grade}-${a.subjectId}`}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#EBF2FC] text-[#2457A6] text-xs font-medium"
                          >
                            <span>
                              {a.grade} · {a.subjectName || a.subjectId} ({matchedCount} learners)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setTeacherAssignments((prev) =>
                                  prev.filter(
                                    (item) => !(item.grade === a.grade && item.subjectId === a.subjectId)
                                  )
                                )
                              }
                              className="text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {newRole === 'parent' && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-[#26334A]">
                    Link Children (Learners) to This Parent ({linkedChildIds.length} selected)
                  </p>
                  {learners.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto bg-[#F6F8FC] border border-slate-200 rounded-xl p-3">
                      {learners.map((l) => {
                        const checked = linkedChildIds.includes(l.id);
                        return (
                          <label key={l.id} className="flex items-center gap-2 text-xs text-[#26334A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setLinkedChildIds((prev) =>
                                  prev.includes(l.id) ? prev.filter((id) => id !== l.id) : [...prev, l.id]
                                )
                              }
                            />
                            <span className="truncate">
                              {l.fullName} ({l.grade || 'CAPS'})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Create learner accounts first or link them later from Edit.</p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-500">
                  Username preview:{' '}
                  <span className="font-mono text-[#2457A6]">
                    {fullName.trim() ? generateUsername(fullName, newRole, grade) : 'flastname.gr11'}
                  </span>{' '}
                  · Google login works immediately when email is provisioned.
                </p>
                <button
                  type="submit"
                  disabled={creatingAccount}
                  className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60"
                >
                  {creatingAccount ? 'Creating Account...' : 'Create Account'}
                </button>
              </div>
            </form>
          )}

          {/* Directory Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'learner', 'teacher', 'parent', 'admin'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                      roleFilter === r
                        ? 'bg-[#2457A6] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {r === 'all' ? `All (${directory.length})` : r.charAt(0).toUpperCase() + r.slice(1)}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, username, grade..."
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm w-full sm:w-64"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs text-slate-500">
                    <th className="py-2.5 pr-4">Full Name</th>
                    <th className="py-2.5 pr-4">Login Email / Username</th>
                    <th className="py-2.5 pr-4">Role · Grade · Phase</th>
                    <th className="py-2.5 pr-4">Passcode</th>
                    <th className="py-2.5 pr-4">Status</th>
                    {isAdmin && <th className="py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDirectory.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 pr-4 font-medium text-[#26334A]">
                        <p>{m.fullName}</p>
                        {m.role === 'learner' && (
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {m.streamName ? `${m.streamName} · ` : ''}
                            {(m.subjectIds ?? []).length} subjects
                            {m.homeLanguageId
                              ? ` · HL: ${subjects.find((s) => s.id === m.homeLanguageId)?.code ?? 'Set'}`
                              : ''}
                            {(() => {
                              const linkedP = parents.find(
                                (p) =>
                                  (m.parentIds ?? []).includes(p.id) ||
                                  (p.authUid ? (m.parentIds ?? []).includes(p.authUid) : false)
                              );
                              return linkedP ? ` · Parent: ${linkedP.fullName}` : '';
                            })()}
                          </p>
                        )}
                        {m.role === 'parent' && (
                          <p className="text-[11px] text-[#25A89A]">
                            {(() => {
                              const myKeys = new Set<string>([m.id, ...(m.authUid ? [m.authUid] : [])]);
                              const childrenNames = learners
                                .filter(
                                  (l) =>
                                    (m.childIds ?? []).includes(l.id) ||
                                    (l.authUid ? (m.childIds ?? []).includes(l.authUid) : false) ||
                                    (l.parentIds ?? []).some((pid) => myKeys.has(pid))
                                )
                                .map((l) => l.fullName);
                              return childrenNames.length > 0
                                ? `Linked child: ${childrenNames.join(', ')}`
                                : 'No linked learner yet — click Edit to link';
                            })()}
                          </p>
                        )}
                        {m.role === 'teacher' && (m.teachingAssignments?.length ?? 0) > 0 && (
                          <p className="text-[11px] text-[#2457A6]">
                            {m.teachingAssignments!
                              .map((a) => `${a.grade} ${a.subjectName || a.subjectId}`)
                              .join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        <p className="font-mono">{m.username}</p>
                        {m.email && <p className="text-[11px] text-slate-500">{m.email}</p>}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {m.role} {m.grade ? `· ${m.grade}` : ''}
                        {m.schoolPhase ? ` · ${m.schoolPhase}` : ''}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {m.authUid
                          ? 'Email/Password Ready'
                          : m.mustChangePasscode
                          ? m.tempPasscodeHint || 'Invite pending'
                          : 'Google / Invite'}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        <span
                          className={
                            m.status === 'active'
                              ? 'text-emerald-700 font-medium'
                              : m.status === 'restricted'
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-400 font-medium'
                          }
                        >
                          {m.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              title="Edit user details & subjects"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              title="Create or change user password"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs text-[#2457A6] hover:bg-[#EBF2FC] cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Password</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateDirectoryMember(m.id, {
                                  status: m.status === 'restricted' ? 'active' : 'restricted',
                                })
                              }
                              title={m.status === 'restricted' ? 'Lift restriction' : 'Restrict access'}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs text-amber-700 hover:bg-amber-50 cursor-pointer"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              <span>{m.status === 'restricted' ? 'Unrestrict' : 'Restrict'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateDirectoryMember(m.id, {
                                  status: m.status === 'active' ? 'inactive' : 'active',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {m.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteDirectoryMember(m.id)}
                              aria-label="Remove account"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Edit User Modal */}
          {editingMember && (
            <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
              <form
                onSubmit={handleSaveEdit}
                className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-bold text-lg text-[#26334A]">
                    Edit Institutional Account — {editingMember.fullName}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingMember(null)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-700"
                  >
                    Close
                  </button>
                </div>

                {editError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2 text-xs">
                    {editError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Google Email (for Login Invite)</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="user@gmail.com"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Role</label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as UserRole)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      <option value="learner">Learner</option>
                      <option value="teacher">Teacher</option>
                      <option value="parent">Parent</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Account Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      <option value="active">Active</option>
                      <option value="restricted">Restricted</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                {editRole === 'learner' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-100 pt-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Grade & Phase ({getPhaseForGrade(editGrade)})
                      </label>
                      <select
                        value={editGrade}
                        onChange={(e) => {
                          const g = e.target.value;
                          setEditGrade(g);
                          const p = getPhaseForGrade(g);
                          const hls = subjects.filter(
                            (s) => s.status !== 'inactive' && s.isHomeLanguage && s.phase === p
                          );
                          if (hls.length > 0 && !hls.some((s) => s.id === editHomeLangId)) {
                            setEditHomeLangId(hls[0].id);
                          }
                          const matchingStreams = resolvedStreams.filter((st) => st.grade === g);
                          if (matchingStreams.length > 0) {
                            setEditStreamId(matchingStreams[0].id);
                            setEditSubjectIds(
                              computeLearnerSubjectsForStream(matchingStreams[0], undefined, subjects)
                            );
                          } else {
                            setEditStreamId('');
                            setEditSubjectIds(
                              computeLearnerSubjectsForGrade(g, undefined, [], subjects, gradeBundles)
                            );
                          }
                        }}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        {GRADE_LEVELS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Academic Stream
                      </label>
                      <select
                        value={editStreamId}
                        onChange={(e) => {
                          const nextStId = e.target.value;
                          setEditStreamId(nextStId);
                          const st = resolvedStreams.find((item) => item.id === nextStId);
                          if (st) {
                            setEditSubjectIds(computeLearnerSubjectsForStream(st, undefined, subjects));
                          }
                        }}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="">Custom / Grade Bundle</option>
                        {resolvedStreams
                          .filter((st) => st.grade === editGrade)
                          .map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Home Language (Separate)
                      </label>
                      <select
                        value={editHomeLangId}
                        onChange={(e) => setEditHomeLangId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="">Select Home Language...</option>
                        {subjects
                          .filter(
                            (s) =>
                              s.status !== 'inactive' &&
                              s.isHomeLanguage &&
                              s.phase === getPhaseForGrade(editGrade)
                          )
                          .map((hl) => (
                            <option key={hl.id} value={hl.id}>
                              {hl.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Linked Parent / Guardian
                      </label>
                      <select
                        value={editLinkedParentId}
                        onChange={(e) => setEditLinkedParentId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="">None linked</option>
                        {parents.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.fullName} {p.email ? `(${p.email})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {editRole === 'parent' && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-[#26334A]">
                      Linked Children ({editLinkedChildIds.length} selected)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto bg-[#F6F8FC] border border-slate-200 rounded-xl p-3">
                      {learners.map((l) => {
                        const checked = editLinkedChildIds.includes(l.id);
                        return (
                          <label key={l.id} className="flex items-center gap-2 text-xs text-[#26334A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEditLinkedChildIds((prev) =>
                                  prev.includes(l.id) ? prev.filter((id) => id !== l.id) : [...prev, l.id]
                                )
                              }
                            />
                            <span className="truncate">
                              {l.fullName} ({l.grade || 'CAPS'})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {editRole === 'teacher' && (
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-[#26334A]">
                      Assigned (Grade, Subject) Classes
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <select
                        value={editAssignGrade}
                        onChange={(e) => setEditAssignGrade(e.target.value)}
                        className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                      >
                        {GRADE_LEVELS.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                      <select
                        value={editAssignSubjectId}
                        onChange={(e) => setEditAssignSubjectId(e.target.value)}
                        className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                      >
                        {subjects
                          .filter((s) => s.status === 'active')
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.code})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const subj = subjects.find((s) => s.id === editAssignSubjectId);
                          if (!subj) return;
                          setEditTeacherAssignments((prev) => {
                            if (prev.some((a) => a.grade === editAssignGrade && a.subjectId === subj.id)) {
                              return prev;
                            }
                            return [
                              ...prev,
                              { grade: editAssignGrade, subjectId: subj.id, subjectName: subj.name },
                            ];
                          });
                        }}
                        className="sm:col-span-3 px-3 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] cursor-pointer"
                      >
                        + Add Class
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {editTeacherAssignments.map((a) => (
                        <span
                          key={`${a.grade}-${a.subjectId}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium"
                        >
                          <span>{a.grade} · {a.subjectName || a.subjectId}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditTeacherAssignments((prev) =>
                                prev.filter(
                                  (item) => !(item.grade === a.grade && item.subjectId === a.subjectId)
                                )
                              )
                            }
                            className="hover:text-red-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {editRole === 'learner' && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <p className="text-xs font-medium text-slate-600">
                      Assigned Subjects ({editSubjectIds.length} non-HL selected)
                    </p>
                    <div className="flex flex-wrap gap-3 max-h-40 overflow-y-auto border border-slate-100 rounded-xl p-3">
                      {subjects
                        .filter(
                          (s) =>
                            s.status !== 'inactive' &&
                            !s.isHomeLanguage &&
                            s.phase === getPhaseForGrade(editGrade)
                        )
                        .map((s) => (
                          <label key={s.id} className="inline-flex items-center gap-1.5 text-xs text-[#26334A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editSubjectIds.includes(s.id)}
                              onChange={() =>
                                setEditSubjectIds((prev) =>
                                  prev.includes(s.id)
                                    ? prev.filter((x) => x !== s.id)
                                    : [...prev, s.id]
                                )
                              }
                            />
                            <span>
                              {s.name} ({s.code})
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}

                {/* Password Management Section Inside Edit Modal */}
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#2457A6]" />
                      <h3 className="font-display font-semibold text-sm text-[#26334A]">
                        Login Password Management
                      </h3>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500">
                      {editingMember.authUid ? 'Auth login linked' : 'No password login linked yet'}
                    </span>
                  </div>

                  {passwordNotice && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3.5 py-2 text-xs">
                      {passwordNotice}
                    </div>
                  )}

                  {passwordError && (
                    <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2 text-xs">
                      {passwordError}
                    </div>
                  )}

                  <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-3.5 space-y-3">
                    {editingMember.authUid && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Current Password (required for direct change)
                        </label>
                        <input
                          type={showEditPassword ? 'text' : 'password'}
                          value={editCurrentPassword}
                          onChange={(e) => setEditCurrentPassword(e.target.value)}
                          placeholder="Enter user's existing password"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-7">
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          {editingMember.authUid ? 'New Password (Min 6 characters)' : 'Set Initial Password (Min 6 characters)'}
                        </label>
                        <div className="relative">
                          <input
                            type={showEditPassword ? 'text' : 'password'}
                            value={editNewPassword}
                            onChange={(e) => setEditNewPassword(e.target.value)}
                            placeholder="Enter or generate password"
                            className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-9 py-2 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEditPassword((p) => !p)}
                            aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="sm:col-span-5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditNewPassword(generateStrongPassword(12));
                            setShowEditPassword(true);
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#2457A6] bg-white text-[#2457A6] text-xs font-semibold hover:bg-[#EBF2FC] cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Generate</span>
                        </button>
                        {editNewPassword && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(editNewPassword);
                              setPasswordNotice('Password copied to clipboard.');
                            }}
                            title="Copy password"
                            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-[#2457A6] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!editingMember.authUid ? (
                        <button
                          type="button"
                          disabled={passwordBusy}
                          onClick={() => void handleProvisionPasswordInEdit()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25A89A] text-white text-xs font-medium hover:bg-[#1E8E82] disabled:opacity-60 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{passwordBusy ? 'Creating...' : 'Create Login & Set Password'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={passwordBusy}
                          onClick={() => void handleChangePasswordInEdit()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{passwordBusy ? 'Updating...' : 'Change Password'}</span>
                        </button>
                      )}

                      {editEmail.trim() && (
                        <button
                          type="button"
                          disabled={passwordBusy}
                          onClick={() => void handleSendResetInEdit()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Send Password Reset Email</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingMember(null)}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* BULK CSV IMPORT */}
      {subTab === 'bulk' && isAdmin && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Bulk Learner CSV Import
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload or paste CSV lines (`fullName,grade,subjectCodes,parentUsername`). Usernames and temporary passcodes are generated automatically.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-[#2457A6] hover:bg-slate-50 cursor-pointer shrink-0">
              <Download className="w-3.5 h-3.5" />
              <span>Upload .CSV File</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setCsvText(reader.result);
                  };
                  reader.readAsText(file);
                }}
              />
            </label>
          </div>

          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={6}
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-xs"
          />

          {bulkStatus && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-xs">
              {bulkStatus}
            </div>
          )}

          {bulkError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-2.5 text-xs">
              {bulkError}
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-slate-600 tabular-nums">
              Ready to import <span className="font-semibold">{parsedCsvPreview.length}</span> learner(s).
            </p>
            <button
              type="button"
              disabled={importing || parsedCsvPreview.length === 0}
              onClick={() => void handleBulkImport()}
              className="px-5 py-2.5 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer disabled:opacity-50"
            >
              {importing ? 'Importing...' : `Import ${parsedCsvPreview.length} Learners`}
            </button>
          </div>
        </div>
      )}

      {/* STUDY GROUPS */}
      {subTab === 'groups' && (
        <div className="space-y-6">
          {/* Teacher Learner Load Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {teachers.map((t) => {
              const assignedGroups = groups.filter(
                (g) => g.teacherIds?.includes(t.id) || (t.authUid && g.teacherIds?.includes(t.authUid))
              );
              const learnerSet = new Set<string>();
              assignedGroups.forEach((g) => g.learnerIds?.forEach((lid) => learnerSet.add(lid)));
              return (
                <div key={t.id} className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-sm font-semibold text-[#26334A]">{t.fullName}</p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {assignedGroups.length} group(s) · {learnerSet.size} learners
                  </p>
                </div>
              );
            })}
          </div>

          {/* Group List & Transfer Tool */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              {groups.map((g) => {
                const isManaging = managingGroupId === g.id;
                return (
                  <div key={g.id} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display font-semibold text-base text-[#26334A]">
                          {g.name}
                        </h3>
                        <p className="text-xs text-[#25A89A] font-medium">
                          {g.grade} · {g.learnerIds?.length ?? 0} learners · {g.teacherIds?.length ?? 0} teachers
                        </p>
                        {g.description && (
                          <p className="text-xs text-slate-600 mt-1">{g.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => setManagingGroupId(isManaging ? null : g.id)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#2457A6] hover:bg-[#EBF2FC] cursor-pointer"
                            >
                              {isManaging ? 'Done' : 'Add / Remove Members'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteGroup(g.id)}
                              aria-label="Delete group"
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isManaging && isAdmin && (
                      <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <p className="text-xs font-semibold text-[#26334A] mb-1.5">
                              Learners in Group
                            </p>
                            <div className="max-h-40 overflow-y-auto space-y-1 bg-white border border-slate-200 rounded-lg p-2.5">
                              {learners.map((l) => {
                                const inGroup = (g.learnerIds ?? []).includes(l.id) || Boolean(l.authUid && g.learnerIds?.includes(l.authUid));
                                return (
                                  <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inGroup}
                                      onChange={() => {
                                        const current = g.learnerIds ?? [];
                                        const next = inGroup
                                          ? current.filter((id) => id !== l.id && id !== l.authUid)
                                          : Array.from(new Set([...current, l.id]));
                                        void onUpdateGroup(g.id, { learnerIds: next });
                                      }}
                                    />
                                    <span>{l.fullName} ({l.grade})</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#26334A] mb-1.5">
                              Teachers in Group
                            </p>
                            <div className="max-h-40 overflow-y-auto space-y-1 bg-white border border-slate-200 rounded-lg p-2.5">
                              {teachers.map((t) => {
                                const tKey = t.authUid || t.id;
                                const inGroup = (g.teacherIds ?? []).includes(t.id) || (g.teacherIds ?? []).includes(tKey);
                                return (
                                  <label key={t.id} className="flex items-center gap-2 text-xs cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inGroup}
                                      onChange={() => {
                                        const current = g.teacherIds ?? [];
                                        const next = inGroup
                                          ? current.filter((id) => id !== t.id && id !== t.authUid)
                                          : Array.from(new Set([...current, tKey]));
                                        void onUpdateGroup(g.id, { teacherIds: next });
                                      }}
                                    />
                                    <span>{t.fullName}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-slate-100 pt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                      {(g.learnerIds ?? []).map((lid) => {
                        const found = learners.find((l) => l.id === lid || l.authUid === lid);
                        return (
                          <span key={lid} className="inline-flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-lg">
                            <span>{found ? found.fullName : lid}</span>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = (g.learnerIds ?? []).filter((id) => id !== lid);
                                  void onUpdateGroup(g.id, { learnerIds: next });
                                }}
                                aria-label={`Remove ${found?.fullName || lid}`}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-5 space-y-6">
              {/* Create New Study Group */}
              <form
                onSubmit={handleCreateGroupSubmit}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <h2 className="font-display font-semibold text-base text-[#26334A]">
                  Create Study Group
                </h2>
                {groupError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2 text-xs">
                    {groupError}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name (e.g. Grade 12 Maths Morning)"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
                <select
                  value={groupGrade}
                  onChange={(e) => setGroupGrade(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
                >
                  {[...GRADE_LEVELS, 'All Grades'].map(
                    (gr) => (
                      <option key={gr} value={gr}>
                        {gr}
                      </option>
                    )
                  )}
                </select>
                <textarea
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  rows={2}
                  placeholder="Group focus or schedule..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-500">Assign Learners</p>
                  <div className="max-h-32 overflow-y-auto border border-slate-100 rounded-xl p-2.5 space-y-1">
                    {learners.map((l) => (
                      <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={groupLearnerIds.includes(l.id)}
                          onChange={() =>
                            setGroupLearnerIds((prev) =>
                              prev.includes(l.id)
                                ? prev.filter((x) => x !== l.id)
                                : [...prev, l.id]
                            )
                          }
                        />
                        <span>
                          {l.fullName} ({l.grade})
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
                >
                  Save Group
                </button>
              </form>

              {/* Transfer Learners Between Groups */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#25A89A]" />
                  <h2 className="font-display font-semibold text-base text-[#26334A]">
                    Move Learners Between Groups
                  </h2>
                </div>
                {transferNotice && (
                  <p className="text-xs text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2">
                    {transferNotice}
                  </p>
                )}
                <select
                  value={transferSourceId}
                  onChange={(e) => setTransferSourceId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                >
                  <option value="">From group (Optional — keeps current if empty)</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                >
                  <option value="">Target group...</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <div className="max-h-32 overflow-y-auto border border-slate-100 rounded-xl p-2.5 space-y-1">
                  {learners.map((l) => (
                    <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={transferLearnerIds.includes(l.id)}
                        onChange={() =>
                          setTransferLearnerIds((prev) =>
                            prev.includes(l.id)
                              ? prev.filter((x) => x !== l.id)
                              : [...prev, l.id]
                          )
                        }
                      />
                      <span>{l.fullName}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!transferTargetId || transferLearnerIds.length === 0}
                  onClick={() => void handleTransferLearners()}
                  className="w-full py-2.5 rounded-xl bg-[#25A89A] text-white text-sm font-medium hover:bg-[#1E8E82] cursor-pointer disabled:opacity-50"
                >
                  Transfer Selected Learners
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ATTENDANCE REGISTER */}
      {subTab === 'attendance' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Session Date</label>
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Subject</label>
              <select
                value={attSubjectId}
                onChange={(e) => setAttSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
              >
                <option value="general">General / Daily Register</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Study Group</label>
              <select
                value={attGroupId}
                onChange={(e) => setAttGroupId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
              >
                <option value="">All Learners</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {attSaved && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Attendance register saved and synced to parent & analytics dashboards.</span>
            </div>
          )}

          {attError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-2.5 text-xs">
              {attError}
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {attendanceRoster.map((learner) => {
              const current = attStatuses[learner.id] ?? { status: 'present', notes: '' };
              return (
                <div
                  key={learner.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-medium text-[#26334A]">{learner.fullName}</p>
                    <p className="text-xs text-slate-500">{learner.grade}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(['present', 'late', 'absent'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setAttStatuses((prev) => ({
                            ...prev,
                            [learner.id]: { ...current, status: st },
                          }))
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                          current.status === st
                            ? st === 'present'
                              ? 'bg-emerald-600 text-white'
                              : st === 'late'
                              ? 'bg-amber-500 text-white'
                              : 'bg-red-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {st.charAt(0).toUpperCase() + st.slice(1)}
                      </button>
                    ))}
                    <input
                      type="text"
                      value={current.notes}
                      onChange={(e) =>
                        setAttStatuses((prev) => ({
                          ...prev,
                          [learner.id]: { ...current, notes: e.target.value },
                        }))
                      }
                      placeholder="Optional note..."
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs w-44"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <span className="text-xs text-slate-500 tabular-nums">
              Total logged records in database: {attendance.length}
            </span>
            <button
              type="button"
              disabled={attSaving}
              onClick={() => void handleSubmitAttendance()}
              className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {attSaving ? 'Saving...' : 'Save Attendance Register'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
