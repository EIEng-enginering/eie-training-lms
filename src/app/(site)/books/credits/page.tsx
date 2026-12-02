import { notFound, redirect } from "next/navigation";
import { PurchaseButtons } from "@/components/fiction/purchase";
import { creditPacks, fictionCapabilities, fictionSettings } from "@/lib/fiction/commerce";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";

function creditLabel(id: string) {
  const kind = id.split(":")[0];
  return kind === "purchase" ? "Credit pack" : kind === "unlock" ? "Chapter unlock" : kind === "refund" ? "Refund reversal" : "Adjustment";
}

export default async function Credits({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const capabilities = fictionCapabilities(await fictionSettings(prisma));
  if (!capabilities.credits && !capabilities.unlock) notFound();
  const user = await getActiveSessionUser();
  if (!user) redirect("/login?redirectTo=%2Fbooks%2Fcredits");
  const wallet = await prisma.fictionWallet.findUnique({
    where: { userId: user.id }, include: { entries: { orderBy: { createdAt: "desc" }, take: 25 } },
  });
  const { notice } = await searchParams;
  return <main className="fiction-shell fiction-page">
    <div className="fiction-page-title"><h1>Reading credits</h1><p>{wallet?.balance ?? 0} credits available. Purchased credits do not expire.</p></div>
    {notice === "payment" && <p className="fiction-panel" role="status">Checkout could not start. Check your orders or try again.</p>}
    {capabilities.credits ? <div className="fiction-field-grid">
      {creditPacks.map((pack) => <section className="fiction-panel" key={pack.id}><h2>{pack.credits} credits</h2><p>A${pack.price.toFixed(2)} including GST</p><PurchaseButtons productId={pack.id} /></section>)}
    </div> : <p className="fiction-panel" role="status">Credit packs are not on sale at the moment. Credits you already hold remain available.</p>}
    <section className="fiction-panel">
      <h2>Recent credit activity</h2>
      {wallet?.entries.length ? wallet.entries.map((entry) => <div className="fiction-update" key={entry.id}><span>{creditLabel(entry.id)}</span><strong>{entry.delta > 0 ? "+" : ""}{entry.delta}</strong><time dateTime={entry.createdAt.toISOString()}>{entry.createdAt.toISOString().slice(0, 10)}</time></div>) : <p className="fiction-muted">No transactions yet.</p>}
    </section>
  </main>;
}
