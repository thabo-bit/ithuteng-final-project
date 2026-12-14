export type UserRole = 'admin' | 'teacher' | 'learner' | 'parent';

export type SchoolPhase = 'Foundation' | 'Intermediate' | 'Senior' | 'FET';

export type GradeLevel =
  | 'Grade R'
  | 'Grade 1'
  | 'Grade 2'
  | 'Grade 3'
  | 'Grade 4'
  | 'Grade 5'
  | 'Grade 6'
  | 'Grade 7'
  | 'Grade 8'
  | 'Grade 9'
  | 'Grade 10'
  | 'Grade 11'
  | 'Grade 12';

export type AccountStatus = 'active' | 'inactive' | 'restricted';

export interface TeacherSubjectAssignment {
  grade: string;
  subjectId: string;
  subjectName?: string;
}

export interface SubjectStream {
  id: string;
  name: string;
  grade: string;
  phase: SchoolPhase;
  compulsorySubjectIds: string[];
  streamSubjectIds: string[];
  subjectIds: string[];
  description?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  fullName: string;
  username?: string;
  role: UserRole;
  schoolPhase?: SchoolPhase;
  grade?: string;
  streamId?: string;
  streamName?: string;
  homeLanguageId?: string;
  phone?: string;
  status: AccountStatus;
  mustChangePasscode?: boolean;
  passcodeHash?: string;
  subjectIds?: string[];
  teachingAssignments?: TeacherSubjectAssignment[];
  groupIds?: string[];
  linkedParentUids?: string[];
  linkedChildUids?: string[];
  streakDays?: number;
  badges?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserInvite {
  id: string;
  authUid?: string;
  email: string;
  fullName: string;
  username: string;
  role: UserRole;
  schoolPhase?: SchoolPhase;
  grade?: string;
  streamId?: string;
  streamName?: string;
  homeLanguageId?: string;
  status: AccountStatus;
  subjectIds?: string[];
  teachingAssignments?: TeacherSubjectAssignment[];
  groupIds?: string[];
  directoryId?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectoryMember {
  id: string;
  authUid?: string;
  email?: string;
  fullName: string;
  username: string;
  role: UserRole;
  schoolPhase?: SchoolPhase;
  grade?: string;
  streamId?: string;
  streamName?: string;
  homeLanguageId?: string;
  status: AccountStatus;
  subjectIds?: string[];
  teachingAssignments?: TeacherSubjectAssignment[];
  groupIds?: string[];
  teacherIds?: string[];
  parentIds?: string[];
  childIds?: string[];
  mustChangePasscode?: boolean;
  tempPasscodeHint?: string;
  streakDays?: number;
  badges?: string[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SubjectCategory =
  | 'Compulsory'
  | 'Core'
  | 'Elective'
  | 'Home Language'
  | 'First Additional Language'
  | 'Specialist';

export interface Subject {
  id: string;
  name: string;
  code: string;
  phase: SchoolPhase;
  grades: string[];
  category: SubjectCategory;
  isHomeLanguage?: boolean;
  languageLevel?: 'None' | 'HL' | 'FAL';
  officialLanguageName?: string;
  learningAreas?: string[];
  topicsByGrade?: Record<string, string[]>;
  description?: string;
  status: 'active' | 'inactive';
  accentColor?: string;
  teacherUids?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradeBundle {
  id: string;
  grade: GradeLevel;
  phase: SchoolPhase;
  autoSubjectIds: string[];
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface OfficialLanguageSetting {
  name: string;
  code: string;
  hlEnabled: boolean;
  falEnabled: boolean;
}

export interface TermSetting {
  name: string;
  startDate: string;
  endDate: string;
}

export interface CurriculumConfig {
  id: string;
  activeTerm: string;
  terms: TermSetting[];
  enabledLanguages: OfficialLanguageSetting[];
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface TimetableSlot {
  id: string;
  dayOfWeek: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
  startTime: string;
  endTime: string;
  grade: string;
  phase?: SchoolPhase;
  subjectId: string;
  subjectName?: string;
  teacherName?: string;
  roomOrLink?: string;
  instructions?: string;
  groupId?: string;
  createdByUid: string;
  createdAt?: unknown;
}

export interface LearningGroup {
  id: string;
  name: string;
  grade: string;
  description?: string;
  subjectIds?: string[];
  teacherIds?: string[];
  learnerIds?: string[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MaterialType =
  | 'lesson'
  | 'pdf'
  | 'word'
  | 'slides'
  | 'worksheet'
  | 'revision_guide'
  | 'past_paper'
  | 'video'
  | 'image';

export type PriorityLevel = 'high' | 'medium' | 'normal';

export interface Lesson {
  id: string;
  subjectId: string;
  grade: string;
  term?: string;
  topic?: string;
  moduleTitle?: string;
  title: string;
  description?: string;
  content?: string;
  materialType: MaterialType;
  fileName?: string;
  fileUrl?: string;
  videoUrl?: string;
  videoPlatform?: 'none' | 'youtube' | 'facebook' | 'supabase' | 'other';
  priority: PriorityLevel;
  orderIndex: number;
  isPublished: boolean;
  teacherUid: string;
  teacherName?: string;
  groupIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LessonProgress {
  id: string;
  lessonId: string;
  subjectId: string;
  learnerUid: string;
  parentUids?: string[];
  completed: boolean;
  progressPercent: number;
  updatedAt?: unknown;
}

export type QuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'short_answer'
  | 'long_answer'
  | 'fill_blank'
  | 'matching'
  | 'math';

export interface AssessmentQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
  marks: number;
  explanation?: string;
  imageUrl?: string;
}

export interface Assessment {
  id: string;
  title: string;
  type: 'quiz' | 'test' | 'assignment' | 'revision';
  subjectId: string;
  grade: string;
  schoolPhase?: SchoolPhase;
  topic?: string;
  instructions?: string;
  totalMarks: number;
  passMark: number;
  timeLimitMinutes?: number;
  openDate?: string;
  closeDate?: string;
  dueDate?: string;
  status: 'draft' | 'published' | 'archived';
  aiGenerated?: boolean;
  allowRetry?: boolean;
  randomizeQuestions?: boolean;
  questions: AssessmentQuestion[];
  teacherUid: string;
  teacherName?: string;
  groupIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnswerEntry {
  questionId: string;
  response: string;
  marksAwarded?: number;
}

export interface Submission {
  id: string;
  assessmentId: string;
  assessmentTitle?: string;
  subjectId: string;
  learnerUid: string;
  learnerName: string;
  parentUids?: string[];
  answers: AnswerEntry[];
  autoScore?: number;
  finalScore?: number;
  totalMarks: number;
  percentage?: number;
  fullscreenExitCount?: number;
  integrityFlagged?: boolean;
  status: 'in_progress' | 'submitted' | 'marked';
  teacherFeedback?: string;
  gradedByUid?: string;
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  groupId?: string;
  subjectId: string;
  learnerUid: string;
  learnerName?: string;
  parentUids?: string[];
  status: 'present' | 'absent' | 'late';
  notes?: string;
  recordedByUid: string;
  createdAt?: unknown;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  eventType: 'lesson' | 'quiz' | 'test' | 'assignment' | 'revision' | 'holiday' | 'notice';
  startDate: string;
  endDate?: string;
  subjectId?: string;
  audience: 'all' | 'learners' | 'teachers' | 'parents' | 'group';
  groupIds?: string[];
  createdByUid: string;
  createdAt?: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: 'materials' | 'assessment' | 'schedule' | 'holiday' | 'fees' | 'exam_prep' | 'general';
  imageUrl?: string;
  attachmentName?: string;
  targetAudience: 'all' | 'learners' | 'parents' | 'teachers' | 'group';
  groupIds?: string[];
  publishDate?: string;
  expiryDate?: string;
  pinned?: boolean;
  authorUid: string;
  authorName?: string;
  createdAt?: unknown;
}

export interface FeeRecord {
  id: string;
  learnerUid: string;
  learnerName: string;
  parentUids?: string[];
  amountZar: number;
  description?: string;
  dueDate: string;
  status: 'unpaid' | 'paid' | 'partial';
  message?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  title: string;
  body: string;
  type: 'lesson' | 'assessment' | 'feedback' | 'announcement' | 'chat' | 'fee' | 'ai_report';
  read: boolean;
  linkTab?: string;
  createdByUid: string;
  createdAt?: unknown;
}

export interface ChatRoom {
  id: string;
  name: string;
  type: 'direct' | 'group' | 'parent_teacher' | 'subject';
  subjectId?: string;
  participantUids: string[];
  isLocked: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  attachmentUrl?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  reactions?: Record<string, string[]>;
  deleted?: boolean;
  deletedByUid?: string;
  edited?: boolean;
  editedAt?: unknown;
  flagged: boolean;
  flagReason?: string;
  moderationStatus: 'clean' | 'flagged' | 'warned' | 'removed';
  createdAt?: unknown;
}

export interface ModerationConfig {
  allowAiAnalysis: boolean;
  enableTeacherAiReports: boolean;
  enableLearnerAiInsights: boolean;
  enableParentAiReports: boolean;
  requireAdminApprovalForParentAi: boolean;
  enableAiChatModeration?: boolean;
  enableLeaderboards: boolean;
  allowLearnerChatImages?: boolean;
  blockedWords: string[];
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface AiReport {
  id: string;
  targetType: 'learner' | 'group' | 'parent_summary';
  targetUid: string;
  targetName: string;
  parentUids?: string[];
  subjectId?: string;
  statusLabel:
    | 'Needs additional support'
    | 'Improving'
    | 'Performing well'
    | 'Requires teacher attention'
    | 'At risk of falling behind';
  summary: string;
  recommendations: string[];
  approvedForParent: boolean;
  generatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParentFeedback {
  id: string;
  parentUid: string;
  parentName?: string;
  childUid: string;
  childName?: string;
  satisfaction: 'very_happy' | 'satisfied' | 'needs_improvement' | 'speak_to_teacher';
  comment?: string;
  createdAt?: unknown;
}

export interface StudyPlanItem {
  id: string;
  learnerUid: string;
  title: string;
  subjectId: string;
  dueDate: string;
  priority?: PriorityLevel;
  completed: boolean;
  createdAt?: unknown;
}

export interface LeaderboardEntry {
  id: string;
  subjectId: string;
  grade: string;
  learnerUid: string;
  maskedName: string;
  averageScore: number;
  assessmentsCount?: number;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  action: string;
  target: string;
  details?: string;
  createdAt?: unknown;
}

export interface DemoStateConfig {
  id: string;
  demoLoaded: boolean;
  demoRemovedByAdmin: boolean;
  updatedByUid: string;
  updatedAt?: unknown;
}

export type NavTab =
  | 'dashboard'
  | 'subjects'
  | 'assessments'
  | 'timetable'
  | 'curriculum'
  | 'ai_center'
  | 'analytics'
  | 'calendar'
  | 'announcements'
  | 'chat'
  | 'people'
  | 'fees'
  | 'community'
  | 'help'
  | 'settings';
