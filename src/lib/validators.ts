import { CouponType, Difficulty, ModuleStatus, ProductType, QuestionType, Role } from "@prisma/client";
import { z } from "zod";

export const normalizedEmail = z.string().trim().toLowerCase().pipe(z.email());
export const trimmedName = z.string().trim().min(1).max(80);
export const normalizedUsername = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use at least 3 characters.")
  .max(32, "Use 32 characters or fewer.")
  .regex(/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/, "Use letters, numbers, dots, underscores, or hyphens.");
const loginIdentifier = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254);
export const strongPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[0-9]/, "Include a number.");

export const loginSchema = z.object({
  identifier: loginIdentifier,
  password: z.string().min(8),
  redirectTo: z.string().optional(),
});

export const registerSchema = z
  .object({
    firstName: trimmedName,
    lastName: trimmedName,
    email: normalizedEmail,
    username: normalizedUsername,
    password: strongPassword,
    confirmPassword: z.string().min(12),
    termsAccepted: z.coerce.boolean().optional(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((value) => value.password.toLowerCase() !== value.email, {
    path: ["password"],
    message: "Password cannot match the email address.",
  })
  .refine((value) => value.password.toLowerCase() !== value.username, {
    path: ["password"],
    message: "Password cannot match the username.",
  })
  .refine((value) => value.termsAccepted === true, {
    path: ["termsAccepted"],
    message: "Terms and privacy policy acceptance is required.",
  });

export const forgotPasswordSchema = z.object({
  email: normalizedEmail,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10),
    password: strongPassword,
    confirmPassword: z.string().min(12),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const courseSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(3).max(160),
  slug: z.string().min(3).max(160),
  shortDescription: z.string().min(20).max(280),
  description: z.string().min(40),
  featuredImage: z.string().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  priceAud: z.coerce.number().min(0),
  gstMode: z.enum(["INCLUSIVE", "EXCLUSIVE", "EXEMPT"]),
});

export const moduleSchema = z.object({
  id: z.string().optional(),
  courseId: z.string().min(1),
  title: z.string().min(3).max(160),
  slug: z.string().min(3).max(160),
  description: z.string().min(20),
  sortOrder: z.coerce.number().int().min(1),
  isPreview: z.coerce.boolean().default(false),
  priceAud: z.coerce.number().min(0),
  status: z.nativeEnum(ModuleStatus),
  estimatedMinutes: z.coerce.number().int().min(1),
});

export const productSchema = z
  .object({
    title: z.string().min(3).max(160),
    description: z.string().min(20),
    type: z.nativeEnum(ProductType),
    priceAud: z.coerce.number().min(0),
    gstMode: z.enum(["INCLUSIVE", "EXCLUSIVE", "EXEMPT"]),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
    courseId: z.string().optional(),
    moduleId: z.string().optional(),
    bundleId: z.string().optional(),
    subscriptionPlanId: z.string().optional(),
    accessDurationDays: z.coerce.number().int().positive().optional(),
    seatCount: z.coerce.number().int().positive().optional(),
  })
  .superRefine((value, ctx) => {
    const relatedTargets = [
      value.courseId,
      value.moduleId,
      value.bundleId,
      value.subscriptionPlanId,
    ].filter(Boolean);

    if (value.status === "ACTIVE" && value.type !== ProductType.COURSE && value.type !== ProductType.MODULE) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Only course and module products can be active until the other workflows are complete.",
      });
    }

    if (value.type === ProductType.COURSE && (value.courseId ? relatedTargets.length !== 1 : true)) {
      ctx.addIssue({
        code: "custom",
        path: ["courseId"],
        message: "Course products must target one course only.",
      });
    }

    if (value.type === ProductType.MODULE && (value.moduleId ? relatedTargets.length !== 1 : true)) {
      ctx.addIssue({
        code: "custom",
        path: ["moduleId"],
        message: "Module products must target one module only.",
      });
    }
  });

export const couponSchema = z.object({
  code: z.string().min(3).max(50).transform((value) => value.trim().toUpperCase()),
  type: z.nativeEnum(CouponType),
  value: z.coerce.number().positive(),
  courseId: z.string().optional(),
  moduleId: z.string().optional(),
  bundleId: z.string().optional(),
  expiresAt: z.string().optional(),
  usageLimit: z.coerce.number().int().positive().optional(),
  active: z.coerce.boolean().default(true),
});

export const announcementSchema = z.object({
  title: z.string().min(3).max(160),
  body: z.string().min(10),
  audienceType: z.enum([
    "ALL_USERS",
    "PAID_STUDENTS",
    "COURSE_STUDENTS",
    "MODULE_STUDENTS",
    "TEAM_LICENCE_MEMBERS",
  ]),
  courseId: z.string().optional(),
  moduleId: z.string().optional(),
  teamLicenceId: z.string().optional(),
});

export const userCreateSchema = z.object({
  firstName: trimmedName,
  lastName: trimmedName,
  email: normalizedEmail,
  role: z.nativeEnum(Role),
});

export const invitationAcceptSchema = z
  .object({
    token: z.string().min(10),
    password: strongPassword,
    confirmPassword: z.string().min(12),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const examSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(3).max(180),
  instructions: z.string().min(10),
  passMark: z.coerce.number().int().min(1).max(100),
  timeLimitMinutes: z.coerce.number().int().positive().optional(),
  retakeLimit: z.coerce.number().int().positive().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  courseId: z.string().optional(),
  moduleId: z.string().optional(),
  randomizeQuestionOrder: z.coerce.boolean().default(true),
  randomizeAnswerOrder: z.coerce.boolean().default(false),
});

export const questionSchema = z.object({
  id: z.string().optional(),
  examId: z.string().min(1),
  type: z.nativeEnum(QuestionType),
  text: z.string().min(6),
  options: z.array(z.string()).optional(),
  correctAnswer: z.array(z.string()).min(1),
  explanation: z.string().min(10),
  sourceReference: z.string().optional(),
  difficulty: z.nativeEnum(Difficulty),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
});

export const aiExamRequestSchema = z.object({
  moduleId: z.string().min(1),
  questionCount: z.coerce.number().int().min(2).max(30),
  questionMix: z.enum(["mixed", "multiple_choice", "true_false"]),
  difficulty: z.nativeEnum(Difficulty),
  passMark: z.coerce.number().int().min(1).max(100),
});
