import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  FileText,
  Megaphone,
  Pin,
  Plus,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  Announcement,
  CalendarEvent,
  Subject,
  UserProfile,
  UserRole,
} from '../types/lms';

interface CalendarAnnouncementsProps {
  mode: 'calendar' | 'announcements';
  profile: UserProfile;
  activeRole: UserRole;
  subjects: Subject[];
  events: CalendarEvent[];
  announcements: Announcement[];
  onCreateEvent: (payload: Omit<CalendarEvent, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onCreateAnnouncement: (payload: Omit<Announcement, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteAnnouncement: (id: string) => Promise<void>;
}

const EVENT_COLORS: Record<CalendarEvent['eventType'], string> = {
  lesson: 'bg-[#EBF2FC] text-[#2457A6]',
  quiz: 'bg-[#E8F7F5] text-[#25A89A]',
  test: 'bg-red-50 text-red-700',
  assignment: 'bg-amber-50 text-amber-800',
  revision: 'bg-purple-50 text-purple-700',
  holiday: 'bg-emerald-50 text-emerald-700',
  notice: 'bg-slate-100 text-slate-700',
};

const EVENT_TYPE_LABELS: Record<CalendarEvent['eventType'], string> = {
  lesson: 'Lesson',
  quiz: 'Quiz',
  test: 'Test',
  assignment: 'Assignment Deadline',
  revision: 'Revision Session',
  holiday: 'Holiday',
  notice: 'General Notice',
};

const AUDIENCE_LABELS: Record<CalendarEvent['audience'], string> = {
  all: 'All Users',
  learners: 'Learners',
  teachers: 'Teachers',
  parents: 'Parents',
  group: 'Learning Group',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatReadableDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function CalendarAndAnnouncementsView(props: CalendarAnnouncementsProps) {
  const {
    mode,
    profile,
    activeRole,
    subjects,
    events,
    announcements,
    onCreateEvent,
    onDeleteEvent,
    onCreateAnnouncement,
    onDeleteAnnouncement,
  } = props;

  const isStaff = activeRole === 'admin' || activeRole === 'teacher';

  // Calendar month navigation & active selection
  const [calMonth, setCalMonth] = useState('2026-12');
  const [selectedDate, setSelectedDate] = useState<string>('2026-12-15');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evType, setEvType] = useState<CalendarEvent['eventType']>('lesson');
  const [evDate, setEvDate] = useState('2026-12-18');
  const [evSubject, setEvSubject] = useState(subjects[0]?.id || '');
  const [evAudience, setEvAudience] = useState<CalendarEvent['audience']>('all');
  const [savingEvent, setSavingEvent] = useState(false);

  // Announcements state
  const [showAddAnn, setShowAddAnn] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annCat, setAnnCat] = useState<Announcement['category']>('general');
  const [annAudience, setAnnAudience] = useState<Announcement['targetAudience']>('all');
  const [annExpiry, setAnnExpiry] = useState('2027-01-31');
  const [annImage, setAnnImage] = useState('');
  const [annPinned, setAnnPinned] = useState(false);

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const monthStartOffset = useMemo(() => {
    const [y, m] = calMonth.split('-').map(Number);
    return new Date(y, m - 1, 1).getDay();
  }, [calMonth]);

  const monthDays = useMemo(() => {
    const [y, m] = calMonth.split('-').map(Number);
    const total = new Date(y, m, 0).getDate();
    return Array.from({ length: total }, (_, idx) => {
      const dayNum = idx + 1;
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      return {
        dayNum,
        iso,
        dayEvents: events.filter((e) => {
          const end = e.endDate && e.endDate >= e.startDate ? e.endDate : e.startDate;
          return e.startDate <= iso && end >= iso;
        }),
      };
    });
  }, [calMonth, events]);

  useEffect(() => {
    if (!selectedDate.startsWith(calMonth)) {
      const firstWithEvent = monthDays.find((d) => d.dayEvents.length > 0);
      const nextDate = firstWithEvent ? firstWithEvent.iso : `${calMonth}-01`;
      setSelectedDate(nextDate);
      setSelectedEventId(firstWithEvent?.dayEvents[0]?.id ?? null);
    }
  }, [calMonth, monthDays, selectedDate]);

  const selectedDayEvents = useMemo(() => {
    return events.filter((e) => {
      const end = e.endDate && e.endDate >= e.startDate ? e.endDate : e.startDate;
      return e.startDate <= selectedDate && end >= selectedDate;
    });
  }, [events, selectedDate]);

  const activeEvent = useMemo(() => {
    if (selectedDayEvents.length === 0) return null;
    if (selectedEventId) {
      const found = selectedDayEvents.find((e) => e.id === selectedEventId);
      if (found) return found;
    }
    return selectedDayEvents[0];
  }, [selectedDayEvents, selectedEventId]);

  const handleSelectDay = (iso: string, dayEvents: CalendarEvent[]) => {
    setSelectedDate(iso);
    setSelectedEventId(dayEvents[0]?.id ?? null);
  };

  const handleSelectEvent = (ev: CalendarEvent, iso?: string) => {
    const targetDate = iso ?? ev.startDate;
    if (targetDate && targetDate.slice(0, 7) !== calMonth) {
      setCalMonth(targetDate.slice(0, 7));
    }
    setSelectedDate(targetDate);
    setSelectedEventId(ev.id);
  };

  if (mode === 'calendar') {
    const activeSubject = activeEvent?.subjectId ? subjectMap.get(activeEvent.subjectId) : undefined;

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#26334A]">
              Academic Calendar & Upcoming Activities
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Click any date or activity to inspect full details on the right-side panel.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={calMonth}
              onChange={(e) => setCalMonth(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="2026-12">December 2026</option>
              <option value="2027-01">January 2027</option>
              <option value="2027-02">February 2027</option>
            </select>
            {isStaff && (
              <button
                type="button"
                onClick={() => {
                  setEvDate(selectedDate);
                  setShowAddEvent((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Event</span>
              </button>
            )}
          </div>
        </div>

        {showAddEvent && isStaff && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!evTitle.trim() || savingEvent) return;
              setSavingEvent(true);
              try {
                await onCreateEvent({
                  title: evTitle.trim(),
                  description: evDesc.trim(),
                  eventType: evType,
                  startDate: evDate,
                  endDate: evDate,
                  subjectId: evSubject,
                  audience: evAudience,
                  groupIds: [],
                  createdByUid: profile.uid,
                });
                setSelectedDate(evDate);
                if (evDate.slice(0, 7) !== calMonth) {
                  setCalMonth(evDate.slice(0, 7));
                }
                setEvTitle('');
                setEvDesc('');
                setShowAddEvent(false);
              } finally {
                setSavingEvent(false);
              }
            }}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Schedule Calendar Activity
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder="Event title"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <select
                value={evType}
                onChange={(e) => setEvType(e.target.value as CalendarEvent['eventType'])}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="lesson">Lesson</option>
                <option value="quiz">Quiz</option>
                <option value="test">Test</option>
                <option value="assignment">Assignment Deadline</option>
                <option value="revision">Revision Session</option>
                <option value="holiday">Holiday</option>
                <option value="notice">General Notice</option>
              </select>
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <select
                value={evAudience}
                onChange={(e) => setEvAudience(e.target.value as CalendarEvent['audience'])}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="all">All Users</option>
                <option value="learners">Learners</option>
                <option value="parents">Parents</option>
                <option value="teachers">Teachers</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={evSubject}
                onChange={(e) => setEvSubject(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="">General / No Subject</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Short description"
                value={evDesc}
                onChange={(e) => setEvDesc(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingEvent}
                onClick={() => setShowAddEvent(false)}
                className="px-4 py-2 rounded-xl text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="px-5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium hover:bg-[#1D4687] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                {savingEvent ? 'Saving Event...' : 'Save Event'}
              </button>
            </div>
          </form>
        )}

        {/* Monthly Grid + Right-Side Activity Details Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Monthly Grid */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5">
            <div className="hidden md:grid grid-cols-7 gap-2 mb-2 px-1">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 text-center"
                >
                  {wd}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {Array.from({ length: monthStartOffset }).map((_, idx) => (
                <div
                  key={`empty-${idx}`}
                  className="hidden md:block min-h-[96px] rounded-xl bg-slate-50/50 border border-dashed border-slate-100"
                />
              ))}
              {monthDays.map((day) => {
                const isSelectedDay = selectedDate === day.iso;
                return (
                  <div
                    key={day.iso}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectDay(day.iso, day.dayEvents)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectDay(day.iso, day.dayEvents);
                      }
                    }}
                    className={`min-h-[96px] rounded-xl p-2 flex flex-col gap-1 text-left transition-colors cursor-pointer border ${
                      isSelectedDay
                        ? 'border-[#2457A6] bg-[#EBF2FC]/35 ring-2 ring-[#2457A6]/20'
                        : 'border-slate-100 bg-[#F6F8FC]/40 hover:border-slate-300 hover:bg-[#F6F8FC]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums ${
                          isSelectedDay ? 'text-[#2457A6]' : 'text-slate-500'
                        }`}
                      >
                        {day.dayNum}
                      </span>
                      {day.dayEvents.length > 0 && (
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                          {day.dayEvents.length}
                        </span>
                      )}
                    </div>
                    {day.dayEvents.map((ev) => {
                      const isEventSelected = isSelectedDay && activeEvent?.id === ev.id;
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectEvent(ev, day.iso);
                          }}
                          className={`w-full text-left rounded-lg px-2 py-1 text-[11px] font-medium truncate cursor-pointer transition-all ${
                            EVENT_COLORS[ev.eventType]
                          } ${
                            isEventSelected
                              ? 'ring-2 ring-[#2457A6] shadow-xs'
                              : 'hover:brightness-95'
                          }`}
                          title={ev.title}
                        >
                          {ev.title}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right-Side Activity Details Panel */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-5 lg:sticky lg:top-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#25A89A]">
                  Selected Date
                </p>
                <h2 className="font-display font-bold text-base text-[#26334A] mt-0.5">
                  {formatReadableDate(selectedDate)}
                </h2>
                <p className="text-xs text-slate-500 font-mono mt-0.5 tabular-nums">
                  {selectedDayEvents.length === 0
                    ? 'No scheduled activities'
                    : `${selectedDayEvents.length} scheduled ${
                        selectedDayEvents.length === 1 ? 'activity' : 'activities'
                      }`}
                </p>
              </div>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setEvDate(selectedDate);
                    setShowAddEvent(true);
                  }}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EBF2FC] text-[#2457A6] text-xs font-medium hover:bg-[#dce8fa] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              )}
            </div>

            {activeEvent ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-[#F6F8FC]/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        EVENT_COLORS[activeEvent.eventType]
                      }`}
                    >
                      <Tag className="w-3.5 h-3.5" />
                      {EVENT_TYPE_LABELS[activeEvent.eventType]}
                    </span>
                    {(activeRole === 'admin' || activeEvent.createdByUid === profile.uid) && (
                      <button
                        type="button"
                        onClick={() => void onDeleteEvent(activeEvent.id)}
                        aria-label="Delete selected event"
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>

                  <h3 className="font-display font-bold text-lg text-[#26334A] leading-snug">
                    {activeEvent.title}
                  </h3>

                  <div className="space-y-2 text-xs text-slate-600 pt-1">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="w-4 h-4 text-[#2457A6] shrink-0" />
                      <span className="font-mono tabular-nums">
                        {activeEvent.startDate}
                        {activeEvent.endDate && activeEvent.endDate !== activeEvent.startDate
                          ? ` → ${activeEvent.endDate}`
                          : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#25A89A] shrink-0" />
                      <span>
                        {activeSubject
                          ? `${activeSubject.name} (${activeSubject.code})`
                          : 'General / All Subjects'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>Audience: {AUDIENCE_LABELS[activeEvent.audience]}</span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200/70">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#26334A] mb-1">
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      <span>Activity Information</span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {activeEvent.description?.trim()
                        ? activeEvent.description
                        : 'No additional notes were provided for this activity.'}
                    </p>
                  </div>
                </div>

                {selectedDayEvents.length > 1 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                      All Activities on This Date
                    </p>
                    <div className="space-y-1.5">
                      {selectedDayEvents.map((ev) => {
                        const isCurrent = ev.id === activeEvent.id;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleSelectEvent(ev, selectedDate)}
                            className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              isCurrent
                                ? 'border-[#2457A6] bg-[#EBF2FC]/50 text-[#26334A] font-semibold'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="truncate">{ev.title}</span>
                            <span
                              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                EVENT_COLORS[ev.eventType]
                              }`}
                            >
                              {EVENT_TYPE_LABELS[ev.eventType]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-[#F6F8FC]/50 p-6 text-center space-y-3">
                <CalendarDays className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#26334A]">
                    No activities on this date
                  </p>
                  <p className="text-xs text-slate-500">
                    Click another date with an event chip to view its lesson, quiz, test, or notice details.
                  </p>
                </div>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => {
                      setEvDate(selectedDate);
                      setShowAddEvent(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2457A6] text-white text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Schedule Activity on {selectedDate}</span>
                  </button>
                )}
              </div>
            )}
          </aside>
        </div>

        {/* Upcoming Activity List */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#2457A6]" />
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Scheduled Events List
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {[...events]
              .sort((a, b) => a.startDate.localeCompare(b.startDate))
              .map((ev) => {
                const isListSelected = activeEvent?.id === ev.id;
                return (
                  <div
                    key={ev.id}
                    onClick={() => handleSelectEvent(ev)}
                    className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                      isListSelected ? 'bg-[#EBF2FC]/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#26334A]">{ev.title}</p>
                      <p className="text-xs text-slate-500">
                        {EVENT_TYPE_LABELS[ev.eventType]} · Audience: {AUDIENCE_LABELS[ev.audience]}
                        {ev.description ? ` · ${ev.description}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono text-slate-600 tabular-nums">
                        {ev.startDate}
                      </span>
                      {(activeRole === 'admin' || ev.createdByUid === profile.uid) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteEvent(ev.id);
                          }}
                          aria-label="Delete event"
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    );
  }

  // ANNOUNCEMENTS MODE
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#26334A]">
            Updates & Announcements
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Official school notices, exam preparation updates, and holiday schedules.
          </p>
        </div>
        {isStaff && (
          <button
            type="button"
            onClick={() => setShowAddAnn((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Publish Announcement</span>
          </button>
        )}
      </div>

      {showAddAnn && isStaff && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!annTitle.trim() || !annBody.trim()) return;
            await onCreateAnnouncement({
              title: annTitle.trim(),
              body: annBody.trim(),
              category: annCat,
              imageUrl: annImage.trim(),
              attachmentName: '',
              targetAudience: annAudience,
              groupIds: [],
              publishDate: new Date().toISOString().slice(0, 10),
              expiryDate: annExpiry,
              pinned: annPinned,
              authorUid: profile.uid,
              authorName: profile.fullName,
            });
            setAnnTitle('');
            setAnnBody('');
            setAnnImage('');
            setShowAddAnn(false);
          }}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Create New Announcement
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={annCat}
              onChange={(e) => setAnnCat(e.target.value as Announcement['category'])}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="general">General Notice</option>
              <option value="materials">New Learning Materials</option>
              <option value="assessment">Upcoming Test / Quiz</option>
              <option value="schedule">Schedule Change</option>
              <option value="exam_prep">Examination Preparation</option>
              <option value="holiday">Holiday Announcement</option>
              <option value="fees">Fee Reminder</option>
            </select>
            <select
              value={annAudience}
              onChange={(e) => setAnnAudience(e.target.value as Announcement['targetAudience'])}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="all">All Users</option>
              <option value="learners">All Learners</option>
              <option value="parents">Parents</option>
              <option value="teachers">Teachers</option>
            </select>
            <input
              type="date"
              value={annExpiry}
              onChange={(e) => setAnnExpiry(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <input
            type="text"
            required
            placeholder="Announcement title"
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <textarea
            rows={3}
            required
            placeholder="Write the full announcement details..."
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={annPinned}
                onChange={(e) => setAnnPinned(e.target.checked)}
              />
              Pin announcement to dashboards
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowAddAnn(false)}
                className="px-4 py-2 rounded-xl text-xs text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium"
              >
                Publish Update
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {announcements.map((a) => (
          <article
            key={a.id}
            className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
          >
            {a.imageUrl && (
              <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                <img
                  src={a.imageUrl}
                  alt={a.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="p-5 space-y-2.5 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {a.category.replace('_', ' ')} · Audience: {a.targetAudience}
                  </span>
                  {a.pinned && (
                    <span className="inline-flex items-center gap-1 text-[#2457A6] font-medium">
                      <Pin className="w-3 h-3" /> Pinned
                    </span>
                  )}
                </div>
                <h2 className="font-display font-semibold text-base text-[#26334A] mt-1">
                  {a.title}
                </h2>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{a.body}</p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-500">
                <span>
                  By {a.authorName || 'Ithuteng Staff'} · {a.publishDate || 'Recent'}
                </span>
                {(activeRole === 'admin' || a.authorUid === profile.uid) && (
                  <button
                    type="button"
                    onClick={() => void onDeleteAnnouncement(a.id)}
                    aria-label="Delete announcement"
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
