import React, { useMemo, useState } from 'react';
import {
  Clock,
  Plus,
  Trash2,
  Calendar,
  Edit3,
  MapPin,
  FileText,
  LayoutGrid,
  List,
  Bell,
} from 'lucide-react';
import type {
  CurriculumConfig,
  DirectoryMember,
  SchoolPhase,
  Subject,
  TimetableSlot,
  UserProfile,
} from '../types/lms';
import { GRADE_LEVELS, SCHOOL_PHASES, getPhaseForGrade } from '../data/capsCurriculum';

interface TimetableViewProps {
  profile: UserProfile;
  subjects: Subject[];
  directory: DirectoryMember[];
  timetableSlots: TimetableSlot[];
  curriculumConfig: CurriculumConfig | null;
  onCreateSlot: (slot: Omit<TimetableSlot, 'id' | 'createdByUid' | 'createdAt'>) => Promise<void>;
  onUpdateSlot?: (id: string, updates: Partial<TimetableSlot>) => Promise<void>;
  onDeleteSlot: (id: string) => Promise<void>;
}

const DAYS: TimetableSlot['dayOfWeek'][] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function getTodayDayName(): TimetableSlot['dayOfWeek'] | null {
  const idx = new Date().getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  if (idx >= 1 && idx <= 6) return DAYS[idx - 1];
  return null;
}

const PHASE_CARD_STYLES: Record<SchoolPhase, string> = {
  Foundation: 'bg-amber-50/70 border-amber-200',
  Intermediate: 'bg-teal-50/70 border-teal-200',
  Senior: 'bg-indigo-50/70 border-indigo-200',
  FET: 'bg-[#EBF2FC] border-blue-200',
};

