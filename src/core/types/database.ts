export type UserRole = 'student' | 'teacher' | 'assistant' | 'super_admin';
export type GradeLevel = '1prep' | '2prep' | '3prep' | '1sec' | '2sec' | '3sec';
export type EducationType = 'arabic' | 'languages';
export type StudyMode = 'online' | 'center';
export type VideoProvider = 'youtube' | 'bunny';
export type PdfSourceType = 'external_link' | 'supabase_storage' | 'r2';
export type CurriculumItemType = 'video' | 'pdf' | 'assessment';
export type AssessmentType = 'exam' | 'homework';
export type QuestionType = 'mcq' | 'true_false' | 'essay';
export type SubmissionStatus = 'in_progress' | 'pending_review' | 'graded';

export type UnlockRule =
  | {
      mode: 'section_assessments';
      section_id: string;
      scope: 'all' | 'exam' | 'homework';
      min_percentage: number;
    }
  | {
      mode: 'specific_assessments';
      assessment_ids: string[];
      match: 'all' | 'any';
      min_percentage: number;
    }
  | {
      mode: 'lesson_watch';
      lesson_ids: string[];
      min_watch_percentage: number;
    }
  | {
      mode: 'section_complete';
      section_id: string;
      min_watch_percentage: number;
      min_pass_percentage: number;
    };

export interface CourseSection {
  id: string;
  tenant_id: string;
  course_id: string;
  title: string;
  description: string | null;
  order_index: number;
  unlock_rule: UnlockRule | null;
  created_at: string;
}

export interface AcademicTrackItem {
  id: string;
  label: string;
  grades: GradeLevel[];
  active: boolean;
}

export interface TenantSeoConfig {
  site_url?: string;
  meta_title?: string;
  meta_description?: string;
  og_title?: string;
  og_description?: string;
  keywords?: string;
  og_image_url?: string;
  google_site_verification?: string;
  clarity_project_id?: string;
  subject_name?: string;
  alternate_names?: string;
  city?: string;
  areas?: string;
  centers?: string;
  topics?: string;
}

export interface TenantSettings {
  default_max_devices: number;
  default_max_exam_attempts?: number;
  is_multi_teacher: boolean;
  grade_levels?: GradeLevel[];
  academic_tracks: AcademicTrackItem[];
  seo?: TenantSeoConfig;
}

export interface TenantFeatures {
  enable_pdf_upload: boolean;
  allow_essay_image_upload: boolean;
  enable_qr_attendance: boolean;
}

export interface TenantHeroConfig {
  teacher_name?: string;
  teacher_title?: string;
  teacher_photo_url?: string;
  headline?: string;
  bio?: string;
  whatsapp_number?: string;
  facebook_url?: string;
  youtube_url?: string;
  highlights?: string[];
}

export interface Tenant {
  id: string;
  slug: string;
  custom_domain: string | null;
  brand_name: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  theme_key: string;
  hero_config: TenantHeroConfig;
  settings: TenantSettings;
  features: TenantFeatures;
  is_active: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  tenant_id: string;
  role: UserRole;
  full_name: string;
  phone: string;
  parent_phone: string | null;
  grade_level: GradeLevel | null;
  education_type: EducationType | null;
  academic_track: string | null;
  study_mode: StudyMode | null;
  max_devices_override: number | null;
  max_attempts_override: number | null;
  active_session_id: string | null;
  must_change_password?: boolean;
  is_banned: boolean;
  created_at: string;
}

export interface UserDevice {
  id: string;
  tenant_id: string;
  user_id: string;
  device_id: string;
  device_label: string;
  last_active_at: string;
  created_at: string;
}

export interface Course {
  id: string;
  tenant_id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  grade_level: GradeLevel;
  education_type: EducationType | null;
  academic_track: string | null;
  price: number;
  is_published: boolean;
  order_index: number;
  created_at: string;
}

export interface PublicCourseCatalogItem extends Course {
  lessons_count: number;
  assessments_count: number;
  has_free_preview: boolean;
}

export interface PublicCoursePreviewSection {
  id: string;
  title: string;
  description: string | null;
  order_index: number;
  has_unlock_rule: boolean;
}

export interface PublicCoursePreviewLesson {
  id: string;
  section_id?: string | null;
  section_title: string | null;
  item_type?: CurriculumItemType;
  assessment_id?: string | null;
  title: string;
  description: string | null;
  order_index: number;
  is_free_preview: boolean;
  has_pdf: boolean;
  has_prerequisite: boolean;
}

export interface PublicCoursePreviewAssessment {
  id: string;
  lesson_id: string | null;
  type: AssessmentType;
  title: string;
  description: string | null;
  duration_minutes: number | null;
  order_index: number;
}

export interface PublicCoursePreviewData {
  course: {
    id: string;
    tenant_id: string;
    title: string;
    description: string | null;
    thumbnail_url: string | null;
    grade_level: GradeLevel;
    education_type: EducationType | null;
    academic_track: string | null;
    price: number;
    order_index: number;
    created_at: string;
  };
  sections?: PublicCoursePreviewSection[];
  lessons: PublicCoursePreviewLesson[];
  assessments: PublicCoursePreviewAssessment[];
}

export interface Lesson {
  id: string;
  tenant_id: string;
  course_id: string;
  section_id?: string | null;
  section_title: string | null;
  item_type?: CurriculumItemType;
  assessment_id?: string | null;
  title: string;
  description: string | null;
  order_index: number;
  video_provider: VideoProvider | null;
  video_id: string | null;
  max_views: number | null;
  pdf_source_type: PdfSourceType | null;
  pdf_url: string | null;
  allow_pdf_download?: boolean;
  unlock_rule?: UnlockRule | null;
  prerequisite_assessment_id: string | null;
  min_pass_percentage: number;
  is_free_preview: boolean;
  created_at: string;
}

