import { notFound } from "next/navigation";
import { CalculationWorkbench } from "@/components/calculations/CalculationWorkbench";
import { calculationActor, canAccessCalculationModule, requireCalculationUser } from "@/lib/calculations/access";
import { getCaseDetail, getProject } from "@/lib/calculations/case-db";
import { getCalculationModule } from "@/lib/calculations/catalog";

export const dynamic = "force-dynamic";

function positiveId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export default async function CalculationModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ projectId?: string; caseId?: string; new?: string; newRun?: string }>;
}) {
  const user = await requireCalculationUser();
  const principal = calculationActor(user);
  const { slug } = await params;
  const query = await searchParams;
  const moduleDef = getCalculationModule(slug);

  if (!moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    notFound();
  }

  const caseId = positiveId(query.caseId);
  const projectId = positiveId(query.projectId);
  const calcCase = caseId ? await getCaseDetail(principal, caseId) : null;
  const project = projectId ? await getProject(principal, projectId) : null;
  if (caseId && (!calcCase || calcCase.moduleSlug !== moduleDef.slug)) {
    notFound();
  }
  if (projectId && !project && !calcCase) {
    notFound();
  }
  const continuing = calcCase && calcCase.moduleSlug === moduleDef.slug ? calcCase : null;

  const freshKey = [query.new, query.newRun].filter(Boolean).join("-") || "saved";

  return (
    <CalculationWorkbench
      key={`${moduleDef.slug}-${continuing?.id ?? "new"}-${freshKey}`}
      module={moduleDef}
      saveContext={{
        projectId: continuing?.projectId ?? project?.id,
        projectName: continuing?.projectName ?? project?.name,
        caseId: continuing?.id,
        caseTitle: continuing?.title,
        inputs: continuing?.inputs[0]?.payload,
      }}
    />
  );
}
