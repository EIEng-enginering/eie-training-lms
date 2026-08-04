import { ModuleStatus } from "@prisma/client";
import { slugify } from "./utils";

type PrepareModuleFormInput = {
  id?: FormDataEntryValue | null;
  returnTo?: FormDataEntryValue | null;
  courseId?: FormDataEntryValue | null;
  title?: FormDataEntryValue | null;
  slug?: FormDataEntryValue | null;
  description?: FormDataEntryValue | null;
  sortOrder?: FormDataEntryValue | null;
  estimatedMinutes?: FormDataEntryValue | null;
  priceAud?: FormDataEntryValue | null;
  status?: FormDataEntryValue | null;
  isPreview?: boolean;
};

type PrepareModuleFormOptions = {
  defaultSortOrder?: number;
  defaultEstimatedMinutes?: number;
  defaultPriceAud?: number;
};

type PreparedModuleFormValues = {
  id?: string;
  returnTo?: string;
  courseId: string;
  title: string;
  slug: string;
  description: string;
  sortOrder: string;
  estimatedMinutes: string;
  priceAud: string;
  status: ModuleStatus;
  isPreview: boolean;
};

function asTrimmedString(value: FormDataEntryValue | null | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function ensureMinimumLength(value: string, minimumLength: number, fallback: string) {
  if (value.length >= minimumLength) {
    return value;
  }

  return fallback.length >= minimumLength ? fallback : `${fallback} ${fallback}`.trim();
}

function buildFallbackDescription(title: string) {
  return `${title} is an EIE Training module delivered through secure lesson content, structured teacher notes, and progress-tracked online study material.`;
}

export function prepareModuleFormValues(
  input: PrepareModuleFormInput,
  options: PrepareModuleFormOptions = {},
): PreparedModuleFormValues {
  const title = asTrimmedString(input.title);
  const slug = asTrimmedString(input.slug) || slugify(title);
  const description = ensureMinimumLength(
    asTrimmedString(input.description),
    20,
    buildFallbackDescription(title || "This training topic"),
  );
  const sortOrder =
    asTrimmedString(input.sortOrder) || `${Math.max(1, options.defaultSortOrder ?? 1)}`;
  const estimatedMinutes =
    asTrimmedString(input.estimatedMinutes) ||
    `${Math.max(1, options.defaultEstimatedMinutes ?? 30)}`;
  const priceAud = asTrimmedString(input.priceAud) || `${Math.max(0, options.defaultPriceAud ?? 0)}`;

  return {
    id: asTrimmedString(input.id) || undefined,
    returnTo: asTrimmedString(input.returnTo) || undefined,
    courseId: asTrimmedString(input.courseId),
    title,
    slug,
    description,
    sortOrder,
    estimatedMinutes,
    priceAud,
    status: (asTrimmedString(input.status) || ModuleStatus.DRAFT) as ModuleStatus,
    isPreview: Boolean(input.isPreview),
  };
}

export function getModuleFormErrorMessage(errorCode: string | undefined) {
  switch (errorCode) {
    case "invalid_module":
      return "The module details were incomplete. Add at least a title, and EIE Training will fill in the standard module details for you.";
    case "module_slug_taken":
      return "That module slug is already in use. Change the slug or module title, then try again.";
    case "module_save_failed":
      return "The module could not be saved right now. Try again in a moment.";
    default:
      return null;
  }
}

export function appendQueryParam(target: string, key: string, value: string) {
  const [pathAndQuery, hash = ""] = target.split("#");
  const [pathname, search = ""] = pathAndQuery.split("?");
  const params = new URLSearchParams(search);

  params.set(key, value);

  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}
