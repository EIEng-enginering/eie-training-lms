import { SectionHeading } from "@/components/section-heading";
import { prisma } from "@/lib/prisma";

export default async function AdminSettingsPage() {
  const settings = await prisma.settings.findMany({
    orderBy: { key: "asc" },
  });

  return (
    <div className="space-y-6">
      <SectionHeading eyebrow="Settings" title="System settings" description="Branding, invoice, tax, payment, and deployment settings are persisted in the settings store for Azure-ready configuration." />
      <div className="grid gap-4">
        {settings.map((setting) => (
          <article key={setting.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{setting.key}</h2>
            <pre className="mt-3 overflow-x-auto rounded-2xl bg-slate-950 p-4 text-xs text-slate-200">
              {JSON.stringify(setting.valueJson, null, 2)}
            </pre>
          </article>
        ))}
      </div>
    </div>
  );
}
