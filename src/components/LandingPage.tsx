import React from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Eye,
  GraduationCap,
  MapPin,
  ShieldCheck,
  Sparkles,
  Video,
} from 'lucide-react';
import { CAMPUS_GALLERY_PHOTOS, IthutengCrestLogo } from './Illustrations';
import { PWAInstallButton } from './PWAInstallControls';

interface LandingPageProps {
  onGoToLogin: () => void;
}

const CHILD_BENEFITS = [
  {
    number: '01',
    icon: BookOpen,
    title: 'Stronger Classroom Foundations',
    summary:
      'Small-group after-school and Saturday lessons in Lawley 2 break down difficult CAPS topics in Mathematics, Sciences, Languages, EMS, and Technology until your child genuinely understands.',
  },
  {
    number: '02',
    icon: Video,
    title: 'Video Lessons & Term 1–4 Notes Anytime',
    summary:
      'If your child misses a concept or wants to revise before a test, they can replay teacher-uploaded video lessons and download worksheets and past papers organised by Term 1 to Term 4.',
  },
  {
    number: '03',
    icon: CheckCircle2,
    title: 'Fast Feedback Before Exam Day',
    summary:
      'Guided quizzes, topic assignments, and written teacher feedback highlight weak areas early so learners correct mistakes weeks before formal school assessments.',
  },
  {
    number: '04',
    icon: Sparkles,
    title: 'Encouraging Study Support & Planner',
    summary:
      'A personal daily study planner, CAPS-aware AI revision support, and positive milestone tracking help learners build steady study habits without feeling overwhelmed.',
  },
  {
    number: '05',
    icon: Eye,
    title: 'Clear Progress Visibility for Parents',
    summary:
      'Parents have dedicated portal access to view assessment marks, attendance records, teacher comments, upcoming school tests, and campus announcements in one place.',
  },
  {
    number: '06',
    icon: ShieldCheck,
    title: 'Safe, Moderated Closed Learning Space',
    summary:
      'Every learner, parent, and teacher account is issued and verified directly by the Ithuteng Administrator—with no public sign-ups and moderated class discussions.',
  },
];

const CAPS_PHASES = [
  {
    phase: 'Foundation Phase',
    grades: 'Grades R – 3',
    focus:
      'Builds confident early reading, phonics, number sense, and life skills across Home Language, First Additional Language, Mathematics, and Beginning Knowledge.',
    subjects: 'Home Language · First Additional Language · Mathematics · Life Skills',
  },
  {
    phase: 'Intermediate Phase',
    grades: 'Grades 4 – 6',
    focus:
      'Guides learners through the key primary-school transition into Natural Sciences, Technology, History, Geography, and deeper problem-solving.',
    subjects:
      'Languages · Mathematics · Natural Sciences & Technology · Social Sciences · Life Skills',
  },
  {
    phase: 'Senior Phase',
    grades: 'Grades 7 – 9',
    focus:
      'Prepares learners for high school subject choices with structured grounding in EMS, Natural Sciences, Technology, Creative Arts, and Mathematics.',
    subjects:
      'Languages · Mathematics · Natural Sciences · Social Sciences · EMS · Technology · Life Orientation',
  },
  {
    phase: 'FET Phase',
    grades: 'Grades 10 – 12',
    focus:
      'Tailored strictly to each learner’s registered matric combination—pairing compulsory subjects with electives like Physical Sciences, Life Sciences, Accounting, CAT, IT, and Tourism.',
    subjects:
      'Compulsory Core · Registered Matric Electives · Term Revision & Past Exam Papers',
  },
];

const FEATURED_PHOTOS = [
  CAMPUS_GALLERY_PHOTOS[3],
  CAMPUS_GALLERY_PHOTOS[4],
  CAMPUS_GALLERY_PHOTOS[1],
  CAMPUS_GALLERY_PHOTOS[2],
];

