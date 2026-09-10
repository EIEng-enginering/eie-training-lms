import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

type SessionUser = { id: string };
type SlideProgressRecord = {
  userId: string;
  moduleId: string;
  slideNumber: number;
  timeSpentSeconds: number;
};
type ModuleProgressRecord = {
  userId: string;
  moduleId: string;
  lastSlideViewed: number;
  viewedSlidesJson: unknown;
  timeSpentSeconds: number;
  status: string;
  completedAt: Date | null;
};
type FindUniqueArgs = {
  where: { userId_moduleId: { userId: string; moduleId: string } };
};
type SlideCreateArgs = { data: SlideProgressRecord };
type ProgressUpsertArgs = {
  where: { userId_moduleId: { userId: string; moduleId: string } };
  update: Omit<ModuleProgressRecord, "userId" | "moduleId">;
  create: ModuleProgressRecord;
};
type PrismaMock = {
  lessonAsset: { findFirst: ReturnType<typeof vi.fn> };
  moduleProgress: {
    findUnique: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  slideProgress: { create: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

const state = vi.hoisted(() => ({
  user: { id: "learner-1" } as SessionUser | null,
  canAccess: true,
  slideCount: 3 as number | null,
  slideProgress: [] as SlideProgressRecord[],
  moduleProgress: new Map<string, ModuleProgressRecord>(),
}));

function progressKey(userId: string, moduleId: string) {
  return `${userId}:${moduleId}`;
}

function createPrismaMock(): PrismaMock {
  const prismaMock: PrismaMock = {
    lessonAsset: {
      findFirst: vi.fn(async () => (state.slideCount ? { slideCount: state.slideCount } : null)),
    },
    moduleProgress: {
      findUnique: vi.fn(async ({ where }: FindUniqueArgs) => {
        const { userId, moduleId } = where.userId_moduleId;
        return state.moduleProgress.get(progressKey(userId, moduleId)) ?? null;
      }),
      upsert: vi.fn(async ({ where, update, create }: ProgressUpsertArgs) => {
        const { userId, moduleId } = where.userId_moduleId;
        const key = progressKey(userId, moduleId);
        const existing = state.moduleProgress.get(key);
        const next = existing ? { ...existing, ...update } : create;
        state.moduleProgress.set(key, next);
        return next;
      }),
    },
    slideProgress: {
      create: vi.fn(async ({ data }: SlideCreateArgs) => {
        state.slideProgress.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async <T>(callback: (tx: PrismaMock) => Promise<T>) => callback(prismaMock)),
  };
  return prismaMock;
}

const prismaMock = vi.hoisted(() => createPrismaMock());

vi.mock("@/lib/session", () => ({
  getActiveSessionUser: vi.fn(async () => state.user),
}));

vi.mock("@/lib/access", () => ({
  canAccessModule: vi.fn(async () => state.canAccess),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
}));

function requestFor(slideNumber: number, timeSpentSeconds = 0) {
  return new Request("https://example.test/api/modules/module-1/progress", {
    method: "POST",
    body: JSON.stringify({ slideNumber, timeSpentSeconds }),
  });
}

async function postProgress(slideNumber: number, timeSpentSeconds = 0) {
  return POST(requestFor(slideNumber, timeSpentSeconds), {
    params: Promise.resolve({ moduleId: "module-1" }),
  });
}

beforeEach(() => {
  state.user = { id: "learner-1" };
  state.canAccess = true;
  state.slideCount = 3;
  state.slideProgress.length = 0;
  state.moduleProgress.clear();
  vi.clearAllMocks();
});

describe("module slide progress route", () => {
  it("rejects slide 2 for a new learner without mutating progress", async () => {
    const response = await postProgress(2, 5);

    expect(response.status).toBe(409);
    expect(state.slideProgress).toHaveLength(0);
    expect(state.moduleProgress.size).toBe(0);
  });

  it("accepts slide 1 and then slide 2 sequentially", async () => {
    const first = await postProgress(1, 5);
    const second = await postProgress(2, 5);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(state.slideProgress.map((item) => item.slideNumber)).toEqual([1, 2]);
    expect(state.moduleProgress.get(progressKey("learner-1", "module-1"))).toMatchObject({
      lastSlideViewed: 2,
      viewedSlidesJson: [1, 2],
      timeSpentSeconds: 10,
      status: "IN_PROGRESS",
    });
  });

  it("allows duplicate slide 1 without creating a skipped sequence", async () => {
    await postProgress(1, 5);
    const duplicate = await postProgress(1, 5);

    expect(duplicate.status).toBe(200);
    expect(state.slideProgress.map((item) => item.slideNumber)).toEqual([1, 1]);
    expect(state.moduleProgress.get(progressKey("learner-1", "module-1"))?.viewedSlidesJson).toEqual([1]);
  });

  it("marks the final sequential slide completed when cumulative time is high enough", async () => {
    await postProgress(1, 5);
    await postProgress(2, 5);
    const response = await postProgress(3, 5);

    expect(response.status).toBe(200);
    const progress = state.moduleProgress.get(progressKey("learner-1", "module-1"));
    expect(progress?.status).toBe("COMPLETED");
    expect(progress?.completedAt).toBeInstanceOf(Date);
  });

  it("rejects out-of-range slides without mutating progress", async () => {
    const response = await postProgress(4, 5);

    expect(response.status).toBe(400);
    expect(state.slideProgress).toHaveLength(0);
    expect(state.moduleProgress.size).toBe(0);
  });

  it("rejects learners without module access without mutating progress", async () => {
    state.canAccess = false;

    const response = await postProgress(1, 5);

    expect(response.status).toBe(403);
    expect(state.slideProgress).toHaveLength(0);
    expect(state.moduleProgress.size).toBe(0);
  });
});
