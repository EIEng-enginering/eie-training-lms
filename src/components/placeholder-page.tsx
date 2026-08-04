import { SectionHeading } from "./section-heading";

type PlaceholderPageProps = {
  eyebrow: string;
  title: string;
  description: string;
};

export function PlaceholderPage({
  eyebrow,
  title,
  description,
}: PlaceholderPageProps) {
  return (
    <div className="space-y-6">
      <SectionHeading eyebrow={eyebrow} title={title} description={description} />
      <div className="surface-card p-8 text-sm leading-7 text-slate-600">
        This section has been scaffolded and is ready for the next development
        iteration. The data model, route, and dashboard shell are in place so we can
        add deeper workflow detail without restructuring the app.
      </div>
    </div>
  );
}