export function LandingPage({ onGoToLogin }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#F6F8FC] text-[#26334A] flex flex-col">
      {/* Strict 1-row, 3-zone top bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 font-display font-bold text-base sm:text-lg text-[#2457A6]"
          >
            <IthutengCrestLogo className="w-9 h-9 shrink-0" />
            <span>Ithuteng Extra Lessons</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#about"
              className="whitespace-nowrap shrink-0 hover:text-[#2457A6] hover:underline underline-offset-4 transition-colors"
            >
              About Us
            </a>
            <a
              href="#benefits"
              className="whitespace-nowrap shrink-0 hover:text-[#2457A6] hover:underline underline-offset-4 transition-colors"
            >
              Child Benefits
            </a>
            <a
              href="#phases"
              className="whitespace-nowrap shrink-0 hover:text-[#2457A6] hover:underline underline-offset-4 transition-colors"
            >
              CAPS Phases
            </a>
            <a
              href="#campus"
              className="whitespace-nowrap shrink-0 hover:text-[#2457A6] hover:underline underline-offset-4 transition-colors"
            >
              Lawley 2 Campus
            </a>
          </nav>

          <button
            type="button"
            onClick={onGoToLogin}
            className="whitespace-nowrap shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] transition-colors cursor-pointer"
          >
            <span>Portal Sign In</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Proposition */}
        <section id="about" className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-12 sm:pt-14 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between bg-white border border-slate-200 rounded-3xl p-7 sm:p-10 shadow-xs">
              <div className="space-y-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A]">
                  Lawley 2 Community Extra Lessons · Grade R to Grade 12
                </p>

                <h1
                  className="font-display font-bold text-[#26334A] leading-[1.12] tracking-tight"
                  style={{ fontSize: 'clamp(2.05rem, 3.8vw, 3.25rem)', textWrap: 'balance' }}
                >
                  Structured extra lessons that help your child master CAPS with confidence.
                </h1>

                <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                  Ithuteng Extra Lessons pairs caring in-person tuition at{' '}
                  <span className="font-medium text-[#26334A]">
                    1029 Kokotela ANC, Lawley 2
                  </span>{' '}
                  with an organised online learning portal. Learners follow their exact school
                  grade, watch revision videos, complete exercises, and build lasting academic
                  habits—while parents stay informed every term.
                </p>

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onGoToLogin}
                    className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-[#2457A6] text-white font-medium text-sm hover:bg-[#1D4687] transition-colors cursor-pointer"
                  >
                    <span>Sign In to Learning Portal</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                  <PWAInstallButton variant="teal" showFallbackGuide />
                  <a
                    href="#benefits"
                    className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl border border-slate-200 bg-[#F6F8FC] text-sm font-medium text-[#26334A] hover:border-[#2457A6] hover:text-[#2457A6] transition-colors"
                  >
                    <span>How it benefits your child</span>
                  </a>
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4 text-left tabular-nums">
                <div>
                  <p className="font-display font-bold text-lg text-[#2457A6]">Grades R–12</p>
                  <p className="text-xs text-slate-500 mt-0.5">Primary &amp; High School</p>
                </div>
                <div>
                  <p className="font-display font-bold text-lg text-[#2457A6]">4 Phases</p>
                  <p className="text-xs text-slate-500 mt-0.5">Aligned to SA CAPS</p>
                </div>
                <div>
                  <p className="font-display font-bold text-lg text-[#2457A6]">12 Languages</p>
                  <p className="text-xs text-slate-500 mt-0.5">Official &amp; SASL Ready</p>
                </div>
                <div>
                  <p className="font-display font-bold text-lg text-[#2457A6]">Term 1–4</p>
                  <p className="text-xs text-slate-500 mt-0.5">Videos, Notes &amp; Tests</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col gap-5">
              <div className="flex-1 bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs flex flex-col">
                <div className="relative flex-1 min-h-[250px] bg-slate-100">
                  <img
                    src={CAMPUS_GALLERY_PHOTOS[4].src}
                    alt="Ithuteng teacher mentoring learners during a revision workshop in Lawley 2"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 bg-white border-t border-slate-100 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-display font-semibold text-sm text-[#26334A]">
                      Learn Today. Lead Tomorrow.
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Guided tutoring &amp; exam revision workshops in Lawley 2
                    </p>
                  </div>
                  <IthutengCrestLogo className="w-12 h-12 shrink-0 border border-slate-100" />
                </div>
              </div>

              <div className="bg-[#2457A6] text-white rounded-2xl p-5 flex items-start gap-3.5">
                <MapPin className="w-5 h-5 text-[#FFC857] shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm leading-relaxed">
                  <p className="font-semibold text-white">Closed Institutional Enrolment</p>
                  <p className="text-blue-100 mt-0.5">
                    Enrolment takes place directly with our Administrator at 1029 Kokotela ANC,
                    Lawley 2. Once registered, your child and parent login access are activated
                    for the portal.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How Ithuteng Benefits Your Child */}
        <section id="benefits" className="bg-white border-y border-slate-200 py-14 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A]">
                Why Parents Choose Ithuteng
              </p>
              <h2
                className="font-display font-bold text-2xl sm:text-3xl text-[#26334A]"
                style={{ textWrap: 'balance' }}
              >
                How Ithuteng Extra Lessons supports your child every week
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Every part of our teaching centre and online workspace is designed to turn daily
                effort into measurable school improvement without leaving parents guessing.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {CHILD_BENEFITS.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <article
                    key={benefit.number}
                    className="bg-[#F6F8FC] border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4 hover:border-[#2457A6]/40 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-[#25A89A] tabular-nums">
                          {benefit.number}.
                        </span>
                        <Icon className="w-5 h-5 text-[#2457A6]" />
                      </div>
                      <h3 className="font-display font-bold text-lg text-[#26334A]">
                        {benefit.title}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{benefit.summary}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* CAPS Grade R-12 Phases */}
        <section id="phases" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A]">
                South African CAPS Curriculum
              </p>
              <h2
                className="font-display font-bold text-2xl sm:text-3xl text-[#26334A]"
                style={{ textWrap: 'balance' }}
              >
                The right subjects for your child’s exact grade
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Learners only see the phase and subjects assigned to their grade—and high school
                FET learners see only their registered matric elective combination.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
              <GraduationCap className="w-4 h-4 text-[#2457A6]" />
              <span>DBE CAPS Terms 1, 2, 3 &amp; 4</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {CAPS_PHASES.map((item) => (
              <div
                key={item.phase}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-display font-bold text-lg text-[#26334A]">{item.phase}</h3>
                  <span className="font-mono text-xs font-semibold text-[#2457A6] tabular-nums">
                    {item.grades}
                  </span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{item.focus}</p>
                <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
                  {item.subjects}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Proof & Lawley 2 Campus Life */}
        <section id="campus" className="bg-white border-t border-slate-200 py-14 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
              <div className="lg:col-span-7 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#25A89A]">
                  Lawley 2 Campus Life
                </p>
                <h2
                  className="font-display font-bold text-2xl sm:text-3xl text-[#26334A]"
                  style={{ textWrap: 'balance' }}
                >
                  Real classroom tutoring and learner awards
                </h2>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  From quiet afternoon Mathematics problem-solving to our annual Top Achievers
                  ceremony, we celebrate consistent effort across every grade.
                </p>
              </div>
              <div className="lg:col-span-5 bg-[#F6F8FC] border border-slate-200 rounded-2xl p-4 flex items-start gap-3">
                <CalendarDays className="w-5 h-5 text-[#2457A6] shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p className="font-semibold text-[#26334A]">
                    1029 Kokotela ANC, Lawley 2, Lawley, 1824
                  </p>
                  <p className="mt-0.5">
                    Afternoon extra lessons, term revision clinics, and parent progress feedback.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {FEATURED_PHOTOS.map((photo) => (
                <figure
                  key={photo.src}
                  className="bg-[#F6F8FC] border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                    <img
                      src={photo.src}
                      alt={photo.caption}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <figcaption className="p-3.5 text-xs text-slate-600 leading-snug">
                    <span className="font-semibold text-[#2457A6]">{photo.category}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{photo.caption}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* Final Sign-In & Enrolment Callout */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
          <div className="bg-[#2457A6] text-white rounded-3xl p-8 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#FFC857]">
                Already Enrolled at Ithuteng?
              </p>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-white">
                Open the learning portal with your issued account
              </h2>
              <p className="text-sm text-blue-100 leading-relaxed">
                There is no self-registration page. Learners, parents, and teachers sign in using the
                Google account activated by our Lawley 2 Administrator. Interested families can visit
                1029 Kokotela ANC, Lawley 2 to enrol their child.
              </p>
            </div>
            <div className="shrink-0">
              <button
                type="button"
                onClick={onGoToLogin}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#FFC857] text-[#26334A] font-semibold text-sm hover:bg-[#f4bc42] transition-colors cursor-pointer"
              >
                <span>Go to Portal Login</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200 py-8 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            <p className="font-display font-semibold text-sm text-[#26334A]">
              Ithuteng Extra Lessons
            </p>
            <p className="mt-0.5">
              1029 Kokotela ANC, Lawley 2, Lawley, South Africa, 1824 · Learn Today. Lead Tomorrow.
            </p>
          </div>
          <div className="flex items-center gap-5">
            <a href="#benefits" className="hover:text-[#2457A6]">
              Child Benefits
            </a>
            <a href="#phases" className="hover:text-[#2457A6]">
              CAPS Grade R–12
            </a>
            <button
              type="button"
              onClick={onGoToLogin}
              className="font-semibold text-[#2457A6] hover:underline cursor-pointer"
            >
              Portal Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
