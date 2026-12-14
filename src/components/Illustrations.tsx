import React from 'react';

export const MOTIVATIONAL_QUOTES = [
  'Education is the key to unlocking your potential.',
  'Every expert was once a beginner.',
  'Small progress every day leads to big achievements.',
  'Your future is created by what you learn today.',
  'Learn Today. Lead Tomorrow.',
];

export const CAMPUS_GALLERY_PHOTOS = [
  {
    src: '/assets/aistudio/952692581_17914904865483297_1029583958690447379_n_975540ff.jpg',
    caption: 'Ithuteng Extra Lessons — Official Festive Season Notice & School Crest',
    category: 'Notice',
  },
  {
    src: '/assets/aistudio/869454049_17909713869483297_5717916456787610062_n_07bc0ffa.jpg',
    caption: 'Top Achievers Awards Ceremony — Certificates & Trophies',
    category: 'Awards',
  },
  {
    src: '/assets/aistudio/867749173_17909713872483297_1626152425695786266_n_7169b14e.jpg',
    caption: 'Lawley 2 Learner Recognition & Merit Medals',
    category: 'Awards',
  },
  {
    src: '/assets/aistudio/852693460_17908386852483297_2220720911202254999_n_9fd29afe.jpg',
    caption: 'Afternoon Extra Lessons Classroom Session in Lawley 2',
    category: 'Classroom',
  },
  {
    src: '/assets/aistudio/619611930_17873065371483297_874947392632455322_n_8d246e62.jpg',
    caption: 'Teacher Mentoring Learners During Revision Workshop',
    category: 'Classroom',
  },
  {
    src: '/assets/aistudio/611255080_17871707850483297_7102717169298575970_n_238bf51b.jpg',
    caption: 'Group Study & Mathematics Problem Solving',
    category: 'Classroom',
  },
  {
    src: '/assets/aistudio/533082954_770039359310991_3984319848396768767_n_ba14b1a5.jpg',
    caption: 'Annual Academic Excellence Trophy Winner',
    category: 'Awards',
  },
  {
    src: '/assets/aistudio/639958597_17876757210483297_652508128414935202_n_224cea34.jpg',
    caption: 'Certificate Holders Celebrating Term Milestones',
    category: 'Awards',
  },
];

export function IthutengCrestLogo({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <img
      src="/assets/aistudio/image_06b7b449.png"
      alt="Ithuteng Extra Lessons Official Crest"
      referrerPolicy="no-referrer"
      className={`${className} object-contain rounded-lg bg-white`}
    />
  );
}

export function SubjectIllustration({ code, className = 'w-14 h-14' }: { code: string; className?: string }) {
  const upper = code.toUpperCase();
  if (upper.includes('MATH') || upper === 'MLIT') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <rect x="6" y="8" width="52" height="48" rx="12" fill="#EBF2FC" />
        <path d="M18 24H30M24 18V30" stroke="#2457A6" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M36 24H46" stroke="#25A89A" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M19 42L29 50M29 42L19 50" stroke="#25A89A" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="41" cy="46" r="5" fill="#FFC857" />
      </svg>
    );
  }
  if (upper === 'ENG') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <rect x="6" y="8" width="52" height="48" rx="12" fill="#E8F7F5" />
        <path d="M18 20H30C31.5 20 32 21 32 22.5V46C30 44.5 24 44.5 18 46V20Z" fill="#25A89A" />
        <path d="M46 20H34C32.5 20 32 21 32 22.5V46C34 44.5 40 44.5 46 46V20Z" fill="#2457A6" />
        <path d="M22 28H28M36 28H42M36 34H42" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (upper === 'TEC') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <rect x="6" y="8" width="52" height="48" rx="12" fill="#FFF7E2" />
        <circle cx="32" cy="32" r="10" stroke="#2457A6" strokeWidth="3.5" />
        <circle cx="32" cy="32" r="4" fill="#FFC857" />
        <path
          d="M32 16V20M32 44V48M16 32H20M44 32H48M21 21L24 24M40 40L43 43M43 21L40 24M24 40L21 43"
          stroke="#25A89A"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <rect x="6" y="8" width="52" height="48" rx="12" fill="#EEF3FB" />
      <circle cx="32" cy="27" r="9" fill="#FFC857" />
      <path d="M20 48C20 41.5 25.4 37 32 37C38.6 37 44 41.5 44 48" stroke="#2457A6" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M44 20L48 16M20 20L16 16" stroke="#25A89A" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function StudyHeroIllustration({ className = 'w-full max-w-xs' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" className={className} fill="none" aria-hidden="true">
      <rect x="16" y="20" width="288" height="180" rx="20" fill="#EBF2FC" />
      <circle cx="258" cy="64" r="28" fill="#FFC857" fillOpacity="0.45" />
      <rect x="44" y="128" width="232" height="16" rx="8" fill="#2457A6" />
      {/* Stack of books */}
      <rect x="56" y="106" width="66" height="22" rx="5" fill="#25A89A" />
      <rect x="62" y="88" width="56" height="18" rx="4" fill="#FFC857" />
      {/* Learner silhouette */}
      <circle cx="165" cy="72" r="22" fill="#26334A" />
      <path d="M132 128C132 108 146 96 165 96C184 96 198 108 198 128" fill="#2457A6" />
      {/* Open notebook */}
      <rect x="136" y="114" width="58" height="14" rx="3" fill="#FFFFFF" />
      {/* Graduation cap floating */}
      <path d="M228 90L256 78L284 90L256 102L228 90Z" fill="#2457A6" />
      <rect x="242" y="96" width="28" height="10" rx="3" fill="#25A89A" />
      <path d="M280 91V108" stroke="#FFC857" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
