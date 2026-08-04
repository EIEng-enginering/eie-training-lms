import { beforeEach, describe, expect, it, vi } from "vitest";
import { canAccessCourse, canAccessExam, canAccessModule } from "./access";
import { prisma } from "./prisma";

vi.mock("./prisma", () => ({
  prisma: {
    enrolment: {
      findFirst: vi.fn(),
    },
    exam: {
      findUnique: vi.fn(),
    },
    module: {
      findUnique: vi.fn(),
    },
    trainerAssignment: {
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

function mockActiveStudent() {
  vi.mocked(prisma.user.findUnique).mockResolvedValue({
    role: "STUDENT",
    accountStatus: "ACTIVE",
    emailVerifiedAt: new Date("2026-08-04T00:00:00.000Z"),
  } as never);
}

describe("access checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveStudent();
  });

  it("does not treat a module-scoped enrolment as whole-course access", async () => {
    vi.mocked(prisma.enrolment.findFirst).mockResolvedValue(null);

    await expect(canAccessCourse("user-1", "course-1")).resolves.toBe(false);

    expect(prisma.enrolment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          courseId: "course-1",
          moduleId: null,
          userId: "user-1",
        }),
      }),
    );
  });

  it("allows module access through a module-scoped enrolment", async () => {
    vi.mocked(prisma.module.findUnique).mockResolvedValue({
      courseId: "course-1",
      isPreview: false,
      status: "PUBLISHED",
      course: { status: "PUBLISHED" },
    } as never);
    vi.mocked(prisma.enrolment.findFirst).mockResolvedValue({ id: "enrolment-1" } as never);

    await expect(canAccessModule("user-1", "module-1")).resolves.toBe(true);

    expect(prisma.enrolment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ moduleId: "module-1" }, { courseId: "course-1", moduleId: null }],
          userId: "user-1",
        }),
      }),
    );
  });

  it("requires the matching module entitlement for a module exam", async () => {
    vi.mocked(prisma.exam.findUnique).mockResolvedValue({
      status: "PUBLISHED",
      courseId: null,
      moduleId: "module-1",
      course: null,
      module: { status: "PUBLISHED", courseId: "course-1", course: { status: "PUBLISHED" } },
    } as never);
    vi.mocked(prisma.module.findUnique).mockResolvedValue({
      courseId: "course-1",
      isPreview: false,
      status: "PUBLISHED",
      course: { status: "PUBLISHED" },
    } as never);
    vi.mocked(prisma.enrolment.findFirst).mockResolvedValue(null);

    await expect(canAccessExam("user-1", "exam-1")).resolves.toBe(false);
  });

  it("does not let preview-module access unlock a certifying module exam", async () => {
    vi.mocked(prisma.exam.findUnique).mockResolvedValue({
      status: "PUBLISHED",
      courseId: null,
      moduleId: "module-1",
      course: null,
      module: { status: "PUBLISHED", courseId: "course-1", course: { status: "PUBLISHED" } },
    } as never);
    vi.mocked(prisma.module.findUnique).mockResolvedValue({
      courseId: "course-1",
      isPreview: true,
      status: "PUBLISHED",
      course: { status: "PUBLISHED" },
    } as never);
    vi.mocked(prisma.enrolment.findFirst).mockResolvedValue(null);

    await expect(canAccessModule("user-1", "module-1")).resolves.toBe(true);
    await expect(canAccessExam("user-1", "exam-1")).resolves.toBe(false);
  });

  it("does not expose a published preview module when its parent course is archived", async () => {
    vi.mocked(prisma.module.findUnique).mockResolvedValue({
      courseId: "course-1",
      isPreview: true,
      status: "PUBLISHED",
      course: { status: "ARCHIVED" },
    } as never);

    await expect(canAccessModule("user-1", "module-1")).resolves.toBe(false);
  });
});