export function TimetableView({
  profile,
  subjects,
  directory,
  timetableSlots,
  curriculumConfig,
  onCreateSlot,
  onUpdateSlot,
  onDeleteSlot,
}: TimetableViewProps) {
  const isStaff = profile.role === 'admin' || profile.role === 'teacher';
  const isParent = profile.role === 'parent';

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

  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const activeChild =
    parentChildren.find((c) => c.id === selectedChildId) ?? parentChildren[0] ?? null;

  const [viewMode, setViewMode] = useState<'calendar' | 'agenda'>('calendar');
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | SchoolPhase>('ALL');
  const [gradeFilter, setGradeFilter] = useState<string>(
    profile.role === 'learner' && profile.grade ? profile.grade : 'ALL'
  );
  const [dayFilter, setDayFilter] = useState<'ALL' | TimetableSlot['dayOfWeek']>('ALL');

  const [showForm, setShowForm] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [newDay, setNewDay] = useState<TimetableSlot['dayOfWeek']>('Monday');
  const [newStart, setNewStart] = useState('10:30');
  const [newEnd, setNewEnd] = useState('11:30');
  const [newGrade, setNewGrade] = useState<string>('Grade 11');
  const [newSubjectId, setNewSubjectId] = useState<string>(subjects[0]?.id ?? 'subj-math');
  const [newTeacherName, setNewTeacherName] = useState<string>(profile.fullName);
  const [newRoom, setNewRoom] = useState<string>('Lawley Room 1');
  const [newInstructions, setNewInstructions] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const todayName = getTodayDayName();

  const teachers = useMemo(
    () => directory.filter((m) => m.role === 'teacher' || m.role === 'admin'),
    [directory]
  );

  const learnerSubjectSet = useMemo(() => {
    const ids = new Set<string>(profile.subjectIds ?? []);
    if (profile.homeLanguageId) ids.add(profile.homeLanguageId);
    return ids;
  }, [profile.subjectIds, profile.homeLanguageId]);

  const childSubjectSet = useMemo(() => {
    if (!activeChild) return new Set<string>();
    const ids = new Set<string>(activeChild.subjectIds ?? []);
    if (activeChild.homeLanguageId) ids.add(activeChild.homeLanguageId);
    return ids;
  }, [activeChild]);

  const activeSubjectsForSelectedGrade = useMemo(() => {
    const active = subjects.filter((s) => s.status === 'active');
    const gradeMatch = active.filter(
      (s) => !s.grades?.length || s.grades.includes(newGrade)
    );
    const others = active.filter((s) => !gradeMatch.some((g) => g.id === s.id));
    return [...gradeMatch, ...others];
  }, [subjects, newGrade]);

  const filteredSlots = useMemo(() => {
    return timetableSlots
      .filter((slot) => {
        if (profile.role === 'learner') {
          if (profile.grade && slot.grade !== profile.grade) return false;
          if (learnerSubjectSet.size > 0 && !learnerSubjectSet.has(slot.subjectId)) return false;
        }
        if (isParent) {
          if (!activeChild) return false;
          if (activeChild.grade && slot.grade !== activeChild.grade) return false;
          if (childSubjectSet.size > 0 && !childSubjectSet.has(slot.subjectId)) return false;
        }
        const slotPhase = slot.phase ?? getPhaseForGrade(slot.grade);
        if (phaseFilter !== 'ALL' && slotPhase !== phaseFilter) return false;
        if (gradeFilter !== 'ALL' && slot.grade !== gradeFilter) return false;
        if (dayFilter !== 'ALL' && slot.dayOfWeek !== dayFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dayDiff = DAYS.indexOf(a.dayOfWeek) - DAYS.indexOf(b.dayOfWeek);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [
    timetableSlots,
    profile.role,
    profile.grade,
    learnerSubjectSet,
    isParent,
    activeChild,
    childSubjectSet,
    phaseFilter,
    gradeFilter,
    dayFilter,
  ]);

  // Distinct sorted time slots for the Calendar Grid rows
  const distinctTimeSlots = useMemo(() => {
    const set = new Set<string>();
    filteredSlots.forEach((s) => set.add(s.startTime));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [filteredSlots]);

  const resetForm = () => {
    setEditingSlotId(null);
    setNewDay('Monday');
    setNewStart('10:30');
    setNewEnd('11:30');
    setNewGrade('Grade 11');
    setNewSubjectId(subjects[0]?.id ?? 'subj-math');
    setNewTeacherName(profile.fullName);
    setNewRoom('Lawley Room 1');
    setNewInstructions('');
  };

  const startEditSlot = (slot: TimetableSlot) => {
    setEditingSlotId(slot.id);
    setNewDay(slot.dayOfWeek);
    setNewStart(slot.startTime);
    setNewEnd(slot.endTime);
    setNewGrade(slot.grade);
    setNewSubjectId(slot.subjectId);
    setNewTeacherName(slot.teacherName || profile.fullName);
    setNewRoom(slot.roomOrLink || 'Lawley Room 1');
    setNewInstructions(slot.instructions || '');
    setShowForm(true);
    setSavedNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectId) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const subj = subjects.find((s) => s.id === newSubjectId);
      const payload = {
        dayOfWeek: newDay,
        startTime: newStart,
        endTime: newEnd,
        grade: newGrade,
        phase: getPhaseForGrade(newGrade),
        subjectId: newSubjectId,
        subjectName: subj?.name ?? 'Subject Session',
        teacherName: newTeacherName.trim() || profile.fullName,
        roomOrLink: newRoom.trim() || 'Lawley 2 Centre',
        instructions: newInstructions.trim(),
        groupId: '',
      };

      if (editingSlotId && onUpdateSlot) {
        await onUpdateSlot(editingSlotId, payload);
        setSavedNotice(
          `Updated ${newGrade} ${payload.subjectName} (${newDay} ${newStart}) and notified registered learners & parents.`
        );
      } else {
        await onCreateSlot(payload);
        setSavedNotice(
          `Scheduled ${newGrade} ${payload.subjectName} (${newDay} ${newStart}) and notified registered learners & parents.`
        );
      }
      resetForm();
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  const visibleDays = DAYS.filter((d) => dayFilter === 'ALL' || dayFilter === d);

  const renderSlotCard = (slot: TimetableSlot, compact = false) => {
    const slotPhase = slot.phase ?? getPhaseForGrade(slot.grade);
    const cardTone = PHASE_CARD_STYLES[slotPhase] || 'bg-[#EBF2FC] border-blue-200';
    const isUrl = /^https?:\/\//i.test(slot.roomOrLink || '');
    const canDelete = profile.role === 'admin' || slot.createdByUid === profile.uid;

    return (
      <div
        key={slot.id}
        className={`rounded-xl border p-3 space-y-1.5 transition-shadow hover:shadow-xs ${cardTone}`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-bold text-[#2457A6] tabular-nums flex items-center gap-1">
            <Clock className="w-3 h-3 shrink-0" />
            <span>
              {slot.startTime} – {slot.endTime}
            </span>
          </p>
          {isStaff && (
            <div className="flex items-center gap-1 shrink-0">
              {onUpdateSlot && (
                <button
                  type="button"
                  onClick={() => startEditSlot(slot)}
                  aria-label={`Edit ${slot.subjectName ?? 'slot'}`}
                  className="p-1 rounded-md text-slate-500 hover:text-[#2457A6] hover:bg-white/80 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => void onDeleteSlot(slot.id)}
                  aria-label={`Remove ${slot.subjectName ?? 'slot'}`}
                  className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-white/80 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <div>
          <p className={`font-display font-bold text-[#26334A] leading-snug ${compact ? 'text-xs' : 'text-sm'}`}>
            {slot.subjectName || slot.subjectId}
          </p>
          <p className="text-[11px] font-semibold text-[#25A89A]">{slot.grade}</p>
        </div>

        {slot.roomOrLink && (
          <div className="flex items-center gap-1 text-[11px] text-slate-600">
            <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
            {isUrl ? (
              <a
                href={slot.roomOrLink}
                target="_blank"
                rel="noreferrer"
                className="underline text-[#2457A6] truncate"
              >
                Join Online Session
              </a>
            ) : (
              <span className="truncate">{slot.roomOrLink}</span>
            )}
          </div>
        )}

        {slot.teacherName && (
          <p className="text-[11px] text-slate-500 truncate">Educator: {slot.teacherName}</p>
        )}

        {slot.instructions && (
          <div className="bg-white/90 border border-slate-200/90 rounded-lg px-2.5 py-1.5 text-[11px] text-[#26334A] flex items-start gap-1.5 mt-1">
            <FileText className="w-3 h-3 shrink-0 text-[#2457A6] mt-0.5" />
            <span className="leading-snug">{slot.instructions}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            {isParent && activeChild
              ? `${activeChild.fullName}'s Class Calendar & Schedule`
              : 'Weekly Class Calendar & Timetable'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {isParent
              ? activeChild
                ? `Automatically updated when teachers schedule or adjust ${activeChild.grade} classes and instructions.`
                : 'No learner linked yet to display a personal schedule.'
              : profile.role === 'learner'
              ? `Live calendar for ${profile.grade || 'your grade'} — updates automatically when your teachers post or adjust sessions.`
              : curriculumConfig
              ? `${curriculumConfig.activeTerm} · Updating a session notifies all registered learners and parents.`
              : 'Schedule classes by grade and subject with room details and teacher instructions.'}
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

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-[#2457A6] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Calendar Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('agenda')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                viewMode === 'agenda'
                  ? 'bg-white text-[#2457A6] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Day List</span>
            </button>
          </div>

          {isStaff && (
            <button
              type="button"
              onClick={() => {
                if (showForm && !editingSlotId) {
                  setShowForm(false);
                } else {
                  resetForm();
                  setShowForm(true);
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm && !editingSlotId ? 'Close Form' : 'Schedule / Update Class'}</span>
            </button>
          )}
        </div>
      </div>

      {savedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <Bell className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Add / Edit Timetable Slot Form */}
      {isStaff && showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                {editingSlotId ? 'Update Scheduled Class Session' : 'Schedule New Class Session'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                All learners registered for the selected grade and subject (and their parents) will automatically see this update on their calendar and receive a notification.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Day of Week</label>
              <select
                value={newDay}
                onChange={(e) => setNewDay(e.target.value as TimetableSlot['dayOfWeek'])}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Start Time</label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">End Time</label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Grade</label>
              <select
                value={newGrade}
                onChange={(e) => setNewGrade(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Subject</label>
              <select
                value={newSubjectId}
                onChange={(e) => setNewSubjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {activeSubjectsForSelectedGrade.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Teacher</label>
              <input
                type="text"
                list="timetable-teachers"
                value={newTeacherName}
                onChange={(e) => setNewTeacherName(e.target.value)}
                placeholder="Teacher name"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <datalist id="timetable-teachers">
                {teachers.map((t) => (
                  <option key={t.id} value={t.fullName} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Classroom or Online Link
              </label>
              <input
                type="text"
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
                placeholder="e.g. Lawley Room 2 or https://meet.google.com/..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Session Instructions for Learners (optional)
              </label>
              <textarea
                rows={2}
                maxLength={480}
                value={newInstructions}
                onChange={(e) => setNewInstructions(e.target.value)}
                placeholder="e.g. Bring your Grade 11 Life Sciences workbook and calculator. We are meeting in Room 2 at 10:30."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#2457A6]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Saving & Notifying...'
                : editingSlotId
                ? 'Save Changes & Notify Class'
                : 'Save Session & Notify Class'}
            </button>
          </div>
        </form>
      )}

      {/* Term Schedule Dates Strip */}
      {curriculumConfig && curriculumConfig.terms.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {curriculumConfig.terms.map((t) => (
            <div
              key={t.name}
              className={`rounded-xl px-3.5 py-2.5 ${
                curriculumConfig.activeTerm === t.name ? 'bg-[#EBF2FC]' : 'bg-[#F6F8FC]'
              }`}
            >
              <p className="text-xs font-semibold text-[#2457A6]">
                {t.name}
                {curriculumConfig.activeTerm === t.name ? ' · Active' : ''}
              </p>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                {t.startDate} to {t.endDate}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        {profile.role !== 'learner' && profile.role !== 'parent' && (
          <>
            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value as 'ALL' | SchoolPhase)}
              aria-label="Filter by School Phase"
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#26334A]"
            >
              <option value="ALL">All Phases</option>
              {SCHOOL_PHASES.map((p) => (
                <option key={p.phase} value={p.phase}>
                  {p.label}
                </option>
              ))}
            </select>
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              aria-label="Filter by Grade"
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#26334A]"
            >
              <option value="ALL">All Grades</option>
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </>
        )}
        <select
          value={dayFilter}
          onChange={(e) => setDayFilter(e.target.value as 'ALL' | TimetableSlot['dayOfWeek'])}
          aria-label="Filter by Day"
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#26334A]"
        >
          <option value="ALL">All Days (Mon–Sat)</option>
          {DAYS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Calendar or Agenda View */}
      {filteredSlots.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          No timetable sessions match your current filter.
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F6F8FC]">
                  <th className="w-24 py-3.5 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide border-r border-slate-200">
                    Time
                  </th>
                  {visibleDays.map((day) => {
                    const isToday = day === todayName;
                    return (
                      <th
                        key={day}
                        className={`py-3.5 px-3 text-xs font-semibold border-r border-slate-200 last:border-r-0 ${
                          isToday
                            ? 'bg-[#EBF2FC] text-[#2457A6]'
                            : 'text-[#26334A]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span>{day}</span>
                          {isToday && (
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#2457A6] text-white">
                              Today
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {distinctTimeSlots.map((timeKey) => (
                  <tr key={timeKey} className="align-top">
                    <td className="py-4 px-4 text-xs font-bold text-[#2457A6] tabular-nums bg-[#F6F8FC]/60 border-r border-slate-200 whitespace-nowrap">
                      {timeKey}
                    </td>
                    {visibleDays.map((day) => {
                      const cellSlots = filteredSlots.filter(
                        (s) => s.dayOfWeek === day && s.startTime === timeKey
                      );
                      const isToday = day === todayName;
                      return (
                        <td
                          key={`${timeKey}-${day}`}
                          className={`p-2.5 border-r border-slate-200 last:border-r-0 min-w-[155px] ${
                            isToday ? 'bg-[#EBF2FC]/25' : ''
                          }`}
                        >
                          {cellSlots.length === 0 ? (
                            <div className="h-12 flex items-center justify-center text-[11px] text-slate-300">
                              —
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {cellSlots.map((slot) => renderSlotCard(slot, true))}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleDays.map((day) => {
            const slots = filteredSlots.filter((s) => s.dayOfWeek === day);
            if (slots.length === 0) return null;
            const isToday = day === todayName;
            return (
              <div
                key={day}
                className={`bg-white border rounded-2xl p-5 space-y-3 ${
                  isToday ? 'border-[#2457A6]' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#2457A6]" />
                    <h2 className="font-display font-semibold text-base text-[#26334A]">
                      {day}
                      {isToday ? ' (Today)' : ''}
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {slots.length} session{slots.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="space-y-2.5">{slots.map((slot) => renderSlotCard(slot))}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
