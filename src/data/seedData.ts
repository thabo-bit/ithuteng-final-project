import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CAPS_MASTER_SUBJECTS,
  createDefaultCurriculumConfig,
  createDefaultGradeBundles,
} from './capsCurriculum';

function emailToInviteId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

async function fetchExistingDocMap(colPath: string): Promise<Map<string, Record<string, unknown>>> {
  try {
    const snap = await getDocs(collection(db, colPath));
    return new Map(snap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

async function commitInChunks(ops: Array<(batch: ReturnType<typeof writeBatch>) => void>, context: string) {
  const CHUNK_SIZE = 320;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const apply of slice) {
      apply(batch);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${context}-chunk-${i}`);
    }
  }
}

function buildDemoVideoAndPhaseLessons(actorUid: string, now: unknown) {
  return [
    {
      id: 'les-math-alg1',
      subjectId: 'subj-math',
      grade: 'Grade 11',
      term: 'Term 1',
      topic: 'Exponents, Surds & Quadratic Equations',
      moduleTitle: 'Module 1: Quadratic Equations & Factorization',
      title: 'Solving Quadratic Equations Step-by-Step',
      description: 'Master factorisation, completing the square, and the quadratic formula with worked CAPS examples.',
      content:
        '1. Always rearrange the equation into standard form ax^2 + bx + c = 0.\n2. Check for a common factor first.\n3. Factorise into two binomial brackets or apply x = (-b ± √(b² - 4ac)) / 2a.\n4. Always substitute your solutions back to verify.',
      materialType: 'video',
      fileName: 'Gr11_Algebra_Worked_Notes.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=IlNAJl36-10',
      videoPlatform: 'youtube',
      priority: 'high',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-math-seniors'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-math-trig12',
      subjectId: 'subj-math',
      grade: 'Grade 12',
      term: 'Term 2',
      topic: 'Analytical Geometry, Vectors & Compound Angles',
      moduleTitle: 'Module 2: Trigonometry Identities & Compound Angles',
      title: 'Trigonometry Compound Angles & Exam Proofs',
      description: 'Video walkthrough of sine and cosine compound-angle proofs for Grade 12 NSC Paper 2.',
      content:
        'Review sin(A ± B) and cos(A ± B) expansions from the official DBE formula sheet before solving reduction problems.',
      materialType: 'video',
      fileName: 'Gr12_Trig_Formula_Sheet.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=PUB0TaZ7bhA',
      videoPlatform: 'youtube',
      priority: 'high',
      orderIndex: 3,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-math-seniors'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-phys-newton',
      subjectId: 'subj-fet-phys',
      grade: 'Grade 11',
      term: 'Term 1',
      topic: 'Newtons Laws & Electrostatics',
      moduleTitle: 'Module 1: Free-Body Diagrams & Fnet = ma',
      title: 'Newtons Second Law & Friction Worked Video Lesson',
      description: 'How to draw free-body diagrams on inclined planes and solve two-body tension equations.',
      content:
        'Draw every force acting on each object separately: Weight (Fg), Normal (N), Tension (T), and Kinetic Friction (fk = μk N).',
      materialType: 'video',
      fileName: 'Gr11_Newtons_Laws_Summary.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=kKKM8Y-u7ds',
      videoPlatform: 'youtube',
      priority: 'high',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-math-seniors'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-eng-essay',
      subjectId: 'subj-eng',
      grade: 'Grade 11',
      term: 'Term 1',
      topic: 'PEEL Argumentative Essays',
      moduleTitle: 'Module 2: Essay Structure & Tone',
      title: 'Writing High-Scoring Argumentative Essays',
      description: 'PEEL paragraph technique, strong thesis statements, and common grammar pitfalls to avoid.',
      content:
        'Point: State your clear claim.\nEvidence: Give a concrete example or fact.\nExplanation: Connect the evidence to your main argument.\nLink: Transition smoothly to the next paragraph.',
      materialType: 'video',
      fileName: 'English_PEEL_Essay_Guide.docx',
      fileUrl: '',
      videoUrl: 'https://www.facebook.com/watch/?v=10153231379946729',
      videoPlatform: 'facebook',
      priority: 'medium',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-eng-all'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-tec-circuits',
      subjectId: 'subj-tec',
      grade: 'Grade 9',
      term: 'Term 3',
      topic: 'Ohms Law, Series/Parallel Circuits & Preserving Metals',
      moduleTitle: 'Module 3: Series & Parallel Circuits',
      title: 'Ohms Law & Circuit Symbols Video & Worksheet',
      description: 'Understand voltage, current, resistance, and draw neat schematic diagrams.',
      content: 'Remember V = I × R. In a series circuit current stays the same; in parallel, voltage stays equal across branches.',
      materialType: 'video',
      fileName: 'Gr9_Tech_Circuits_Worksheet.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=8jB6hDUqN0Y',
      videoPlatform: 'youtube',
      priority: 'normal',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-foundation-89'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-ip-fractions',
      subjectId: 'subj-ip-math',
      grade: 'Grade 6',
      term: 'Term 2',
      topic: 'Decimals, Percentages & Fractions',
      moduleTitle: 'Module 2: Equivalent Fractions & Percentages',
      title: 'Converting Fractions, Decimals & Percentages',
      description: 'Visual Intermediate Phase video lesson connecting everyday South African rand/cents to decimals and percentages.',
      content: 'Divide numerator by denominator or scale denominator to 100 to turn any common fraction into a percentage.',
      materialType: 'video',
      fileName: 'Gr6_Fractions_Practice.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=rLCheC4B62s',
      videoPlatform: 'youtube',
      priority: 'high',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-intermediate-46'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-fp-phonics',
      subjectId: 'subj-fp-math',
      grade: 'Grade 3',
      term: 'Term 1',
      topic: 'Multiplication & Division Tables',
      moduleTitle: 'Module 1: Skip Counting & Grouping',
      title: 'Foundation Phase Multiplication & Sharing Stories',
      description: 'Fun visual counting and grouping video lesson for Grade 2 and Grade 3 learners.',
      content: 'Use groups of 2, 3, 4, 5, and 10 counters to solve sharing and repeated-addition word problems.',
      materialType: 'video',
      fileName: 'Gr3_Mental_Maths_Cards.pdf',
      fileUrl: '',
      videoUrl: 'https://www.youtube.com/watch?v=dPksJHH9U8c',
      videoPlatform: 'youtube',
      priority: 'high',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-foundation-r3'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-math-pastpaper',
      subjectId: 'subj-math',
      grade: 'Grade 11',
      term: 'Term 2',
      topic: 'Functions (Hyperbola, Exponential, Parabola)',
      moduleTitle: 'Past Papers & Memo Pack',
      title: '2025 June Mathematics Paper 1 + Marking Memo',
      description: 'Official practice examination paper covering algebra, number patterns, and functions.',
      content: 'Download or work through Questions 1 to 6 under 90-minute exam conditions, then review with your tutor.',
      materialType: 'past_paper',
      fileName: 'Math_P1_June_2025_Memo.pdf',
      fileUrl: '',
      videoUrl: '',
      videoPlatform: 'none',
      priority: 'high',
      orderIndex: 2,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-math-seniors'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-ss-mapwork',
      subjectId: 'subj-ss',
      grade: 'Grade 9',
      term: 'Term 1',
      topic: 'Contour Lines, 1:50 000 Mapwork & Weathering',
      moduleTitle: 'Module 1: Contour Lines & Scale',
      title: 'Topographic Map Reading Essentials',
      description: 'Calculate straight-line distances using 1:50 000 map scales and identify landforms.',
      content: 'Multiply measured centimetres by 0.5 to convert 1:50 000 map distance directly into kilometres.',
      materialType: 'slides',
      fileName: 'SS_Mapwork_Slides.pptx',
      fileUrl: '',
      videoUrl: '',
      videoPlatform: 'none',
      priority: 'high',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-foundation-89'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'les-lo-career',
      subjectId: 'subj-lo',
      grade: 'Grade 11',
      term: 'Term 2',
      topic: 'APS Scores, Bursaries & Goal Setting',
      moduleTitle: 'Module 1: Goal Setting & Bursaries',
      title: 'Building a Weekly Exam Study Timetable',
      description: 'Practical time-blocking methods and South African university/TVET APS calculation.',
      content: 'Break study blocks into 40 minutes of focused practice followed by a 10-minute active recall check.',
      materialType: 'lesson',
      fileName: '',
      fileUrl: '',
      videoUrl: '',
      videoPlatform: 'none',
      priority: 'normal',
      orderIndex: 1,
      isPublished: true,
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-eng-all'],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function buildDefaultTimetableSlots(actorUid: string, now: unknown) {
  return [
    {
      id: 'tt-mon-fp-math',
      dayOfWeek: 'Monday',
      startTime: '14:30',
      endTime: '15:30',
      grade: 'Grade 3',
      phase: 'Foundation',
      subjectId: 'subj-fp-math',
      subjectName: 'Mathematics (Foundation)',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Room 1',
      groupId: 'grp-foundation-r3',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-mon-fet-math',
      dayOfWeek: 'Monday',
      startTime: '15:45',
      endTime: '17:00',
      grade: 'Grade 11',
      phase: 'FET',
      subjectId: 'subj-math',
      subjectName: 'Mathematics',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Hall A',
      groupId: 'grp-math-seniors',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-tue-ip-nst',
      dayOfWeek: 'Tuesday',
      startTime: '14:30',
      endTime: '15:45',
      grade: 'Grade 6',
      phase: 'Intermediate',
      subjectId: 'subj-ip-nst',
      subjectName: 'Natural Sciences and Technology (Intermediate)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Room 2',
      groupId: 'grp-intermediate-46',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-tue-fet-eng',
      dayOfWeek: 'Tuesday',
      startTime: '16:00',
      endTime: '17:15',
      grade: 'Grade 11',
      phase: 'FET',
      subjectId: 'subj-eng',
      subjectName: 'English Home Language',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Hall B',
      groupId: 'grp-eng-all',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-wed-sp-math',
      dayOfWeek: 'Wednesday',
      startTime: '15:00',
      endTime: '16:15',
      grade: 'Grade 9',
      phase: 'Senior',
      subjectId: 'subj-sp-math',
      subjectName: 'Mathematics (Senior)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Room 2',
      groupId: 'grp-foundation-89',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-thu-fet-phys',
      dayOfWeek: 'Thursday',
      startTime: '15:30',
      endTime: '17:00',
      grade: 'Grade 11',
      phase: 'FET',
      subjectId: 'subj-fet-phys',
      subjectName: 'Physical Sciences',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Science Lab',
      groupId: 'grp-math-seniors',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-fri-sp-ems',
      dayOfWeek: 'Friday',
      startTime: '14:30',
      endTime: '15:45',
      grade: 'Grade 9',
      phase: 'Senior',
      subjectId: 'subj-sp-ems',
      subjectName: 'Economic and Management Sciences (EMS)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Room 2',
      groupId: 'grp-foundation-89',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-sat-matric-clinic',
      dayOfWeek: 'Saturday',
      startTime: '09:00',
      endTime: '11:30',
      grade: 'Grade 12',
      phase: 'FET',
      subjectId: 'subj-math',
      subjectName: 'Mathematics (NSC Exam Clinic)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Main Hall',
      groupId: 'grp-math-seniors',
      createdByUid: actorUid,
      createdAt: now,
    },
  ];
}

function buildDirectoryMembers(actorUid: string) {
  return [
    {
      id: 'teacher-nkosi',
      authUid: 'teacher-nkosi',
      email: 'sipho.nkosi@ithuteng.demo',
      fullName: 'Mr. Sipho Nkosi',
      username: 'snkosi.teacher',
      role: 'teacher',
      schoolPhase: 'FET',
      grade: 'Grade 4-12',
      homeLanguageId: 'subj-eng',
      status: 'active',
      subjectIds: ['subj-math', 'subj-mlit', 'subj-fet-phys', 'subj-fet-acc', 'subj-sp-math', 'subj-sp-ns', 'subj-tec', 'subj-ip-math', 'subj-ip-nst'],
      groupIds: ['grp-math-seniors', 'grp-foundation-89', 'grp-intermediate-46'],
      teacherIds: [],
      parentIds: [],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 14,
      badges: ['Mentor Excellence'],
    },
    {
      id: 'teacher-dlamini',
      authUid: 'teacher-dlamini',
      email: 'zanele.dlamini@ithuteng.demo',
      fullName: 'Ms. Zanele Dlamini',
      username: 'zdlamini.teacher',
      role: 'teacher',
      schoolPhase: 'Foundation',
      grade: 'Grade R-12',
      homeLanguageId: 'subj-eng',
      status: 'active',
      subjectIds: ['subj-eng', 'subj-fet-fal-eng', 'subj-lo', 'subj-fet-life', 'subj-ss', 'subj-sp-lo', 'subj-ip-hl-eng', 'subj-fp-hl-eng', 'subj-fp-math', 'subj-fp-lifeskills'],
      groupIds: ['grp-eng-all', 'grp-foundation-89', 'grp-foundation-r3', 'grp-intermediate-46'],
      teacherIds: [],
      parentIds: [],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 11,
      badges: ['Literacy Champion'],
    },
    {
      id: 'learner-reabetswe',
      authUid: 'learner-reabetswe',
      email: 'reabetswe.mokoena@ithuteng.demo',
      fullName: 'Reabetswe Mokoena',
      username: 'rmokoena.gr11',
      role: 'learner',
      schoolPhase: 'FET',
      grade: 'Grade 11',
      homeLanguageId: 'subj-eng',
      status: 'active',
      subjectIds: ['subj-eng', 'subj-fet-fal-afr', 'subj-math', 'subj-lo', 'subj-fet-phys', 'subj-fet-acc', 'subj-fet-life'],
      groupIds: ['grp-math-seniors', 'grp-eng-all'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      parentIds: ['parent-mokoena', actorUid],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 7,
      badges: ['Algebra Starter', '7-Day Streak', 'Quiz Ace'],
    },
    {
      id: 'learner-thulani',
      authUid: 'learner-thulani',
      email: 'thulani.ndlovu@ithuteng.demo',
      fullName: 'Thulani Ndlovu',
      username: 'tndlovu.gr10',
      role: 'learner',
      schoolPhase: 'FET',
      grade: 'Grade 10',
      homeLanguageId: 'subj-fet-hl-zul',
      status: 'active',
      subjectIds: ['subj-fet-hl-zul', 'subj-fet-fal-eng', 'subj-mlit', 'subj-lo', 'subj-fet-bus', 'subj-fet-tour', 'subj-fet-cat'],
      groupIds: ['grp-math-seniors', 'grp-eng-all'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      parentIds: ['parent-mokoena', actorUid],
      childIds: [],
      mustChangePasscode: true,
      tempPasscodeHint: 'Temp: Lawley#2026',
      streakDays: 4,
      badges: ['Consistent Attender'],
    },
    {
      id: 'learner-lerato',
      authUid: 'learner-lerato',
      email: 'lerato.khumalo@ithuteng.demo',
      fullName: 'Lerato Khumalo',
      username: 'lkhumalo.gr9',
      role: 'learner',
      schoolPhase: 'Senior',
      grade: 'Grade 9',
      homeLanguageId: 'subj-sp-hl-eng',
      status: 'active',
      subjectIds: ['subj-sp-hl-eng', 'subj-sp-fal-eng', 'subj-sp-math', 'subj-sp-ns', 'subj-ss', 'subj-tec', 'subj-sp-ems', 'subj-sp-ca', 'subj-sp-lo'],
      groupIds: ['grp-foundation-89', 'grp-eng-all'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      parentIds: ['parent-khumalo'],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 5,
      badges: ['Tech Builder'],
    },
    {
      id: 'learner-karabo',
      authUid: 'learner-karabo',
      email: 'karabo.sithole@ithuteng.demo',
      fullName: 'Karabo Sithole',
      username: 'ksithole.gr6',
      role: 'learner',
      schoolPhase: 'Intermediate',
      grade: 'Grade 6',
      homeLanguageId: 'subj-ip-hl-ses',
      status: 'active',
      subjectIds: ['subj-ip-hl-ses', 'subj-ip-fal-eng', 'subj-ip-math', 'subj-ip-nst', 'subj-ip-ss', 'subj-ip-lifeskills'],
      groupIds: ['grp-intermediate-46'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      parentIds: ['parent-mokoena'],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 8,
      badges: ['Fraction Master'],
    },
    {
      id: 'learner-amahle',
      authUid: 'learner-amahle',
      email: 'amahle.dube@ithuteng.demo',
      fullName: 'Amahle Dube',
      username: 'adube.gr3',
      role: 'learner',
      schoolPhase: 'Foundation',
      grade: 'Grade 3',
      homeLanguageId: 'subj-fp-hl-zul',
      status: 'active',
      subjectIds: ['subj-fp-hl-zul', 'subj-fp-fal-eng', 'subj-fp-math', 'subj-fp-lifeskills'],
      groupIds: ['grp-foundation-r3'],
      teacherIds: ['teacher-dlamini', actorUid],
      parentIds: ['parent-mokoena'],
      childIds: [],
      mustChangePasscode: false,
      streakDays: 6,
      badges: ['Reading Star'],
    },
    {
      id: 'parent-mokoena',
      authUid: 'parent-mokoena',
      email: 'nomvula.mokoena@ithuteng.demo',
      fullName: 'Mrs. Nomvula Mokoena',
      username: 'nmokoena.parent',
      role: 'parent',
      schoolPhase: 'FET',
      grade: 'Parent',
      homeLanguageId: '',
      status: 'active',
      subjectIds: [],
      groupIds: [],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini'],
      parentIds: [],
      childIds: ['learner-reabetswe', 'learner-thulani', 'learner-karabo', 'learner-amahle'],
      mustChangePasscode: false,
      streakDays: 0,
      badges: [],
    },
    {
      id: 'parent-khumalo',
      authUid: 'parent-khumalo',
      email: 'bongani.khumalo@ithuteng.demo',
      fullName: 'Mr. Bongani Khumalo',
      username: 'bkhumalo.parent',
      role: 'parent',
      schoolPhase: 'Senior',
      grade: 'Parent',
      homeLanguageId: '',
      status: 'active',
      subjectIds: [],
      groupIds: [],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini'],
      parentIds: [],
      childIds: ['learner-lerato'],
      mustChangePasscode: false,
      streakDays: 0,
      badges: [],
    },
  ];
}

function buildLearningGroups(actorUid: string) {
  return [
    {
      id: 'grp-math-seniors',
      name: 'Grade 10-12 Mathematics & Sciences Support',
      grade: 'Grade 10-12',
      description: 'Focused afternoon sessions on algebra, functions, physical sciences, and exam readiness.',
      subjectIds: ['subj-math', 'subj-mlit', 'subj-fet-phys'],
      teacherIds: ['teacher-nkosi', actorUid],
      learnerIds: ['learner-reabetswe', 'learner-thulani', actorUid],
    },
    {
      id: 'grp-foundation-89',
      name: 'Senior Phase (Grades 7–9) Core Group',
      grade: 'Grade 7-9',
      description: 'Senior Phase Mathematics, Social Sciences, EMS, and Technology practicals.',
      subjectIds: ['subj-sp-math', 'subj-ss', 'subj-tec', 'subj-sp-ems'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      learnerIds: ['learner-lerato'],
    },
    {
      id: 'grp-intermediate-46',
      name: 'Intermediate Phase (Grades 4–6) Support',
      grade: 'Grade 4-6',
      description: 'Fractions, Natural Sciences & Technology, and Social Sciences study group.',
      subjectIds: ['subj-ip-hl-ses', 'subj-ip-fal-eng', 'subj-ip-math', 'subj-ip-nst', 'subj-ip-ss'],
      teacherIds: ['teacher-nkosi', 'teacher-dlamini', actorUid],
      learnerIds: ['learner-karabo'],
    },
    {
      id: 'grp-foundation-r3',
      name: 'Foundation Phase (Grades R–3) Club',
      grade: 'Grade R-3',
      description: 'Early phonics, mental arithmetic, and Life Skills afternoon tutoring.',
      subjectIds: ['subj-fp-hl-zul', 'subj-fp-fal-eng', 'subj-fp-math', 'subj-fp-lifeskills'],
      teacherIds: ['teacher-dlamini', actorUid],
      learnerIds: ['learner-amahle'],
    },
    {
      id: 'grp-eng-all',
      name: 'Languages & Life Orientation Mastery',
      grade: 'All Grades',
      description: 'Essay structure, comprehension strategies, and life skills.',
      subjectIds: ['subj-eng', 'subj-lo'],
      teacherIds: ['teacher-dlamini', actorUid],
      learnerIds: ['learner-reabetswe', 'learner-thulani', 'learner-lerato', actorUid],
    },
  ];
}

function buildExtraTimetableSlots(actorUid: string, now: unknown) {
  return [
    {
      id: 'tt-mon-sp-ss',
      dayOfWeek: 'Monday',
      startTime: '14:30',
      endTime: '15:30',
      grade: 'Grade 9',
      phase: 'Senior',
      subjectId: 'subj-ss',
      subjectName: 'Social Sciences (History & Geography)',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Room 2',
      groupId: 'grp-foundation-89',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-mon-fet-acc',
      dayOfWeek: 'Monday',
      startTime: '17:00',
      endTime: '18:00',
      grade: 'Grade 11',
      phase: 'FET',
      subjectId: 'subj-fet-acc',
      subjectName: 'Accounting',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Hall A',
      groupId: 'grp-math-seniors',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-tue-fp-hl',
      dayOfWeek: 'Tuesday',
      startTime: '14:15',
      endTime: '15:15',
      grade: 'Grade 3',
      phase: 'Foundation',
      subjectId: 'subj-fp-hl-zul',
      subjectName: 'isiZulu Home Language (Foundation)',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Room 1',
      groupId: 'grp-foundation-r3',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-wed-ip-math',
      dayOfWeek: 'Wednesday',
      startTime: '14:30',
      endTime: '15:45',
      grade: 'Grade 6',
      phase: 'Intermediate',
      subjectId: 'subj-ip-math',
      subjectName: 'Mathematics (Intermediate)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Room 1',
      groupId: 'grp-intermediate-46',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-wed-fet-lo',
      dayOfWeek: 'Wednesday',
      startTime: '16:15',
      endTime: '17:15',
      grade: 'Grade 11',
      phase: 'FET',
      subjectId: 'subj-lo',
      subjectName: 'Life Orientation',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Hall B',
      groupId: 'grp-eng-all',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-thu-fp-ls',
      dayOfWeek: 'Thursday',
      startTime: '14:30',
      endTime: '15:30',
      grade: 'Grade 3',
      phase: 'Foundation',
      subjectId: 'subj-fp-lifeskills',
      subjectName: 'Life Skills (Beginning Knowledge & Arts)',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Room 1',
      groupId: 'grp-foundation-r3',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-thu-sp-tec',
      dayOfWeek: 'Thursday',
      startTime: '15:00',
      endTime: '16:15',
      grade: 'Grade 9',
      phase: 'Senior',
      subjectId: 'subj-tec',
      subjectName: 'Technology',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Science Lab',
      groupId: 'grp-foundation-89',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-fri-ip-ss',
      dayOfWeek: 'Friday',
      startTime: '14:15',
      endTime: '15:15',
      grade: 'Grade 6',
      phase: 'Intermediate',
      subjectId: 'subj-ip-ss',
      subjectName: 'Social Sciences (Intermediate)',
      teacherName: 'Ms. Zanele Dlamini',
      roomOrLink: 'Lawley Room 1',
      groupId: 'grp-intermediate-46',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-fri-fet-mlit',
      dayOfWeek: 'Friday',
      startTime: '15:30',
      endTime: '16:45',
      grade: 'Grade 10',
      phase: 'FET',
      subjectId: 'subj-mlit',
      subjectName: 'Mathematical Literacy',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Hall A',
      groupId: 'grp-math-seniors',
      createdByUid: actorUid,
      createdAt: now,
    },
    {
      id: 'tt-sat-sp-ns',
      dayOfWeek: 'Saturday',
      startTime: '10:00',
      endTime: '11:30',
      grade: 'Grade 9',
      phase: 'Senior',
      subjectId: 'subj-sp-ns',
      subjectName: 'Natural Sciences (Senior)',
      teacherName: 'Mr. Sipho Nkosi',
      roomOrLink: 'Lawley Science Lab',
      groupId: 'grp-foundation-89',
      createdByUid: actorUid,
      createdAt: now,
    },
  ];
}

function buildDemoAssessments(actorUid: string) {
  return [
    {
      id: 'asmt-math-quiz1',
      title: 'Algebra & Factorization Check-In Quiz',
      type: 'quiz',
      subjectId: 'subj-math',
      grade: 'Grade 11',
      schoolPhase: 'FET',
      topic: 'Exponents, Surds & Quadratic Equations',
      instructions: 'Answer all 4 questions carefully. Objective questions are marked automatically.',
      totalMarks: 20,
      passMark: 10,
      timeLimitMinutes: 20,
      dueDate: '2026-12-20',
      status: 'published',
      aiGenerated: false,
      allowRetry: true,
      randomizeQuestions: false,
      questions: [
        {
          id: 'q1',
          type: 'multiple_choice',
          prompt: 'Solve for x: x^2 - 5x + 6 = 0',
          options: ['x = 2 or x = 3', 'x = -2 or x = -3', 'x = 1 or x = 6', 'x = -1 or x = 6'],
          correctAnswer: 'x = 2 or x = 3',
          marks: 5,
          explanation: '(x - 2)(x - 3) = 0 gives x = 2 or x = 3.',
        },
        {
          id: 'q2',
          type: 'true_false',
          prompt: 'True or False: The discriminant b^2 - 4ac determines the nature of the roots of a quadratic equation.',
          options: ['True', 'False'],
          correctAnswer: 'True',
          marks: 5,
          explanation: 'If b^2 - 4ac >= 0, the roots are real.',
        },
        {
          id: 'q3',
          type: 'fill_blank',
          prompt: 'Factorise completely: x^2 - 9 = (x - 3)(___)',
          options: [],
          correctAnswer: 'x + 3',
          marks: 5,
          explanation: 'Difference of two squares: a^2 - b^2 = (a - b)(a + b).',
        },
        {
          id: 'q4',
          type: 'short_answer',
          prompt: 'Explain in one sentence why we check our solutions in rational equations.',
          options: [],
          correctAnswer: 'To avoid dividing by zero or extraneous roots.',
          marks: 5,
          explanation: 'Denominators cannot equal zero.',
        },
      ],
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-math-seniors'],
    },
    {
      id: 'asmt-eng-test1',
      title: 'English Comprehension & Grammar Formal Test',
      type: 'test',
      subjectId: 'subj-eng',
      grade: 'Grade 11',
      schoolPhase: 'FET',
      topic: 'PEEL Argumentative Essays',
      instructions: 'Complete all questions in full sentences where requested.',
      totalMarks: 25,
      passMark: 13,
      timeLimitMinutes: 30,
      dueDate: '2026-12-22',
      status: 'published',
      aiGenerated: false,
      allowRetry: false,
      randomizeQuestions: false,
      questions: [
        {
          id: 'eq1',
          type: 'multiple_choice',
          prompt: 'Which sentence uses the passive voice correctly?',
          options: [
            'The learners completed the assignment.',
            'The assignment was completed by the learners.',
            'Completing the assignment was fast.',
            'The learners are writing essays.',
          ],
          correctAnswer: 'The assignment was completed by the learners.',
          marks: 5,
          explanation: 'The object becomes the grammatical subject.',
        },
        {
          id: 'eq2',
          type: 'true_false',
          prompt: 'True or False: A thesis statement should clearly state your main argument in the introduction.',
          options: ['True', 'False'],
          correctAnswer: 'True',
          marks: 5,
          explanation: 'A clear thesis anchors the entire essay.',
        },
        {
          id: 'eq3',
          type: 'long_answer',
          prompt: 'Write a short PEEL paragraph (4-5 lines) explaining why extra lessons help learners succeed.',
          options: [],
          correctAnswer: 'Teacher-marked rubric based on Point, Evidence, Explanation, Link.',
          marks: 15,
          explanation: 'Marked by Ms. Dlamini for structure and clarity.',
        },
      ],
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-eng-all'],
    },
    {
      id: 'asmt-ip-frac-quiz',
      title: 'Grade 6 Fractions, Decimals & Percentages Quiz',
      type: 'quiz',
      subjectId: 'subj-ip-math',
      grade: 'Grade 6',
      schoolPhase: 'Intermediate',
      topic: 'Decimals, Percentages & Fractions',
      instructions: 'Show your understanding of equivalent fractions and South African currency percentages.',
      totalMarks: 15,
      passMark: 8,
      timeLimitMinutes: 15,
      dueDate: '2026-12-16',
      status: 'published',
      aiGenerated: false,
      allowRetry: true,
      randomizeQuestions: false,
      questions: [
        {
          id: 'ipq1',
          type: 'multiple_choice',
          prompt: 'Which percentage is equal to the fraction 3/4?',
          options: ['25%', '50%', '75%', '80%'],
          correctAnswer: '75%',
          marks: 5,
          explanation: '3/4 = 75/100 = 75%.',
        },
        {
          id: 'ipq2',
          type: 'true_false',
          prompt: 'True or False: R0.50 is equal to half of R1.00 (50%).',
          options: ['True', 'False'],
          correctAnswer: 'True',
          marks: 5,
          explanation: '50 cents out of 100 cents is 0.50 or 50%.',
        },
        {
          id: 'ipq3',
          type: 'fill_blank',
          prompt: 'Write 0.25 as a simplified common fraction: ___',
          options: [],
          correctAnswer: '1/4',
          marks: 5,
          explanation: '25/100 simplifies to 1/4.',
        },
      ],
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-intermediate-46'],
    },
    {
      id: 'asmt-fp-math-quiz',
      title: 'Grade 3 Skip-Counting & Sharing Quiz',
      type: 'quiz',
      subjectId: 'subj-fp-math',
      grade: 'Grade 3',
      schoolPhase: 'Foundation',
      topic: 'Multiplication & Division Tables',
      instructions: 'Count carefully in 2s, 5s, and 10s to answer each question.',
      totalMarks: 15,
      passMark: 8,
      timeLimitMinutes: 15,
      dueDate: '2026-12-17',
      status: 'published',
      aiGenerated: false,
      allowRetry: true,
      randomizeQuestions: false,
      questions: [
        {
          id: 'fpq1',
          type: 'multiple_choice',
          prompt: 'What is 5 groups of 4 apples?',
          options: ['15', '20', '25', '9'],
          correctAnswer: '20',
          marks: 5,
          explanation: '5 x 4 = 20.',
        },
        {
          id: 'fpq2',
          type: 'multiple_choice',
          prompt: 'Share 18 pencils equally among 3 learners. How many does each learner get?',
          options: ['5', '6', '7', '9'],
          correctAnswer: '6',
          marks: 5,
          explanation: '18 / 3 = 6.',
        },
        {
          id: 'fpq3',
          type: 'true_false',
          prompt: 'True or False: 10 x 7 equals 70.',
          options: ['True', 'False'],
          correctAnswer: 'True',
          marks: 5,
          explanation: 'Counting seven 10s gives 70.',
        },
      ],
      teacherUid: actorUid,
      teacherName: 'Ms. Zanele Dlamini',
      groupIds: ['grp-foundation-r3'],
    },
    {
      id: 'asmt-sp-tech-draft',
      title: 'Grade 9 Series & Parallel Circuits AI Revision Draft',
      type: 'revision',
      subjectId: 'subj-tec',
      grade: 'Grade 9',
      schoolPhase: 'Senior',
      topic: 'Ohms Law, Series/Parallel Circuits & Preserving Metals',
      instructions: 'AI-drafted CAPS revision questions ready for teacher review before publishing.',
      totalMarks: 15,
      passMark: 8,
      timeLimitMinutes: 20,
      dueDate: '2026-12-21',
      status: 'draft',
      aiGenerated: true,
      allowRetry: true,
      randomizeQuestions: false,
      questions: [
        {
          id: 'tq1',
          type: 'multiple_choice',
          prompt: 'In a parallel circuit with two identical bulbs, what happens if one bulb breaks?',
          options: [
            'The second bulb stays lit',
            'Both bulbs go off immediately',
            'Voltage drops to zero across the battery',
            'Resistance becomes infinite in the battery',
          ],
          correctAnswer: 'The second bulb stays lit',
          marks: 5,
          explanation: 'Parallel branches provide independent current paths.',
        },
        {
          id: 'tq2',
          type: 'short_answer',
          prompt: 'State Ohm’s Law formula connecting voltage (V), current (I), and resistance (R).',
          options: [],
          correctAnswer: 'V = I x R',
          marks: 10,
          explanation: 'Voltage equals current multiplied by resistance.',
        },
      ],
      teacherUid: actorUid,
      teacherName: 'Mr. Sipho Nkosi',
      groupIds: ['grp-foundation-89'],
    },
  ];
}

function buildDemoSubmissions(actorUid: string) {
  return [
    {
      id: 'sub-reabetswe-math1',
      assessmentId: 'asmt-math-quiz1',
      assessmentTitle: 'Algebra & Factorization Check-In Quiz',
      subjectId: 'subj-math',
      learnerUid: 'learner-reabetswe',
      learnerName: 'Reabetswe Mokoena',
      parentUids: ['parent-mokoena', actorUid],
      answers: [
        { questionId: 'q1', response: 'x = 2 or x = 3', marksAwarded: 5 },
        { questionId: 'q2', response: 'True', marksAwarded: 5 },
        { questionId: 'q3', response: 'x + 3', marksAwarded: 5 },
        { questionId: 'q4', response: 'To make sure we do not divide by zero.', marksAwarded: 4 },
      ],
      autoScore: 15,
      finalScore: 19,
      totalMarks: 20,
      percentage: 95,
      status: 'marked',
      teacherFeedback: 'Excellent work on factorization, Reabetswe! Keep checking denominators.',
      gradedByUid: actorUid,
    },
    {
      id: 'sub-thulani-math1',
      assessmentId: 'asmt-math-quiz1',
      assessmentTitle: 'Algebra & Factorization Check-In Quiz',
      subjectId: 'subj-math',
      learnerUid: 'learner-thulani',
      learnerName: 'Thulani Ndlovu',
      parentUids: ['parent-mokoena', actorUid],
      answers: [
        { questionId: 'q1', response: 'x = -2 or x = -3', marksAwarded: 0 },
        { questionId: 'q2', response: 'True', marksAwarded: 5 },
        { questionId: 'q3', response: 'x - 3', marksAwarded: 0 },
        { questionId: 'q4', response: 'To check the answer.', marksAwarded: 3 },
      ],
      autoScore: 5,
      finalScore: 8,
      totalMarks: 20,
      percentage: 40,
      status: 'marked',
      teacherFeedback: 'Thulani, watch your signs when factorising trinomials and difference of squares. Let us revise Module 1 together.',
      gradedByUid: actorUid,
    },
    {
      id: 'sub-reabetswe-eng1',
      assessmentId: 'asmt-eng-test1',
      assessmentTitle: 'English Comprehension & Grammar Formal Test',
      subjectId: 'subj-eng',
      learnerUid: 'learner-reabetswe',
      learnerName: 'Reabetswe Mokoena',
      parentUids: ['parent-mokoena', actorUid],
      answers: [
        { questionId: 'eq1', response: 'The assignment was completed by the learners.', marksAwarded: 5 },
        { questionId: 'eq2', response: 'True', marksAwarded: 5 },
        { questionId: 'eq3', response: 'Extra lessons provide structured practice and personal teacher guidance...', marksAwarded: 12 },
      ],
      autoScore: 10,
      finalScore: 22,
      totalMarks: 25,
      percentage: 88,
      status: 'marked',
      teacherFeedback: 'Very strong PEEL paragraph structure and confident vocabulary.',
      gradedByUid: actorUid,
    },
    {
      id: 'sub-lerato-eng1',
      assessmentId: 'asmt-eng-test1',
      assessmentTitle: 'English Comprehension & Grammar Formal Test',
      subjectId: 'subj-eng',
      learnerUid: 'learner-lerato',
      learnerName: 'Lerato Khumalo',
      parentUids: ['parent-khumalo'],
      answers: [
        { questionId: 'eq1', response: 'The assignment was completed by the learners.', marksAwarded: 5 },
        { questionId: 'eq2', response: 'True', marksAwarded: 5 },
        { questionId: 'eq3', response: 'Extra lessons help us ask questions after school.', marksAwarded: 0 },
      ],
      autoScore: 10,
      finalScore: 10,
      totalMarks: 25,
      percentage: 40,
      status: 'submitted',
      teacherFeedback: '',
      gradedByUid: '',
    },
    {
      id: 'sub-karabo-frac1',
      assessmentId: 'asmt-ip-frac-quiz',
      assessmentTitle: 'Grade 6 Fractions, Decimals & Percentages Quiz',
      subjectId: 'subj-ip-math',
      learnerUid: 'learner-karabo',
      learnerName: 'Karabo Sithole',
      parentUids: ['parent-mokoena', actorUid],
      answers: [
        { questionId: 'ipq1', response: '75%', marksAwarded: 5 },
        { questionId: 'ipq2', response: 'True', marksAwarded: 5 },
        { questionId: 'ipq3', response: '1/4', marksAwarded: 5 },
      ],
      autoScore: 15,
      finalScore: 15,
      totalMarks: 15,
      percentage: 100,
      status: 'marked',
      teacherFeedback: 'Full marks, Karabo! Fantastic confidence with percentages and money.',
      gradedByUid: actorUid,
    },
    {
      id: 'sub-amahle-fp1',
      assessmentId: 'asmt-fp-math-quiz',
      assessmentTitle: 'Grade 3 Skip-Counting & Sharing Quiz',
      subjectId: 'subj-fp-math',
      learnerUid: 'learner-amahle',
      learnerName: 'Amahle Dube',
      parentUids: ['parent-mokoena', actorUid],
      answers: [
        { questionId: 'fpq1', response: '20', marksAwarded: 5 },
        { questionId: 'fpq2', response: '6', marksAwarded: 5 },
        { questionId: 'fpq3', response: 'True', marksAwarded: 5 },
      ],
      autoScore: 15,
      finalScore: 15,
      totalMarks: 15,
      percentage: 100,
      status: 'marked',
      teacherFeedback: 'Wonderful skip-counting and equal-sharing work, Amahle!',
      gradedByUid: actorUid,
    },
  ];
}

function buildDemoAnnouncements(actorUid: string, actorName: string) {
  return [
    {
      id: 'ann-holiday-2027',
      title: 'Happy Holidays — Reopening 4 January 2027',
      body: 'Ithuteng Extra Lessons (1029 Kokotela ANC, Lawley 2) will be closed for the festive season and will reopen on 4 January 2027. We wish all learners and parents safe, restful holidays and a bright New Year!',
      category: 'holiday',
      imageUrl: '/assets/aistudio/952692581_17914904865483297_1029583958690447379_n_975540ff.jpg',
      attachmentName: '2027_Term1_Calendar.pdf',
      targetAudience: 'all',
      groupIds: [],
      publishDate: '2026-12-11',
      expiryDate: '2027-01-10',
      pinned: true,
      authorUid: actorUid,
      authorName: actorName,
    },
    {
      id: 'ann-awards-2026',
      title: 'Term Awards Ceremony — Congratulations to Our Achievers!',
      body: 'Well done to all Lawley 2 learners who received Merit Certificates and Academic Excellence trophies! Keep working consistently through our online revision modules.',
      category: 'general',
      imageUrl: '/assets/aistudio/869454049_17909713869483297_5717916456787610062_n_07bc0ffa.jpg',
      attachmentName: '',
      targetAudience: 'all',
      groupIds: [],
      publishDate: '2026-12-09',
      expiryDate: '2027-02-01',
      pinned: false,
      authorUid: actorUid,
      authorName: actorName,
    },
    {
      id: 'ann-math-revision',
      title: 'CAPS Grade R–12 Curriculum & Video Lessons Now Live',
      body: 'Foundation, Intermediate, Senior, and FET CAPS subjects with video lessons, grade topics, and Home Language pathways are now active across all Lawley 2 learning groups.',
      category: 'materials',
      imageUrl: '/assets/aistudio/852693460_17908386852483297_2220720911202254999_n_9fd29afe.jpg',
      attachmentName: 'CAPS_2027_Timetable.pdf',
      targetAudience: 'learners',
      groupIds: ['grp-math-seniors'],
      publishDate: '2026-12-10',
      expiryDate: '2027-01-30',
      pinned: false,
      authorUid: actorUid,
      authorName: 'Mr. Sipho Nkosi',
    },
  ];
}

function buildDemoCalendarEvents() {
  return [
    {
      id: 'evt-dec-12-sat-clinic',
      title: 'Saturday Matric & Grade 9 STEM Clinic',
      description: 'Morning booster sessions at Lawley Main Hall and Science Lab.',
      eventType: 'revision',
      startDate: '2026-12-12',
      endDate: '2026-12-12',
      subjectId: 'subj-math',
      audience: 'learners',
      groupIds: ['grp-math-seniors', 'grp-foundation-89'],
    },
    {
      id: 'evt-math-session',
      title: 'Grade 10-12 Quadratic Equations Workshop',
      description: 'Live revision clinic with Mr. Nkosi at Lawley 2 Centre & Online.',
      eventType: 'lesson',
      startDate: '2026-12-14',
      endDate: '2026-12-14',
      subjectId: 'subj-math',
      audience: 'learners',
      groupIds: ['grp-math-seniors'],
    },
    {
      id: 'evt-dec-15-phonics',
      title: 'Foundation Phase Reading & Phonics Circle',
      description: 'Grade R–3 guided story reading and multiplication games.',
      eventType: 'lesson',
      startDate: '2026-12-15',
      endDate: '2026-12-15',
      subjectId: 'subj-fp-math',
      audience: 'learners',
      groupIds: ['grp-foundation-r3'],
    },
    {
      id: 'evt-dec-16-ip-frac',
      title: 'Grade 6 Fractions & Percentages Quiz',
      description: 'Intermediate Phase online check-in quiz (15 marks).',
      eventType: 'quiz',
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      subjectId: 'subj-ip-math',
      audience: 'learners',
      groupIds: ['grp-intermediate-46'],
    },
    {
      id: 'evt-dec-17-tech-lab',
      title: 'Senior Phase Technology Circuit Practical',
      description: 'Hands-on series and parallel circuits worksheet submission.',
      eventType: 'assignment',
      startDate: '2026-12-17',
      endDate: '2026-12-17',
      subjectId: 'subj-tec',
      audience: 'learners',
      groupIds: ['grp-foundation-89'],
    },
    {
      id: 'evt-dec-18-fees-due',
      title: 'December Tuition Settlement Reminder',
      description: 'Final day for December extra-lessons tuition arrangements at Lawley 2.',
      eventType: 'notice',
      startDate: '2026-12-18',
      endDate: '2026-12-18',
      subjectId: '',
      audience: 'parents',
      groupIds: [],
    },
    {
      id: 'evt-dec-19-parents',
      title: 'Parent-Teacher Term Progress Check-In',
      description: 'One-on-one feedback slots with Mr. Nkosi & Ms. Dlamini.',
      eventType: 'notice',
      startDate: '2026-12-19',
      endDate: '2026-12-19',
      subjectId: '',
      audience: 'parents',
      groupIds: [],
    },
    {
      id: 'evt-math-quiz-due',
      title: 'Algebra & Factorization Quiz Deadline',
      description: 'Complete the 20-mark online check-in quiz before 18:00.',
      eventType: 'quiz',
      startDate: '2026-12-20',
      endDate: '2026-12-20',
      subjectId: 'subj-math',
      audience: 'learners',
      groupIds: ['grp-math-seniors'],
    },
    {
      id: 'evt-eng-test',
      title: 'English Comprehension Formal Test',
      description: 'Covers PEEL essay writing and passive voice.',
      eventType: 'test',
      startDate: '2026-12-22',
      endDate: '2026-12-22',
      subjectId: 'subj-eng',
      audience: 'all',
      groupIds: ['grp-eng-all'],
    },
    {
      id: 'evt-dec-24-festive-close',
      title: 'Festive Season Centre Closure Starts',
      description: 'Campus closes for Christmas & New Year; online revision videos remain open.',
      eventType: 'holiday',
      startDate: '2026-12-24',
      endDate: '2027-01-03',
      subjectId: '',
      audience: 'all',
      groupIds: [],
    },
    {
      id: 'evt-reopen-2027',
      title: 'Ithuteng Extra Lessons Reopens (Term 1)',
      description: 'Classes resume at 1029 Kokotela ANC, Lawley 2.',
      eventType: 'holiday',
      startDate: '2027-01-04',
      endDate: '2027-01-04',
      subjectId: '',
      audience: 'all',
      groupIds: [],
    },
    {
      id: 'evt-jan-06-diagnostic',
      title: '2027 Term 1 CAPS Diagnostic Baseline',
      description: 'Short diagnostic check-ins for Mathematics and Home Languages.',
      eventType: 'test',
      startDate: '2027-01-06',
      endDate: '2027-01-06',
      subjectId: 'subj-math',
      audience: 'all',
      groupIds: [],
    },
  ];
}

function buildDemoLeaderboard() {
  return [
    {
      id: 'lb-math-1',
      subjectId: 'subj-math',
      grade: 'Grade 11',
      learnerUid: 'learner-reabetswe',
      maskedName: 'R*** M***',
      averageScore: 95,
      assessmentsCount: 3,
    },
    {
      id: 'lb-math-2',
      subjectId: 'subj-math',
      grade: 'Grade 11',
      learnerUid: 'learner-lerato',
      maskedName: 'Learner 02',
      averageScore: 84,
      assessmentsCount: 3,
    },
    {
      id: 'lb-math-3',
      subjectId: 'subj-math',
      grade: 'Grade 10',
      learnerUid: 'learner-thulani',
      maskedName: 'Learner 03',
      averageScore: 62,
      assessmentsCount: 2,
    },
    {
      id: 'lb-eng-1',
      subjectId: 'subj-eng',
      grade: 'Grade 11',
      learnerUid: 'learner-reabetswe',
      maskedName: 'R*** M***',
      averageScore: 88,
      assessmentsCount: 2,
    },
    {
      id: 'lb-ip-1',
      subjectId: 'subj-ip-math',
      grade: 'Grade 6',
      learnerUid: 'learner-karabo',
      maskedName: 'K*** S***',
      averageScore: 100,
      assessmentsCount: 2,
    },
    {
      id: 'lb-fp-1',
      subjectId: 'subj-fp-math',
      grade: 'Grade 3',
      learnerUid: 'learner-amahle',
      maskedName: 'A*** D***',
      averageScore: 100,
      assessmentsCount: 1,
    },
    {
      id: 'lb-tec-1',
      subjectId: 'subj-tec',
      grade: 'Grade 9',
      learnerUid: 'learner-lerato',
      maskedName: 'L*** K***',
      averageScore: 86,
      assessmentsCount: 2,
    },
  ];
}

function buildDemoLessonProgress() {
  return [
    {
      id: 'prog-reabetswe-alg1',
      lessonId: 'les-math-alg1',
      subjectId: 'subj-math',
      learnerUid: 'learner-reabetswe',
      completed: true,
      progressPercent: 100,
    },
    {
      id: 'prog-reabetswe-eng1',
      lessonId: 'les-eng-essay',
      subjectId: 'subj-eng',
      learnerUid: 'learner-reabetswe',
      completed: true,
      progressPercent: 100,
    },
    {
      id: 'prog-karabo-frac',
      lessonId: 'les-ip-fractions',
      subjectId: 'subj-ip-math',
      learnerUid: 'learner-karabo',
      completed: true,
      progressPercent: 100,
    },
    {
      id: 'prog-amahle-phonics',
      lessonId: 'les-fp-phonics',
      subjectId: 'subj-fp-math',
      learnerUid: 'learner-amahle',
      completed: true,
      progressPercent: 100,
    },
    {
      id: 'prog-lerato-ss',
      lessonId: 'les-ss-mapwork',
      subjectId: 'subj-ss',
      learnerUid: 'learner-lerato',
      completed: true,
      progressPercent: 100,
    },
  ];
}

export async function ensureCapsDemoUpgraded(actorUid: string): Promise<boolean> {
  const curriculumRef = doc(db, 'curriculumConfig', 'global');
  let exists = false;
  try {
    const snap = await getDoc(curriculumRef);
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'curriculumConfig/global');
  }
  if (exists) {
    return false;
  }

  const now = serverTimestamp();
  const [existingSubjs, existingLessons, existingSlots, existingGroups, existingDirs] =
    await Promise.all([
      fetchExistingDocMap('subjects'),
      fetchExistingDocMap('lessons'),
      fetchExistingDocMap('timetableSlots'),
      fetchExistingDocMap('groups'),
      fetchExistingDocMap('directory'),
    ]);

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  ops.push((batch) => {
    batch.set(curriculumRef, {
      ...createDefaultCurriculumConfig(actorUid),
      updatedAt: now,
    });
  });

  for (const s of CAPS_MASTER_SUBJECTS) {
    const prev = existingSubjs.get(s.id);
    if (!prev) {
      ops.push((batch) => {
        batch.set(doc(db, 'subjects', s.id), {
          ...s,
          teacherUids: Array.from(new Set([...(s.teacherUids ?? []), actorUid])),
          createdAt: now,
          updatedAt: now,
        });
      });
    } else if (!prev.phase) {
      ops.push((batch) => {
        batch.update(doc(db, 'subjects', s.id), {
          ...s,
          teacherUids: Array.from(new Set([...(s.teacherUids ?? []), actorUid])),
          ...(!prev.createdAt ? { createdAt: now } : {}),
          updatedAt: now,
        });
      });
    }
  }

  for (const bundle of createDefaultGradeBundles(actorUid)) {
    ops.push((batch) => {
      batch.set(doc(db, 'gradeBundles', bundle.id), {
        ...bundle,
        updatedAt: now,
      });
    });
  }

  for (const slot of buildDefaultTimetableSlots(actorUid, now)) {
    if (!existingSlots.has(slot.id)) {
      ops.push((batch) => {
        batch.set(doc(db, 'timetableSlots', slot.id), slot);
      });
    }
  }

  for (const lesson of buildDemoVideoAndPhaseLessons(actorUid, now)) {
    if (!existingLessons.has(lesson.id)) {
      ops.push((batch) => {
        batch.set(doc(db, 'lessons', lesson.id), lesson);
      });
    }
  }

  for (const g of buildLearningGroups(actorUid)) {
    if (!existingGroups.has(g.id)) {
      ops.push((batch) => {
        batch.set(doc(db, 'groups', g.id), {
          ...g,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  for (const m of buildDirectoryMembers(actorUid)) {
    if (!existingDirs.has(m.id)) {
      ops.push((batch) => {
        batch.set(doc(db, 'directory', m.id), {
          ...m,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  await commitInChunks(ops, 'caps-upgrade');
  return true;
}

const DEMO_PLANNER_IDS = [
  'plan-demo-1',
  'plan-reabetswe-1',
  'plan-reabetswe-2',
  'plan-reabetswe-3',
  'plan-thulani-1',
  'plan-thulani-2',
  'plan-thulani-3',
  'plan-lerato-1',
  'plan-lerato-2',
  'plan-karabo-1',
  'plan-karabo-2',
  'plan-amahle-1',
  'plan-amahle-2',
];

const DEMO_ATTENDANCE_IDS = ['att-1', 'att-2', 'att-3', 'att-4', 'att-5', 'att-6', 'att-7'];
const DEMO_FEE_IDS = ['fee-thulani-dec', 'fee-reabetswe-dec', 'fee-karabo-dec'];
const DEMO_AI_REPORT_IDS = ['airep-thulani-math', 'airep-reabetswe-math'];
const DEMO_FEEDBACK_IDS = ['pfb-demo-1', 'pfb-demo-2'];
const DEMO_NOTIFICATION_IDS = ['notif-demo-1', 'notif-demo-2', 'notif-demo-3', 'notif-demo-4', 'notif-demo-5'];
const DEMO_ROOM_IDS = [
  'room-math-gr11',
  'room-parent-mokoena',
  'room-eng-essay-hub',
  'room-senior-stem',
  'room-lawley-staff',
];
const DEMO_MESSAGE_IDS_BY_ROOM: Record<string, string[]> = {
  'room-math-gr11': ['msg-math-01', 'msg-math-02', 'msg-math-03', 'msg-math-04', 'msg-math-05'],
  'room-parent-mokoena': ['msg-parent-01', 'msg-parent-02', 'msg-parent-03', 'msg-parent-04'],
  'room-eng-essay-hub': ['msg-eng-01', 'msg-eng-02', 'msg-eng-03', 'msg-eng-04'],
  'room-senior-stem': ['msg-stem-01', 'msg-stem-02', 'msg-stem-03'],
  'room-lawley-staff': ['msg-staff-01', 'msg-staff-02', 'msg-staff-03'],
};

export async function ensureRichDemoPack(
  actorUid: string,
  actorName: string,
  options?: { forceScan?: boolean }
): Promise<number> {
  const sentinelRef = doc(db, 'auditLogs', 'log-rich-demo-v3');
  const forceScan = options?.forceScan === true;

  if (!forceScan) {
    let alreadyApplied = false;
    try {
      const snap = await getDoc(sentinelRef);
      alreadyApplied = snap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'auditLogs/log-rich-demo-v3');
    }
    if (alreadyApplied) {
      return 0;
    }
  }

  const now = serverTimestamp();
  const [
    modConfigSnap,
    currConfigSnap,
    exBundles,
    exSubjects,
    exDirs,
    exInvites,
    exGroups,
    exLessons,
    exProgress,
    exSlots,
    exPlans,
    exEvents,
    exAsmts,
    exSubs,
    exAtts,
    exFees,
    exReports,
    exFeedback,
    exNotifs,
    exLeaderboard,
    exAnnouncements,
    exRooms,
    exAuditLogs,
  ] = await Promise.all([
    getDoc(doc(db, 'moderationConfig', 'global')).catch(() => null),
    getDoc(doc(db, 'curriculumConfig', 'global')).catch(() => null),
    fetchExistingDocMap('gradeBundles'),
    fetchExistingDocMap('subjects'),
    fetchExistingDocMap('directory'),
    fetchExistingDocMap('userInvites'),
    fetchExistingDocMap('groups'),
    fetchExistingDocMap('lessons'),
    fetchExistingDocMap('lessonProgress'),
    fetchExistingDocMap('timetableSlots'),
    fetchExistingDocMap('studyPlanner'),
    fetchExistingDocMap('calendarEvents'),
    fetchExistingDocMap('assessments'),
    fetchExistingDocMap('submissions'),
    fetchExistingDocMap('attendance'),
    fetchExistingDocMap('fees'),
    fetchExistingDocMap('aiReports'),
    fetchExistingDocMap('parentFeedback'),
    fetchExistingDocMap('notifications'),
    fetchExistingDocMap('leaderboardEntries'),
    fetchExistingDocMap('announcements'),
    fetchExistingDocMap('chatRooms'),
    fetchExistingDocMap('auditLogs'),
  ]);

  const opsCore: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let addedCount = 0;

  if (!modConfigSnap?.exists()) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'moderationConfig', 'global'), {
        allowAiAnalysis: true,
        enableTeacherAiReports: true,
        enableLearnerAiInsights: true,
        enableParentAiReports: true,
        requireAdminApprovalForParentAi: true,
        enableAiChatModeration: true,
        enableLeaderboards: true,
        allowLearnerChatImages: false,
        blockedWords: ['stupid', 'idiot', 'cheat', 'shut up'],
        updatedByUid: actorUid,
        updatedAt: now,
      });
    });
  }

  if (!currConfigSnap?.exists()) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'curriculumConfig', 'global'), {
        ...createDefaultCurriculumConfig(actorUid),
        updatedAt: now,
      });
    });
  }

  for (const bundle of createDefaultGradeBundles(actorUid)) {
    if (!exBundles.has(bundle.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'gradeBundles', bundle.id), {
          ...bundle,
          updatedAt: now,
        });
      });
    }
  }

  for (const s of CAPS_MASTER_SUBJECTS) {
    const prev = exSubjects.get(s.id);
    if (!prev) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'subjects', s.id), {
          ...s,
          teacherUids: Array.from(new Set([...(s.teacherUids ?? []), actorUid])),
          createdAt: now,
          updatedAt: now,
        });
      });
    } else if (!prev.phase) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.update(doc(db, 'subjects', s.id), {
          ...s,
          teacherUids: Array.from(new Set([...(s.teacherUids ?? []), actorUid])),
          ...(!prev.createdAt ? { createdAt: now } : {}),
          updatedAt: now,
        });
      });
    }
  }

  for (const m of buildDirectoryMembers(actorUid)) {
    if (!exDirs.has(m.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'directory', m.id), {
          ...m,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
    if (m.email) {
      const invId = emailToInviteId(m.email);
      if (!exInvites.has(invId)) {
        addedCount += 1;
        opsCore.push((batch) => {
          batch.set(doc(db, 'userInvites', invId), {
            id: invId,
            email: m.email.toLowerCase(),
            fullName: m.fullName,
            username: m.username,
            role: m.role,
            schoolPhase: m.schoolPhase,
            grade: m.grade,
            homeLanguageId: m.homeLanguageId,
            status: m.status,
            subjectIds: m.subjectIds,
            groupIds: m.groupIds,
            directoryId: m.id,
            createdByUid: actorUid,
            createdAt: now,
            updatedAt: now,
          });
        });
      }
    }
  }

  for (const g of buildLearningGroups(actorUid)) {
    if (!exGroups.has(g.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'groups', g.id), {
          ...g,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  for (const lesson of buildDemoVideoAndPhaseLessons(actorUid, now)) {
    if (!exLessons.has(lesson.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'lessons', lesson.id), lesson);
      });
    }
  }

  for (const prog of buildDemoLessonProgress()) {
    if (!exProgress.has(prog.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'lessonProgress', prog.id), {
          ...prog,
          updatedAt: now,
        });
      });
    }
  }

  const allSlots = [
    ...buildDefaultTimetableSlots(actorUid, now),
    ...buildExtraTimetableSlots(actorUid, now),
  ];
  for (const slot of allSlots) {
    if (!exSlots.has(slot.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'timetableSlots', slot.id), slot);
      });
    }
  }

  const studentTasks = [
    {
      id: 'plan-demo-1',
      learnerUid: actorUid,
      title: 'Revise 2025 June Paper 1 Questions 1–3',
      subjectId: 'subj-math',
      dueDate: '2026-12-16',
      priority: 'high',
      completed: false,
    },
    {
      id: 'plan-reabetswe-1',
      learnerUid: 'learner-reabetswe',
      title: 'Complete Quadratic Equations Worksheet Q1–Q8',
      subjectId: 'subj-math',
      dueDate: '2026-12-14',
      priority: 'high',
      completed: true,
    },
    {
      id: 'plan-reabetswe-2',
      learnerUid: 'learner-reabetswe',
      title: 'Draw 4 inclined-plane free-body diagrams for Newton 2nd Law',
      subjectId: 'subj-fet-phys',
      dueDate: '2026-12-16',
      priority: 'high',
      completed: false,
    },
    {
      id: 'plan-reabetswe-3',
      learnerUid: 'learner-reabetswe',
      title: 'Draft PEEL essay introduction on digital study habits',
      subjectId: 'subj-eng',
      dueDate: '2026-12-19',
      priority: 'medium',
      completed: false,
    },
    {
      id: 'plan-thulani-1',
      learnerUid: 'learner-thulani',
      title: 'Re-watch Module 1 sign-rules video & retry 5 trinomial problems',
      subjectId: 'subj-mlit',
      dueDate: '2026-12-15',
      priority: 'high',
      completed: false,
    },
    {
      id: 'plan-thulani-2',
      learnerUid: 'learner-thulani',
      title: 'Prepare Business Studies Case Study flashcards (Entrepreneurship)',
      subjectId: 'subj-fet-bus',
      dueDate: '2026-12-18',
      priority: 'medium',
      completed: false,
    },
    {
      id: 'plan-thulani-3',
      learnerUid: 'learner-thulani',
      title: 'Update Term 1 Life Orientation personal study timetable',
      subjectId: 'subj-lo',
      dueDate: '2026-12-13',
      priority: 'normal',
      completed: true,
    },
    {
      id: 'plan-lerato-1',
      learnerUid: 'learner-lerato',
      title: 'Label series vs parallel circuit diagram using Ohm’s Law',
      subjectId: 'subj-tec',
      dueDate: '2026-12-16',
      priority: 'high',
      completed: false,
    },
    {
      id: 'plan-lerato-2',
      learnerUid: 'learner-lerato',
      title: 'Practice 1:50 000 map distance calculations (5 questions)',
      subjectId: 'subj-ss',
      dueDate: '2026-12-17',
      priority: 'medium',
      completed: true,
    },
    {
      id: 'plan-karabo-1',
      learnerUid: 'learner-karabo',
      title: 'Convert 10 common fractions into decimals and percentages',
      subjectId: 'subj-ip-math',
      dueDate: '2026-12-15',
      priority: 'high',
      completed: true,
    },
    {
      id: 'plan-karabo-2',
      learnerUid: 'learner-karabo',
      title: 'Sketch electric circuit & conductors table for NST',
      subjectId: 'subj-ip-nst',
      dueDate: '2026-12-18',
      priority: 'normal',
      completed: false,
    },
    {
      id: 'plan-amahle-1',
      learnerUid: 'learner-amahle',
      title: 'Practice 2x, 5x, and 10x skip-counting flash cards',
      subjectId: 'subj-fp-math',
      dueDate: '2026-12-14',
      priority: 'medium',
      completed: true,
    },
    {
      id: 'plan-amahle-2',
      learnerUid: 'learner-amahle',
      title: 'Read isiZulu short story aloud with family for 15 minutes',
      subjectId: 'subj-fp-hl-zul',
      dueDate: '2026-12-16',
      priority: 'normal',
      completed: false,
    },
  ];

  for (const task of studentTasks) {
    if (!exPlans.has(task.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'studyPlanner', task.id), {
          ...task,
          createdAt: now,
        });
      });
    }
  }

  for (const ev of buildDemoCalendarEvents()) {
    if (!exEvents.has(ev.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'calendarEvents', ev.id), {
          ...ev,
          createdByUid: actorUid,
          createdAt: now,
        });
      });
    }
  }

  for (const a of buildDemoAssessments(actorUid)) {
    if (!exAsmts.has(a.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'assessments', a.id), {
          ...a,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  for (const sub of buildDemoSubmissions(actorUid)) {
    if (!exSubs.has(sub.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'submissions', sub.id), {
          ...sub,
          submittedAt: now,
          updatedAt: now,
        });
      });
    }
  }

  for (const lb of buildDemoLeaderboard()) {
    if (!exLeaderboard.has(lb.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'leaderboardEntries', lb.id), {
          ...lb,
          updatedAt: now,
        });
      });
    }
  }

  for (const ann of buildDemoAnnouncements(actorUid, actorName)) {
    if (!exAnnouncements.has(ann.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'announcements', ann.id), {
          ...ann,
          createdAt: now,
        });
      });
    }
  }

  const allAttendance = [
    {
      id: 'att-1',
      date: '2026-12-08',
      groupId: 'grp-math-seniors',
      subjectId: 'subj-math',
      learnerUid: 'learner-reabetswe',
      learnerName: 'Reabetswe Mokoena',
      parentUids: ['parent-mokoena', actorUid],
      status: 'present',
      notes: 'Active participation in algebra clinic.',
    },
    {
      id: 'att-2',
      date: '2026-12-08',
      groupId: 'grp-math-seniors',
      subjectId: 'subj-math',
      learnerUid: 'learner-thulani',
      learnerName: 'Thulani Ndlovu',
      parentUids: ['parent-mokoena', actorUid],
      status: 'late',
      notes: 'Arrived 15 mins after start.',
    },
    {
      id: 'att-3',
      date: '2026-12-09',
      groupId: 'grp-eng-all',
      subjectId: 'subj-eng',
      learnerUid: 'learner-reabetswe',
      learnerName: 'Reabetswe Mokoena',
      parentUids: ['parent-mokoena', actorUid],
      status: 'present',
      notes: '',
    },
    {
      id: 'att-4',
      date: '2026-12-10',
      groupId: 'grp-intermediate-46',
      subjectId: 'subj-ip-math',
      learnerUid: 'learner-karabo',
      learnerName: 'Karabo Sithole',
      parentUids: ['parent-mokoena', actorUid],
      status: 'present',
      notes: 'Completed fractions starter quickly.',
    },
    {
      id: 'att-5',
      date: '2026-12-10',
      groupId: 'grp-foundation-r3',
      subjectId: 'subj-fp-math',
      learnerUid: 'learner-amahle',
      learnerName: 'Amahle Dube',
      parentUids: ['parent-mokoena', actorUid],
      status: 'present',
      notes: 'Great reading participation in isiZulu.',
    },
    {
      id: 'att-6',
      date: '2026-12-10',
      groupId: 'grp-foundation-89',
      subjectId: 'subj-tec',
      learnerUid: 'learner-lerato',
      learnerName: 'Lerato Khumalo',
      parentUids: ['parent-khumalo'],
      status: 'present',
      notes: 'Built neat parallel circuit diagram.',
    },
    {
      id: 'att-7',
      date: '2026-12-11',
      groupId: 'grp-math-seniors',
      subjectId: 'subj-math',
      learnerUid: 'learner-thulani',
      learnerName: 'Thulani Ndlovu',
      parentUids: ['parent-mokoena', actorUid],
      status: 'present',
      notes: 'Attended extra sign-rules clinic on time.',
    },
  ];

  for (const att of allAttendance) {
    if (!exAtts.has(att.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'attendance', att.id), {
          ...att,
          recordedByUid: actorUid,
          createdAt: now,
        });
      });
    }
  }

  const allFees = [
    {
      id: 'fee-thulani-dec',
      learnerUid: 'learner-thulani',
      learnerName: 'Thulani Ndlovu',
      parentUids: ['parent-mokoena', actorUid],
      amountZar: 500,
      description: 'December Extra Lessons Tuition & Past Paper Pack',
      dueDate: '2026-12-18',
      status: 'unpaid',
      message: 'Fee Reminder: There is an outstanding balance of R500. Please contact the administration office at Lawley 2 for payment arrangements.',
    },
    {
      id: 'fee-reabetswe-dec',
      learnerUid: 'learner-reabetswe',
      learnerName: 'Reabetswe Mokoena',
      parentUids: ['parent-mokoena', actorUid],
      amountZar: 450,
      description: 'December Extra Lessons Tuition',
      dueDate: '2026-12-05',
      status: 'paid',
      message: 'Thank you! December tuition has been settled.',
    },
    {
      id: 'fee-karabo-dec',
      learnerUid: 'learner-karabo',
      learnerName: 'Karabo Sithole',
      parentUids: ['parent-mokoena', actorUid],
      amountZar: 350,
      description: 'December Intermediate Phase Extra Lessons',
      dueDate: '2026-12-19',
      status: 'partial',
      message: 'R200 deposit received at Lawley 2 office; R150 balance remaining.',
    },
  ];

  for (const fee of allFees) {
    if (!exFees.has(fee.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'fees', fee.id), {
          ...fee,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  if (!exReports.has('airep-thulani-math')) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'aiReports', 'airep-thulani-math'), {
        id: 'airep-thulani-math',
        targetType: 'learner',
        targetUid: 'learner-thulani',
        targetName: 'Thulani Ndlovu',
        parentUids: ['parent-mokoena', actorUid],
        subjectId: 'subj-math',
        statusLabel: 'Needs additional support',
        summary:
          'Thulani participates well in class discussions but scored 40% on the recent Algebra & Factorization check-in, showing difficulty with sign rules in binomial factorisation.',
        recommendations: [
          'Assign extra factorisation practice worksheets from Module 1.',
          'Complete the worked video lesson on solving quadratic equations.',
          'Schedule a 20-minute guided revision session with Mr. Nkosi.',
        ],
        approvedForParent: true,
        generatedByUid: actorUid,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  if (!exReports.has('airep-reabetswe-math')) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'aiReports', 'airep-reabetswe-math'), {
        id: 'airep-reabetswe-math',
        targetType: 'learner',
        targetUid: 'learner-reabetswe',
        targetName: 'Reabetswe Mokoena',
        parentUids: ['parent-mokoena', actorUid],
        subjectId: 'subj-math',
        statusLabel: 'Performing well',
        summary:
          'Reabetswe achieved 95% in Algebra & Factorization and 88% in English HL, showing strong exam pacing and consistent homework completion.',
        recommendations: [
          'Challenge with Grade 11–12 analytical geometry extension questions.',
          'Keep up daily 20-minute Physics free-body diagram revision.',
        ],
        approvedForParent: true,
        generatedByUid: actorUid,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  if (!exFeedback.has('pfb-demo-1')) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'parentFeedback', 'pfb-demo-1'), {
        id: 'pfb-demo-1',
        parentUid: 'parent-mokoena',
        parentName: 'Mrs. Nomvula Mokoena',
        childUid: 'learner-reabetswe',
        childName: 'Reabetswe Mokoena',
        satisfaction: 'very_happy',
        comment: 'Reabetswe has gained so much confidence in Maths and English this term. Thank you Mr. Nkosi and Ms. Dlamini!',
        createdAt: now,
      });
    });
  }

  if (!exFeedback.has('pfb-demo-2')) {
    addedCount += 1;
    opsCore.push((batch) => {
      batch.set(doc(db, 'parentFeedback', 'pfb-demo-2'), {
        id: 'pfb-demo-2',
        parentUid: 'parent-mokoena',
        parentName: 'Mrs. Nomvula Mokoena',
        childUid: 'learner-thulani',
        childName: 'Thulani Ndlovu',
        satisfaction: 'speak_to_teacher',
        comment: 'Thank you for flagging Thulani’s sign-rule mistakes early — we will make sure he attends Thursday revision.',
        createdAt: now,
      });
    });
  }

  const demoNotifications = [
    {
      id: 'notif-demo-1',
      recipientUid: actorUid,
      title: 'Submission awaiting marking',
      body: 'Lerato Khumalo submitted "English Comprehension & Grammar Formal Test".',
      type: 'assessment',
      read: false,
      linkTab: 'assessments',
    },
    {
      id: 'notif-demo-2',
      recipientUid: actorUid,
      title: 'Message flagged for moderation review',
      body: '1 message in Grade 10-12 Mathematics Study Group triggered the respectful language filter.',
      type: 'chat',
      read: false,
      linkTab: 'chat',
    },
    {
      id: 'notif-demo-3',
      recipientUid: actorUid,
      title: 'AI Revision Quiz draft ready',
      body: 'Grade 9 Series & Parallel Circuits AI draft is ready for teacher review.',
      type: 'ai_report',
      read: false,
      linkTab: 'assessments',
    },
    {
      id: 'notif-demo-4',
      recipientUid: actorUid,
      title: 'December tuition balance reminder',
      body: 'Thulani Ndlovu has an unpaid R500 balance due 2026-12-18.',
      type: 'fee',
      read: false,
      linkTab: 'fees',
    },
    {
      id: 'notif-demo-5',
      recipientUid: actorUid,
      title: '2027 Term 1 reopening notice published',
      body: 'Holiday closure notice pinned for all Lawley 2 families (reopening 4 Jan 2027).',
      type: 'announcement',
      read: true,
      linkTab: 'announcements',
    },
  ];

  for (const n of demoNotifications) {
    if (!exNotifs.has(n.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'notifications', n.id), {
          ...n,
          createdByUid: actorUid,
          createdAt: now,
        });
      });
    }
  }

  const rooms = [
    {
      id: 'room-math-gr11',
      name: 'Grade 10-12 Mathematics Study Group',
      type: 'subject',
      subjectId: 'subj-math',
      participantUids: [actorUid, 'teacher-nkosi', 'learner-reabetswe', 'learner-thulani'],
      isLocked: false,
    },
    {
      id: 'room-parent-mokoena',
      name: 'Parent-Teacher Channel: Mokoena Family',
      type: 'parent_teacher',
      subjectId: '',
      participantUids: [actorUid, 'teacher-nkosi', 'parent-mokoena'],
      isLocked: false,
    },
    {
      id: 'room-eng-essay-hub',
      name: 'English HL & FAL Writing Studio',
      type: 'subject',
      subjectId: 'subj-eng',
      participantUids: [actorUid, 'teacher-dlamini', 'learner-reabetswe', 'learner-lerato'],
      isLocked: false,
    },
    {
      id: 'room-senior-stem',
      name: 'Grade 6–9 Maths, Science & Tech Help',
      type: 'group',
      subjectId: 'subj-tec',
      participantUids: [actorUid, 'teacher-nkosi', 'learner-lerato', 'learner-karabo'],
      isLocked: false,
    },
    {
      id: 'room-lawley-staff',
      name: 'Lawley 2 Staff & Tutor Coordination',
      type: 'group',
      subjectId: '',
      participantUids: [actorUid, 'teacher-nkosi', 'teacher-dlamini'],
      isLocked: false,
    },
  ];

  for (const room of rooms) {
    if (!exRooms.has(room.id)) {
      addedCount += 1;
      opsCore.push((batch) => {
        batch.set(doc(db, 'chatRooms', room.id), {
          ...room,
          createdByUid: actorUid,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  await commitInChunks(opsCore, 'rich-demo-core');

  const fakeMessages: Array<{
    roomId: string;
    id: string;
    senderName: string;
    senderRole: 'admin' | 'teacher' | 'learner' | 'parent';
    text: string;
    flagged: boolean;
    flagReason: string;
    moderationStatus: 'clean' | 'flagged' | 'warned' | 'removed';
  }> = [
    {
      roomId: 'room-math-gr11',
      id: 'msg-math-01',
      senderName: 'Mr. Sipho Nkosi',
      senderRole: 'teacher',
      text: 'Good afternoon Grade 10 & 11s! Who has tried Question 3 from the 2025 June Paper 1 pack yet?',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-math-gr11',
      id: 'msg-math-02',
      senderName: 'Reabetswe Mokoena',
      senderRole: 'learner',
      text: 'Afternoon Sir! I finished Q1 to Q3. For x^2 - 9 I got (x - 3)(x + 3) and checked both roots.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-math-gr11',
      id: 'msg-math-03',
      senderName: 'Thulani Ndlovu',
      senderRole: 'learner',
      text: 'Eish I always mix up the minus signs on trinomials, this algebra question feels stupid today lol',
      flagged: true,
      flagReason: 'Contains restricted keyword (stupid)',
      moderationStatus: 'flagged',
    },
    {
      roomId: 'room-math-gr11',
      id: 'msg-math-04',
      senderName: 'Mr. Sipho Nkosi',
      senderRole: 'teacher',
      text: 'No stress Thulani — remember to keep messages respectful and positive! Multiply your two brackets back out to verify the middle term before moving on.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-math-gr11',
      id: 'msg-math-05',
      senderName: actorName,
      senderRole: 'admin',
      text: 'Well done everyone! Remember our extra Saturday Maths clinic starts at 09:00 sharp in Lawley Main Hall.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-parent-mokoena',
      id: 'msg-parent-01',
      senderName: 'Mrs. Nomvula Mokoena',
      senderRole: 'parent',
      text: 'Hello Mr. Nkosi and Ms. Dlamini, thank you for uploading the Grade 11 and Grade 6 video lessons. Karabo loved the fractions percentage examples!',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-parent-mokoena',
      id: 'msg-parent-02',
      senderName: 'Mr. Sipho Nkosi',
      senderRole: 'teacher',
      text: 'Thank you Mrs. Mokoena! Karabo scored 100% on the Fractions Quiz today. Reabetswe is also tracking strongly at 95% in Algebra.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-parent-mokoena',
      id: 'msg-parent-03',
      senderName: 'Mrs. Nomvula Mokoena',
      senderRole: 'parent',
      text: 'That makes me so proud! What time is the Parent-Teacher check-in on Saturday 19 December?',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-parent-mokoena',
      id: 'msg-parent-04',
      senderName: actorName,
      senderRole: 'admin',
      text: 'Good day Mrs. Mokoena! Your 15-minute slot is reserved at 10:30 at 1029 Kokotela ANC, Lawley 2.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-eng-essay-hub',
      id: 'msg-eng-01',
      senderName: 'Ms. Zanele Dlamini',
      senderRole: 'teacher',
      text: 'Welcome to the Writing Studio! Before Thursday, post your essay thesis statement here for quick PEEL feedback.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-eng-essay-hub',
      id: 'msg-eng-02',
      senderName: 'Reabetswe Mokoena',
      senderRole: 'learner',
      text: 'Ma’am, here is mine: "Structured afternoon tutoring bridges classroom gaps by combining guided practice with immediate teacher feedback."',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-eng-essay-hub',
      id: 'msg-eng-03',
      senderName: 'Lerato Khumalo',
      senderRole: 'learner',
      text: 'I just submitted my PEEL paragraph in the English Formal Test — excited for marking feedback!',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-eng-essay-hub',
      id: 'msg-eng-04',
      senderName: 'Ms. Zanele Dlamini',
      senderRole: 'teacher',
      text: 'Strong thesis Reabetswe — crisp and arguable! Lerato, I will mark your paragraph this afternoon.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-senior-stem',
      id: 'msg-stem-01',
      senderName: 'Lerato Khumalo',
      senderRole: 'learner',
      text: 'Mr. Nkosi, in a parallel circuit, does current split across the branches while voltage stays the same?',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-senior-stem',
      id: 'msg-stem-02',
      senderName: 'Mr. Sipho Nkosi',
      senderRole: 'teacher',
      text: 'Spot on Lerato! Voltage stays equal across parallel branches and total current splits between the paths.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-senior-stem',
      id: 'msg-stem-03',
      senderName: 'Karabo Sithole',
      senderRole: 'learner',
      text: 'That helped me finish my Grade 6 NST conductor table too, thank you!',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-lawley-staff',
      id: 'msg-staff-01',
      senderName: 'Ms. Zanele Dlamini',
      senderRole: 'teacher',
      text: 'Good morning team! Foundation Phase reading cards and Grade 9 SS mapwork slides are uploaded for this week.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-lawley-staff',
      id: 'msg-staff-02',
      senderName: 'Mr. Sipho Nkosi',
      senderRole: 'teacher',
      text: 'Great, I also generated a Grade 9 Circuits AI revision draft — ready for review in Assessments before we publish.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
    {
      roomId: 'room-lawley-staff',
      id: 'msg-staff-03',
      senderName: actorName,
      senderRole: 'admin',
      text: 'Awesome teamwork! All Lawley 2 Term 4 timetables, student study tasks, and festive notices are live.',
      flagged: false,
      flagReason: '',
      moderationStatus: 'clean',
    },
  ];

  const roomIds = Array.from(new Set(fakeMessages.map((m) => m.roomId)));
  const existingMsgsByRoom = new Map<string, Map<string, Record<string, unknown>>>(
    await Promise.all(
      roomIds.map(async (rid) => [rid, await fetchExistingDocMap(`chatRooms/${rid}/messages`)] as const)
    )
  );

  const opsMessages: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const msg of fakeMessages) {
    if (!existingMsgsByRoom.get(msg.roomId)?.has(msg.id)) {
      addedCount += 1;
      opsMessages.push((batch) => {
        batch.set(doc(db, 'chatRooms', msg.roomId, 'messages', msg.id), {
          id: msg.id,
          senderUid: actorUid,
          senderName: msg.senderName,
          senderRole: msg.senderRole,
          text: msg.text,
          attachmentUrl: '',
          flagged: msg.flagged,
          flagReason: msg.flagReason,
          moderationStatus: msg.moderationStatus,
          createdAt: now,
        });
      });
    }
  }

  if (!exAuditLogs.has('log-seed-init')) {
    opsMessages.push((batch) => {
      batch.set(doc(db, 'auditLogs', 'log-seed-init'), {
        id: 'log-seed-init',
        actorUid,
        actorName,
        action: 'Initialized CAPS Grade R–12 Demo Workspace',
        target: 'Ithuteng Extra Lessons',
        details: 'Loaded Foundation, Intermediate, Senior & FET CAPS subjects, 12 SA languages, timetable slots, and demo video lessons.',
        createdAt: now,
      });
    });
  }

  if (!exAuditLogs.has('log-rich-demo-v3')) {
    opsMessages.push((batch) => {
      batch.set(sentinelRef, {
        id: 'log-rich-demo-v3',
        actorUid,
        actorName,
        action: 'Synced Full Lawley 2 Demo Pack',
        target: 'Ithuteng Extra Lessons',
        details: 'Verified subjects, learners, lessons, completion progress, study tasks, Mon–Sat schedule, announcements, assessments, leaderboards, and chat rooms.',
        createdAt: now,
      });
    });
  }

  opsMessages.push((batch) => {
    batch.set(doc(db, 'appSettings', 'demoState'), {
      id: 'demoState',
      demoLoaded: true,
      demoRemovedByAdmin: false,
      updatedByUid: actorUid,
      updatedAt: now,
    });
  });

  await commitInChunks(opsMessages, 'rich-demo-messages');
  return addedCount;
}

export async function syncAllDemoData(
  actorUid: string,
  actorName: string
): Promise<{ added: number }> {
  const added = await ensureRichDemoPack(actorUid, actorName, { forceScan: true });
  return { added };
}

export async function removeAllDemoData(
  actorUid: string,
  options?: { removeCapsCatalog?: boolean }
): Promise<{ removed: number }> {
  const removeCapsCatalog = options?.removeCapsCatalog === true;
  const now = serverTimestamp();

  const demoMemberIds = buildDirectoryMembers(actorUid).map((m) => m.id);
  const demoInviteIds = buildDirectoryMembers(actorUid)
    .map((m) => (m.email ? emailToInviteId(m.email) : ''))
    .filter(Boolean);
  const demoGroupIds = buildLearningGroups(actorUid).map((g) => g.id);
  const demoLessonIds = buildDemoVideoAndPhaseLessons(actorUid, now).map((l) => l.id);
  const demoProgressIds = buildDemoLessonProgress().map((p) => p.id);
  const demoSlotIds = [
    ...buildDefaultTimetableSlots(actorUid, now),
    ...buildExtraTimetableSlots(actorUid, now),
  ].map((s) => s.id);
  const demoEventIds = buildDemoCalendarEvents().map((e) => e.id);
  const demoAsmtIds = buildDemoAssessments(actorUid).map((a) => a.id);
  const demoSubIds = buildDemoSubmissions(actorUid).map((s) => s.id);
  const demoLbIds = buildDemoLeaderboard().map((l) => l.id);
  const demoAnnIds = buildDemoAnnouncements(actorUid, '').map((a) => a.id);

  const [
    exDirs,
    exInvites,
    exGroups,
    exLessons,
    exProgress,
    exSlots,
    exPlans,
    exEvents,
    exAsmts,
    exSubs,
    exAtts,
    exFees,
    exReports,
    exFeedback,
    exNotifs,
    exLeaderboard,
    exAnnouncements,
    exRooms,
    exSubjects,
    exBundles,
    currSnap,
  ] = await Promise.all([
    fetchExistingDocMap('directory'),
    fetchExistingDocMap('userInvites'),
    fetchExistingDocMap('groups'),
    fetchExistingDocMap('lessons'),
    fetchExistingDocMap('lessonProgress'),
    fetchExistingDocMap('timetableSlots'),
    fetchExistingDocMap('studyPlanner'),
    fetchExistingDocMap('calendarEvents'),
    fetchExistingDocMap('assessments'),
    fetchExistingDocMap('submissions'),
    fetchExistingDocMap('attendance'),
    fetchExistingDocMap('fees'),
    fetchExistingDocMap('aiReports'),
    fetchExistingDocMap('parentFeedback'),
    fetchExistingDocMap('notifications'),
    fetchExistingDocMap('leaderboardEntries'),
    fetchExistingDocMap('announcements'),
    fetchExistingDocMap('chatRooms'),
    removeCapsCatalog ? fetchExistingDocMap('subjects') : Promise.resolve(new Map<string, Record<string, unknown>>()),
    removeCapsCatalog ? fetchExistingDocMap('gradeBundles') : Promise.resolve(new Map<string, Record<string, unknown>>()),
    removeCapsCatalog ? getDoc(doc(db, 'curriculumConfig', 'global')).catch(() => null) : Promise.resolve(null),
  ]);

  const msgDeleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let removed = 0;

  for (const rid of DEMO_ROOM_IDS) {
    if (exRooms.has(rid)) {
      try {
        const exMsgs = await fetchExistingDocMap(`chatRooms/${rid}/messages`);
        for (const mid of DEMO_MESSAGE_IDS_BY_ROOM[rid] ?? []) {
          if (exMsgs.has(mid)) {
            removed += 1;
            msgDeleteOps.push((batch) => {
              batch.delete(doc(db, 'chatRooms', rid, 'messages', mid));
            });
          }
        }
      } catch {
        // Skip if room messages inaccessible
      }
    }
  }

  if (msgDeleteOps.length > 0) {
    await commitInChunks(msgDeleteOps, 'remove-demo-messages');
  }

  const coreDeleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const queueDeletes = (
    colName: string,
    ids: string[],
    existingMap: Map<string, Record<string, unknown>>
  ) => {
    for (const id of ids) {
      if (existingMap.has(id)) {
        removed += 1;
        coreDeleteOps.push((batch) => {
          batch.delete(doc(db, colName, id));
        });
      }
    }
  };

  queueDeletes('directory', demoMemberIds, exDirs);
  queueDeletes('userInvites', demoInviteIds, exInvites);
  queueDeletes('groups', demoGroupIds, exGroups);
  queueDeletes('lessons', demoLessonIds, exLessons);
  queueDeletes('lessonProgress', demoProgressIds, exProgress);
  queueDeletes('timetableSlots', demoSlotIds, exSlots);
  queueDeletes('studyPlanner', DEMO_PLANNER_IDS, exPlans);
  queueDeletes('calendarEvents', demoEventIds, exEvents);
  queueDeletes('assessments', demoAsmtIds, exAsmts);
  queueDeletes('submissions', demoSubIds, exSubs);
  queueDeletes('attendance', DEMO_ATTENDANCE_IDS, exAtts);
  queueDeletes('fees', DEMO_FEE_IDS, exFees);
  queueDeletes('aiReports', DEMO_AI_REPORT_IDS, exReports);
  queueDeletes('parentFeedback', DEMO_FEEDBACK_IDS, exFeedback);
  queueDeletes('notifications', DEMO_NOTIFICATION_IDS, exNotifs);
  queueDeletes('leaderboardEntries', demoLbIds, exLeaderboard);
  queueDeletes('announcements', demoAnnIds, exAnnouncements);
  queueDeletes('chatRooms', DEMO_ROOM_IDS, exRooms);

  if (removeCapsCatalog) {
    queueDeletes('subjects', CAPS_MASTER_SUBJECTS.map((s) => s.id), exSubjects);
    queueDeletes('gradeBundles', createDefaultGradeBundles(actorUid).map((b) => b.id), exBundles);
    if (currSnap?.exists()) {
      removed += 1;
      coreDeleteOps.push((batch) => {
        batch.delete(doc(db, 'curriculumConfig', 'global'));
      });
    }
  }

  coreDeleteOps.push((batch) => {
    batch.set(doc(db, 'appSettings', 'demoState'), {
      id: 'demoState',
      demoLoaded: false,
      demoRemovedByAdmin: true,
      updatedByUid: actorUid,
      updatedAt: now,
    });
  });

  await commitInChunks(coreDeleteOps, 'remove-demo-core');
  return { removed };
}

export async function seedDemoWorkspace(actorUid: string, actorName: string): Promise<boolean> {
  try {
    const demoStateSnap = await getDoc(doc(db, 'appSettings', 'demoState'));
    if (demoStateSnap.exists() && demoStateSnap.data()?.demoRemovedByAdmin === true) {
      return false;
    }
  } catch {
    // Proceed if demoState doc does not exist yet
  }

  const configRef = doc(db, 'moderationConfig', 'global');
  let alreadySeeded = false;
  try {
    const snap = await getDoc(configRef);
    alreadySeeded = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'moderationConfig/global');
  }
  if (alreadySeeded) {
    await ensureCapsDemoUpgraded(actorUid);
    await ensureRichDemoPack(actorUid, actorName, { forceScan: false });
    return false;
  }

  const added = await ensureRichDemoPack(actorUid, actorName, { forceScan: true });
  return added > 0;
}

