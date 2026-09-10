-- Enhanced course presentation layer.
-- Original PowerPoint and future Word course-book files remain private; these
-- tables store reviewed web-learning structure and source provenance only.

CREATE TYPE "CourseEnhancementStatus" AS ENUM (
  'LEGACY',
  'BOOK_PENDING',
  'STRUCTURE_DRAFT',
  'REVIEW_REQUIRED',
  'READY',
  'PUBLISHED'
);

CREATE TYPE "CourseBookStatus" AS ENUM (
  'PENDING_UPLOAD',
  'UPLOADED',
  'PARSED',
  'MATCHED',
  'REVIEW_REQUIRED',
  'READY',
  'PUBLISHED'
);

CREATE TYPE "CourseReviewStatus" AS ENUM (
  'DRAFT',
  'GENERATED_REVIEW',
  'ADMIN_REVIEW',
  'APPROVED',
  'PUBLISHED'
);

CREATE TYPE "LessonContentBlockType" AS ENUM (
  'OVERVIEW',
  'EXPLANATION',
  'KEY_POINT',
  'MISCONCEPTION',
  'ACTIVITY',
  'CASE_STUDY',
  'SOURCE_NOTE',
  'BOOK_EXCERPT',
  'RESOURCE_PLACEHOLDER'
);

CREATE TYPE "LessonInteractionType" AS ENUM (
  'PAUSE_REFLECTION',
  'CHECK_YOUR_UNDERSTANDING',
  'SCENARIO_PROMPT',
  'WORKED_EXAMPLE',
  'PRACTICE_TASK'
);

CREATE TYPE "LessonSourceOrigin" AS ENUM (
  'POWERPOINT',
  'SLIDE_NOTES',
  'COURSE_BOOK',
  'ADMIN',
  'GENERATED'
);

ALTER TABLE "Course"
  ADD COLUMN "enhancementStatus" "CourseEnhancementStatus" NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "enhancementVersion" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "CourseBookSource" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "status" "CourseBookStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
  "originalFileName" TEXT,
  "originalPrivatePath" TEXT,
  "extractedTextJson" JSONB,
  "parsedStructureJson" JSONB,
  "adminNote" TEXT,
  "uploadedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourseBookSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CoursePart" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CoursePart_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseChapter" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "partId" TEXT,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "estimatedMinutes" INTEGER NOT NULL DEFAULT 0,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourseChapter_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EnhancedLesson" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "moduleId" TEXT,
  "chapterId" TEXT,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "estimatedMinutes" INTEGER NOT NULL DEFAULT 0,
  "learningObjectivesJson" JSONB,
  "isPreview" BOOLEAN NOT NULL DEFAULT false,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "provenanceJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EnhancedLesson_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EnhancedLessonSlide" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "moduleId" TEXT,
  "lessonAssetId" TEXT,
  "sourceSlideNumber" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "nativeTextJson" JSONB,
  "narrationText" TEXT,
  "pauseCue" TEXT,
  "transitionText" TEXT,
  "sourceNotesJson" JSONB,
  "originalNotesJson" JSONB,
  "accessibilityText" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isPreview" BOOLEAN NOT NULL DEFAULT false,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "provenanceJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EnhancedLessonSlide_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LessonContentBlock" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "type" "LessonContentBlockType" NOT NULL,
  "content" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "sourceOrigin" "LessonSourceOrigin" NOT NULL DEFAULT 'ADMIN',
  "sourceReference" TEXT,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "provenanceJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LessonContentBlock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LessonInteraction" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "type" "LessonInteractionType" NOT NULL,
  "prompt" TEXT NOT NULL,
  "instructions" TEXT,
  "optionsJson" JSONB,
  "answerJson" JSONB,
  "rationale" TEXT,
  "sourceReferencesJson" JSONB,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "graded" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "provenanceJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LessonInteraction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseGlossaryTerm" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "definition" TEXT NOT NULL,
  "sourceReference" TEXT,
  "reviewStatus" "CourseReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourseGlossaryTerm_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LearnerLessonBookmark" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LearnerLessonBookmark_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LearnerLessonNote" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "slideNumber" INTEGER,
  "content" TEXT NOT NULL,
  "isPrivate" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LearnerLessonNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseBookSource_courseId_key" ON "CourseBookSource"("courseId");
