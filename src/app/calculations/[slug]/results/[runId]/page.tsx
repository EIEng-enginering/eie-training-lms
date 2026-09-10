import { CalculationResults } from "@/components/calculations/CalculationResults";
import { SavedFireResult } from "@/components/calculations/SavedFireResult";
import { canAccessCalculationModule, requireCalculationUser } from "@/lib/calculations/access";
import { getCalculationModule } from "@/lib/calculations/catalog";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const PLOT_RESULT_SLUGS = new Set(["jet-fire", "smoke", "pool-fire"]);

export default async function CalculationResultPage({
  params,
}: {
  params: Promise<{ slug: string; runId: string }>;
}) {
  const user = await requireCalculationUser();
  const { slug, runId } = await params;
  const moduleDef = getCalculationModule(slug);
  if (!moduleDef || !canAccessCalculationModule(user.role, moduleDef)) {
    notFound();
  }

  if (PLOT_RESULT_SLUGS.has(slug)) {
    return <SavedFireResult slug={slug} runId={runId} moduleName={moduleDef.title} />;
  }

  return <CalculationResults slug={slug} runId={runId} moduleName={moduleDef.title} />;
}
