import { generateAiExamAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";

export default async function AdminAiExamGeneratorPage() {
  const modules = await prisma.module.findMany({
    where: {
      status: "PUBLISHED",
    },
    orderBy: { title: "asc" },
  });

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="AI Exam Generation"
        title="Generate draft exams from module material"
        description="AI-generated content is always saved as draft. Administrators must review and publish manually."
      />
      <div className="surface-card p-8">
        <form action={generateAiExamAction} className="grid gap-4 md:grid-cols-2">
          <select name="moduleId" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            {modules.map((module) => <option key={module.id} value={module.id}>{module.title}</option>)}
          </select>
          <input name="questionCount" defaultValue="10" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="questionMix" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="mixed">Mixed</option>
            <option value="multiple_choice">Multiple choice</option>
            <option value="true_false">True / False</option>
          </select>
          <select name="difficulty" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="FOUNDATION">Foundation</option>
            <option value="INTERMEDIATE">Intermediate</option>
            <option value="ADVANCED">Advanced</option>
          </select>
          <input name="passMark" defaultValue="75" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <div className="md:col-span-2">
            <SubmitButton label="Generate draft exam" pendingLabel="Generating..." />
          </div>
        </form>
      </div>
    </div>
  );
}
