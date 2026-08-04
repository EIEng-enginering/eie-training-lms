import { CourseStatus, GstMode } from "@prisma/client";
import { slugify } from "./utils";

type PrepareCourseFormInput = {
  id?: FormDataEntryValue | null;
  returnTo?: FormDataEntryValue | null;
  title?: FormDataEntryValue | null;
  slug?: FormDataEntryValue | null;
  shortDescription?: FormDataEntryValue | null;
  description?: FormDataEntryValue | null;
  featuredImage?: FormDataEntryValue | null;
  status?: FormDataEntryValue | null;
  priceAud?: FormDataEntryValue | null;
  gstMode?: FormDataEntryValue | null;
};

type PreparedCourseFormValues = {
  id?: string;
  returnTo?: string;
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  featuredImage?: string;
  status: CourseStatus;
  priceAud: string;
  gstMode: GstMode;
};

function asTrimmedString(value: FormDataEntryValue | null | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function buildFallbackShortDescription(title: string) {
  return `Professional EIE Training course covering ${title} through secure online lessons, module progress tracking, and learner-ready engineering content.`;
}

function buildFallbackDescription(title: string) {
  return `${title} is a professional EIE Training course for Enhance Integration Engineering Pty Ltd. It is designed for structured online delivery with secure learning content, progress tracking, and assessment-ready training workflows.`;
}

function ensureMinimumLength(value: string, minimumLength: number, fallback: string) {
  if (value.length >= minimumLength) {
    return value;
  }

  return fallback.length >= minimumLength ? fallback : `${fallback} ${fallback}`.trim();
}

export function prepareCourseFormValues(input: PrepareCourseFormInput): PreparedCourseFormValues {
  const title = asTrimmedString(input.title);
  const slug = asTrimmedString(input.slug) || slugify(title);
  const featuredImage = asTrimmedString(input.featuredImage);
  const shortDescription = ensureMinimumLength(
    asTrimmedString(input.shortDescription),
    20,
    buildFallbackShortDescription(title || "this engineering topic"),
  );
  const description = ensureMinimumLength(
    asTrimmedString(input.description),
    40,
    buildFallbackDescription(title || "This EIE Training course"),
  );

  return {
    id: asTrimmedString(input.id) || undefined,
    returnTo: asTrimmedString(input.returnTo) || undefined,
    title,
    slug,
    shortDescription,
    description,
    featuredImage: featuredImage || undefined,
    status: (asTrimmedString(input.status) || CourseStatus.DRAFT) as CourseStatus,
    priceAud: asTrimmedString(input.priceAud),
    gstMode: (asTrimmedString(input.gstMode) || GstMode.INCLUSIVE) as GstMode,
  };
}

export function getCourseFormErrorMessage(errorCode: string | undefined) {
  switch (errorCode) {
    case "invalid_course":
      return "The course details were incomplete. Add at least a title, and the system will fill in the course descriptions for you.";
    case "course_slug_taken":
      return "That course slug is already in use. Change the slug or course title, then try again.";
    case "course_save_failed":
      return "The course could not be saved right now. Try again in a moment.";
    case "course_not_found":
      return "That course record could not be found.";
    case "missing_course":
      return "No course was selected for that action.";
    case "course_delete_failed":
      return "The selected course could not be deleted. Try again from the course detail page.";
    default:
      return null;
  }
}