export interface CurriculumLesson {
  id: string;
  course_id: string;
  section_id?: string | null;
  section_title: string | null;
  section_order_index?: number;
  section_unlock_rule?: UnlockRule | null;
  section_is_unlocked?: boolean;
  section_lock_reason?: string | null;
  item_type?: CurriculumItemType;
  assessment_id?: string | null;
  assessment_title?: string | null;
  assessment_type?: AssessmentType | null;
  assessment_duration_minutes?: number | null;
  assessment_max_attempts?: number | null;
  title: string;
  description: string | null;
  order_index: number;
  video_provider: VideoProvider;
  video_id: string | null;
  pdf_source_type: PdfSourceType | null;
  pdf_url: string | null;
  allow_pdf_download?: boolean;
  unlock_rule?: UnlockRule | null;
  prerequisite_assessment_id: string | null;
  prerequisite_assessment_title: string | null;
  min_pass_percentage: number;
  is_free_preview: boolean;
  is_unlocked: boolean;
  lock_reason: string | null;
  lock_target_assessment_id?: string | null;
  lock_target_lesson_id?: string | null;
  max_views?: number | null;
  views_consumed?: number;
  extra_views_granted?: number;
  last_position_seconds?: number;
  duration_seconds?: number;
  watch_percentage?: number;
  is_view_limit_reached?: boolean;
}

export interface StudentWatchAnalyticsItem {
  lesson_id: string;
  course_id: string;
  course_title: string;
  lesson_title: string;
  lesson_order: number;
  max_views: number | null;
  views_consumed: number;
  extra_views_granted: number;
  last_position_seconds: number;
  duration_seconds: number;
  watched_seconds: number;
  watch_percentage: number;
  last_watched_at: string | null;
}

export interface AccessCode {
  id: string;
  tenant_id: string;
  course_id: string;
  code: string;
  batch_label: string;
  is_used: boolean;
  used_by: string | null;
  used_at: string | null;
  created_at: string;
}

export interface Enrollment {
  id: string;
  tenant_id: string;
  user_id: string;
  course_id: string;
  access_code_id: string | null;
  enrolled_at: string;
}

export interface Assessment {
  id: string;
  tenant_id: string;
  course_id: string;
  lesson_id: string | null;
  type: AssessmentType;
  title: string;
  description: string | null;
  duration_minutes: number | null;
  max_attempts: number;
  show_correct_answers: boolean;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  available_from?: string | null;
  available_until?: string | null;
  order_index: number;
  created_at: string;
}

export interface AssessmentPassage {
  id: string;
  tenant_id?: string;
  assessment_id?: string;
  title: string;
  passage_text: string;
  passage_image_url: string | null;
  order_index: number;
  created_at?: string;
}

export interface QuestionOption {
  id: string;
  text: string;
  image_url: string | null;
}

export interface Question {
  id: string;
  tenant_id: string;
  assessment_id: string;
  passage_id?: string | null;
  type: QuestionType;
  question_text: string;
  question_image_url: string | null;
  options: QuestionOption[];
  correct_option_id: string | null;
  model_answer_text: string | null;
  explanation_text?: string | null;
  points: number;
  order_index: number;
}

export interface SanitizedQuestion {
  id: string;
  type: QuestionType;
  passage_id?: string | null;
  question_text: string;
  question_image_url: string | null;
  options: QuestionOption[];
  points: number;
  order_index: number;
}

export interface AssessmentSubmission {
  id: string;
  tenant_id: string;
  assessment_id: string;
  user_id: string;
  status: SubmissionStatus;
  started_at: string;
  submitted_at: string | null;
  auto_score: number;
  manual_score: number;
  total_score: number;
  max_possible_score: number;
  percentage: number;
  draft_answers?: Record<
    string,
    {
      selected_option_id?: string | null;
      essay_text?: string | null;
      essay_image_url?: string | null;
    }
  >;
  focus_lost_count?: number;
}

export interface SubmissionAnswer {
  id: string;
  tenant_id: string;
  submission_id: string;
  question_id: string;
  selected_option_id: string | null;
  essay_text: string | null;
  essay_image_url: string | null;
  is_correct: boolean | null;
  awarded_points: number;
  teacher_feedback: string | null;
}

export interface PendingEssayReviewItem {
  answer_id: string;
  submission_id: string;
  assessment_id: string;
  assessment_title: string;
  course_title: string;
  student_id: string;
  student_name: string;
  student_phone: string;
  submitted_at: string | null;
  question_id: string;
  question_text: string;
  question_image_url: string | null;
  model_answer_text: string | null;
  max_points: number;
  essay_text: string | null;
  essay_image_url: string | null;
}

export interface SubmissionReviewItem {
  question_id: string;
  type: QuestionType;
  passage_id?: string | null;
  passage_title?: string | null;
  passage_text?: string | null;
  passage_image_url?: string | null;
  question_text: string;
  question_image_url: string | null;
  options: QuestionOption[];
  points: number;
  order_index: number;
  correct_option_id: string | null;
  model_answer_text: string | null;
  explanation_text?: string | null;
  answer_id: string | null;
  selected_option_id: string | null;
  essay_text: string | null;
  essay_image_url: string | null;
  is_correct: boolean | null;
  awarded_points: number;
  teacher_feedback: string | null;
}

export interface SubmissionReviewResponse {
  success: boolean;
  code: string;
  message?: string;
  reveal_answers?: boolean;
  submission?: AssessmentSubmission;
  assessment?: Assessment;
  items?: SubmissionReviewItem[];
}

