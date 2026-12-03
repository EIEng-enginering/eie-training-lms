import { prisma } from "@/lib/prisma";
import type { CalcPrincipal } from "@/lib/calculations/access";
import { isFdsAdmin } from "./access";

export const FDS_MODULE_SLUG = "fds-cfd";
export const FDS_MODULE_KEY = "fds-cfd";
export const FDS_MODULE_NAME = "AI-Assisted FDS Fire CFD";

/**
 * FDS cases live in the same CalculationProject/CalculationCase containers as
 * the synchronous modules, tagged with moduleSlug "fds-cfd", so ownership
 * (project.ownerUserId) and the existing project-list UI work unchanged.
 * FdsJob is the async-execution analog of CalculationRun for this module --
 * see prisma/schema.prisma and docs/ARCHITECTURE.md.
 */
export async function getOrCreateDefaultProject(actor: CalcPrincipal) {
  const existing = await prisma.calculationProject.findFirst({
    where: { ownerUserId: actor.userId, name: "Default project" },
    orderBy: { id: "asc" },
  });
  if (existing) return existing;
  return prisma.calculationProject.create({
    data: {
      name: "Default project",
      description: "Created automatically when a calculation is run without a chosen project.",
      ownerUserId: actor.userId,
      ownerEmail: actor.email,
      ownerName: actor.name,
    },
  });
}

export async function createFdsCase(actor: CalcPrincipal, args: { projectId?: number | null; title: string }) {
  const project = args.projectId
    ? await prisma.calculationProject.findFirst({
        where: { id: args.projectId, ...(isFdsAdmin(actor) ? {} : { ownerUserId: actor.userId }) },
      })
    : await getOrCreateDefaultProject(actor);
  if (!project) {
    throw new Error("Project was not found or is not owned by this user.");
  }

  return prisma.calculationCase.create({
    data: {
      projectId: project.id,
      moduleKey: FDS_MODULE_KEY,
      moduleSlug: FDS_MODULE_SLUG,
      moduleName: FDS_MODULE_NAME,
      createdByUserId: actor.userId,
      createdByEmail: actor.email,
      createdByName: actor.name,
      title: args.title.trim() || FDS_MODULE_NAME,
      workflowStatus: "Draft",
    },
  });
}

export async function listFdsCases(actor: CalcPrincipal) {
  return prisma.calculationCase.findMany({
    where: {
      moduleSlug: FDS_MODULE_SLUG,
      ...(isFdsAdmin(actor) ? {} : { project: { ownerUserId: actor.userId } }),
    },
    include: { project: { select: { id: true, name: true } }, _count: { select: { fdsJobs: true } } },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getAuthorizedFdsCase(actor: CalcPrincipal, caseId: number) {
  return prisma.calculationCase.findFirst({
    where: {
      id: caseId,
      moduleSlug: FDS_MODULE_SLUG,
      ...(isFdsAdmin(actor) ? {} : { project: { ownerUserId: actor.userId } }),
    },
  });
}