CREATE INDEX "CoursePart_courseId_sortOrder_idx" ON "CoursePart"("courseId", "sortOrder");
CREATE INDEX "CourseChapter_courseId_sortOrder_idx" ON "CourseChapter"("courseId", "sortOrder");
CREATE INDEX "CourseChapter_partId_sortOrder_idx" ON "CourseChapter"("partId", "sortOrder");
CREATE INDEX "EnhancedLesson_courseId_sortOrder_idx" ON "EnhancedLesson"("courseId", "sortOrder");
CREATE INDEX "EnhancedLesson_moduleId_sortOrder_idx" ON "EnhancedLesson"("moduleId", "sortOrder");
CREATE INDEX "EnhancedLesson_chapterId_sortOrder_idx" ON "EnhancedLesson"("chapterId", "sortOrder");
CREATE INDEX "EnhancedLessonSlide_lessonId_sortOrder_idx" ON "EnhancedLessonSlide"("lessonId", "sortOrder");
CREATE INDEX "EnhancedLessonSlide_moduleId_sourceSlideNumber_idx" ON "EnhancedLessonSlide"("moduleId", "sourceSlideNumber");
CREATE INDEX "LessonContentBlock_lessonId_sortOrder_idx" ON "LessonContentBlock"("lessonId", "sortOrder");
CREATE INDEX "LessonInteraction_lessonId_sortOrder_idx" ON "LessonInteraction"("lessonId", "sortOrder");
CREATE UNIQUE INDEX "CourseGlossaryTerm_courseId_term_key" ON "CourseGlossaryTerm"("courseId", "term");
CREATE UNIQUE INDEX "LearnerLessonBookmark_userId_lessonId_key" ON "LearnerLessonBookmark"("userId", "lessonId");
CREATE INDEX "LearnerLessonNote_userId_lessonId_idx" ON "LearnerLessonNote"("userId", "lessonId");

ALTER TABLE "CourseBookSource"
  ADD CONSTRAINT "CourseBookSource_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CoursePart"
  ADD CONSTRAINT "CoursePart_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourseChapter"
  ADD CONSTRAINT "CourseChapter_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourseChapter"
  ADD CONSTRAINT "CourseChapter_partId_fkey"
  FOREIGN KEY ("partId") REFERENCES "CoursePart"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EnhancedLesson"
  ADD CONSTRAINT "EnhancedLesson_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EnhancedLesson"
  ADD CONSTRAINT "EnhancedLesson_moduleId_fkey"
  FOREIGN KEY ("moduleId") REFERENCES "Module"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EnhancedLesson"
  ADD CONSTRAINT "EnhancedLesson_chapterId_fkey"
  FOREIGN KEY ("chapterId") REFERENCES "CourseChapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EnhancedLessonSlide"
  ADD CONSTRAINT "EnhancedLessonSlide_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "EnhancedLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EnhancedLessonSlide"
  ADD CONSTRAINT "EnhancedLessonSlide_moduleId_fkey"
  FOREIGN KEY ("moduleId") REFERENCES "Module"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EnhancedLessonSlide"
  ADD CONSTRAINT "EnhancedLessonSlide_lessonAssetId_fkey"
  FOREIGN KEY ("lessonAssetId") REFERENCES "LessonAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LessonContentBlock"
  ADD CONSTRAINT "LessonContentBlock_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "EnhancedLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LessonInteraction"
  ADD CONSTRAINT "LessonInteraction_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "EnhancedLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourseGlossaryTerm"
  ADD CONSTRAINT "CourseGlossaryTerm_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnerLessonBookmark"
  ADD CONSTRAINT "LearnerLessonBookmark_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnerLessonBookmark"
  ADD CONSTRAINT "LearnerLessonBookmark_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "EnhancedLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnerLessonNote"
  ADD CONSTRAINT "LearnerLessonNote_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnerLessonNote"
  ADD CONSTRAINT "LearnerLessonNote_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "EnhancedLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
