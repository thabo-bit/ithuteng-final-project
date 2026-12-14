import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Trash2,
  MapPin,
  Phone,
  Clock,
  HelpCircle,
  BookOpen,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { DirectoryMember, FeeRecord, UserProfile, UserRole } from '../types/lms';
import { CAMPUS_GALLERY_PHOTOS } from './Illustrations';

interface FeesCommunityHelpProps {
  mode: 'fees' | 'community' | 'help';
  profile: UserProfile;
  activeRole: UserRole;
  directory: DirectoryMember[];
  fees: FeeRecord[];
  onCreateFee: (payload: Omit<FeeRecord, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateFeeStatus: (fee: FeeRecord, status: FeeRecord['status']) => Promise<void>;
  onDeleteFee: (id: string) => Promise<void>;
}

const EXTRA_LAWLEY_PHOTOS = [
  ...CAMPUS_GALLERY_PHOTOS,
  {
    src: '/assets/aistudio/700907887_17888081772483297_3420534147323531637_n_5f84d573.jpg',
    caption: 'Lawley 2 Group Revision & Peer Practice Session',
    category: 'Classroom',
  },
  {
    src: '/assets/aistudio/639856490_17876757237483297_8128867532550021560_n_fe69dadc.jpg',
    caption: 'Term Recognition Day — High-Performing Mathematics & English Learners',
    category: 'Awards',
  },
  {
    src: '/assets/aistudio/619621020_17873065398483297_6692555540908240621_n_7058f639.jpg',
    caption: 'Interactive Afternoon Study Circle at 1029 Kokotela ANC',
    category: 'Classroom',
  },
  {
    src: '/assets/aistudio/569933913_17863904865483297_296372573376879936_n_e0ebfc4b.jpg',
    caption: 'Certificate Celebration with Parents and Educators',
    category: 'Awards',
  },
];

export function FeesCommunityHelpView(props: FeesCommunityHelpProps) {
  const {
    mode,
    profile,
    activeRole,
    directory,
    fees,
    onCreateFee,
    onUpdateFeeStatus,
    onDeleteFee,
  } = props;

  const isAdmin = activeRole === 'admin';
  const learners = useMemo(() => directory.filter((d) => d.role === 'learner'), [directory]);

  // Fee Form (Admin)
  const [selectedLearnerId, setSelectedLearnerId] = useState(learners[0]?.id ?? '');
  const [amountZar, setAmountZar] = useState('500');
  const [description, setDescription] = useState('Monthly Extra Lessons Tuition');
  const [dueDate, setDueDate] = useState('2026-12-20');
  const [customMessage, setCustomMessage] = useState('');

  React.useEffect(() => {
    if (learners.length > 0 && !learners.some((l) => l.id === selectedLearnerId)) {
      setSelectedLearnerId(learners[0].id);
    }
  }, [learners, selectedLearnerId]);

  // Community filter
  const [galleryCat, setGalleryCat] = useState<'All' | 'Awards' | 'Classroom' | 'Notice'>('All');
  const [updatingFeeId, setUpdatingFeeId] = useState<string | null>(null);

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

  if (mode === 'fees') {
    const myIds = new Set<string>([profile.uid]);
    if (myDir?.id) myIds.add(myDir.id);
    if (myDir?.authUid) myIds.add(myDir.authUid);

    const visibleFees =
      isAdmin
        ? fees
        : fees.filter(
            (f) =>
              myIds.has(f.learnerUid) ||
              (f.parentUids && f.parentUids.some((pid) => myIds.has(pid)))
          );

    const totalOutstanding = visibleFees
      .filter((f) => f.status !== 'paid')
      .reduce((sum, f) => sum + f.amountZar, 0);

    const handleCreateFee = async (e: React.FormEvent) => {
      e.preventDefault();
      const learner = learners.find((l) => l.id === selectedLearnerId);
      if (!learner) return;
      const numericAmount = Math.max(0, Number(amountZar) || 0);
      const reminderText =
        customMessage.trim() ||
        `Fee Reminder: There is an outstanding balance of R${numericAmount}. Please contact the administration office at Lawley 2 for payment arrangements.`;

      const resolvedParentUids = Array.from(
        new Set(
          (learner.parentIds ?? []).flatMap((pid) => {
            const parentMember = directory.find((d) => d.id === pid || d.authUid === pid);
            if (!parentMember) return [pid];
            return parentMember.authUid ? [parentMember.authUid, parentMember.id] : [parentMember.id];
          })
        )
      ).filter(Boolean);

      await onCreateFee({
        learnerUid: learner.authUid || learner.id,
        learnerName: learner.fullName,
        parentUids: resolvedParentUids,
        amountZar: numericAmount,
        description: description.trim() || 'Extra Lessons Tuition',
        dueDate,
        status: 'unpaid',
        message: reminderText,
        createdByUid: profile.uid,
      });
      setCustomMessage('');
    };

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#26334A]">
              Fees & Tuition Reminders
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Private tuition statements in South African Rand (ZAR). Only visible to the learner, linked parent, and administrator.
            </p>
          </div>
          <div className="bg-[#FFF7E2] border border-[#FFC857]/40 rounded-2xl px-5 py-3">
            <p className="text-xs text-slate-600">Outstanding Balance</p>
            <p className="font-display text-2xl font-bold text-[#26334A] tabular-nums">
              R{totalOutstanding.toLocaleString()}
            </p>
          </div>
        </div>

        {isAdmin && (
          <form
            onSubmit={handleCreateFee}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#2457A6]" />
              <h2 className="font-display font-semibold text-base text-[#26334A]">
                Record Fee Balance & Send Reminder
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <select
                value={selectedLearnerId}
                onChange={(e) => setSelectedLearnerId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white"
              >
                {learners.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.fullName} ({l.grade})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                required
                value={amountZar}
                onChange={(e) => setAmountZar(e.target.value)}
                placeholder="Amount (ZAR)"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
              />
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Fee description"
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>

            <input
              type="text"
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder={`Optional custom reminder (default: "Fee Reminder: There is an outstanding balance of R${amountZar || 0}...")`}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
              >
                Save & Notify Family
              </button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {visibleFees.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              No fee records on file for your account.
            </div>
          ) : (
            visibleFees.map((fee) => (
              <div
                key={fee.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Wallet className="w-4 h-4 text-[#2457A6]" />
                    <span className="font-display font-semibold text-base text-[#26334A]">
                      {fee.learnerName}
                    </span>
                    <span className="text-xs text-slate-500">· {fee.description}</span>
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Due Date: {fee.dueDate} · Status:{' '}
                    <span
                      className={
                        fee.status === 'paid'
                          ? 'text-emerald-700 font-semibold'
                          : fee.status === 'partial'
                          ? 'text-amber-700 font-semibold'
                          : 'text-red-700 font-semibold'
                      }
                    >
                      {fee.status.toUpperCase()}
                    </span>
                  </p>
                  {fee.message && (
                    <div
                      className={`mt-2 rounded-xl px-3.5 py-2 text-xs flex items-start gap-2 ${
                        fee.status === 'paid'
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-amber-50 text-amber-900'
                      }`}
                    >
                      {fee.status === 'paid' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{fee.message}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <span className="font-display text-xl font-bold text-[#26334A] tabular-nums mr-2">
                    R{fee.amountZar.toLocaleString()}
                  </span>
                  {isAdmin && (
                    <>
                      {fee.status === 'paid' ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Paid</span>
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={updatingFeeId === fee.id}
                            onClick={async () => {
                              setUpdatingFeeId(fee.id);
                              try {
                                await onUpdateFeeStatus(fee, 'paid');
                              } finally {
                                setUpdatingFeeId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {updatingFeeId === fee.id ? 'Saving...' : 'Mark Paid'}
                          </button>
                          {fee.status !== 'partial' && (
                            <button
                              type="button"
                              disabled={updatingFeeId === fee.id}
                              onClick={async () => {
                                setUpdatingFeeId(fee.id);
                                try {
                                  await onUpdateFeeStatus(fee, 'partial');
                                } finally {
                                  setUpdatingFeeId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              Partial
                            </button>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteFee(fee.id)}
                        aria-label="Delete fee record"
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (mode === 'community') {
    const photos =
      galleryCat === 'All'
        ? EXTRA_LAWLEY_PHOTOS
        : EXTRA_LAWLEY_PHOTOS.filter((p) => p.category === galleryCat);

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#25A89A]">
              1029 Kokotela ANC · Lawley 2, Lawley, South Africa, 1824
            </p>
            <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
              Lawley 2 Campus & Community Gallery
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Celebrating Ithuteng Extra Lessons classroom sessions, learner awards ceremonies, and official notices.
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
            {(['All', 'Awards', 'Classroom', 'Notice'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setGalleryCat(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  galleryCat === cat ? 'bg-white text-[#2457A6] shadow-xs' : 'text-slate-600'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {photos.map((photo) => (
            <figure
              key={photo.src}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                <img
                  src={photo.src}
                  alt={photo.caption}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <figcaption className="p-4 text-xs text-slate-600">
                <span className="font-semibold text-[#2457A6]">{photo.category}</span>
                <span aria-hidden="true"> · </span>
                <span>{photo.caption}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    );
  }

  // HELP & SUPPORT CENTRE
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex items-center gap-2 text-[#25A89A] text-xs font-medium">
          <HelpCircle className="w-4 h-4" />
          <span>Ithuteng Extra Lessons Support</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-[#26334A] mt-1">
          Help & Support Centre
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Guidance for Learners, Parents, Teachers, and Administrators using the Ithuteng LMS.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#2457A6]" />
            <h2 className="font-display font-semibold text-base text-[#26334A]">
              Quick Role Guides
            </h2>
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-3">
              <p className="font-semibold text-[#26334A]">Learners</p>
              <p className="text-xs text-slate-600 mt-1">
                Start with High Priority lessons inside your subjects, complete quizzes before their due dates, use the Study Planner, and ask Gemini AI Hub for step-by-step explanations.
              </p>
            </div>
            <div className="py-3">
              <p className="font-semibold text-[#26334A]">Parents & Guardians</p>
              <p className="text-xs text-slate-600 mt-1">
                View your child’s marks, attendance, approved AI summaries, and ZAR fee reminders from your dashboard. Use the satisfaction form to message teachers anytime.
              </p>
            </div>
            <div className="py-3">
              <p className="font-semibold text-[#26334A]">Teachers</p>
              <p className="text-xs text-slate-600 mt-1">
                Upload PDFs, worksheets, or YouTube/Facebook video lessons with priority ranks, draft quizzes using Gemini AI, mark written submissions, and log daily attendance.
              </p>
            </div>
            <div className="py-3">
              <p className="font-semibold text-[#26334A]">Administrators</p>
              <p className="text-xs text-slate-600 mt-1">
                Provision accounts, bulk import learner CSV rosters, assign study groups, approve AI parent reports, manage fee balances, and moderate chat channels.
              </p>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <h2 className="font-display font-semibold text-base text-[#26334A]">
            Lawley 2 Administration Office
          </h2>
          <div className="space-y-3 text-sm text-slate-600">
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#2457A6] shrink-0 mt-1" />
              <div>
                <p className="font-medium text-[#26334A]">Physical Address</p>
                <p className="text-xs">1029 Kokotela ANC, Lawley 2, Lawley, South Africa, 1824</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Clock className="w-4 h-4 text-[#25A89A] shrink-0 mt-1" />
              <div>
                <p className="font-medium text-[#26334A]">Extra Lessons & Office Hours</p>
                <p className="text-xs">Monday – Friday: 14:30 – 17:30 · Saturdays: 08:30 – 13:00</p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  Reopening for Term 1 on 4 January 2027
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-[#2457A6] shrink-0 mt-1" />
              <div>
                <p className="font-medium text-[#26334A]">Account & Fee Assistance</p>
                <p className="text-xs">
                  Contact the Lawley 2 administration desk for passcode resets, parent-child linking, or tuition payment arrangements.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
