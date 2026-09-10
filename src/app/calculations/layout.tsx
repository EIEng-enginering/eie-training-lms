import { requireCalculationUser } from "@/lib/calculations/access";
import "@/components/calculations/calc-scoped.css";

export const dynamic = "force-dynamic";

export default async function CalculationsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireCalculationUser();
  return children;
}