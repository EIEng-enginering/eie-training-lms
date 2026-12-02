import { prisma } from "@/lib/prisma";
import { fictionSettings } from "@/lib/fiction/commerce";
import { recordFictionPayout, resolveFictionRefund, saveFictionCommerce } from "@/lib/fiction/commerce-actions";

const currency = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" });

export async function AdminCommerce({ notice }: { notice?: string }) {
  const [settings, requests, earnings, payouts] = await Promise.all([
    fictionSettings(prisma),
    prisma.fictionRefundRequest.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: "asc" }, take: 30 }),
    prisma.fictionEarning.groupBy({ by: ["authorId"], _sum: { cents: true }, orderBy: { authorId: "asc" }, take: 100 }),
    prisma.fictionPayout.groupBy({ by: ["authorId"], _sum: { cents: true }, orderBy: { authorId: "asc" }, take: 100 }),
  ]);
  const [orders, authors] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: requests.map(({ orderId }) => orderId) } },
      select: { id: true, orderReference: true, totalAud: true, user: { select: { username: true, fictionWallet: { select: { balance: true } } } }, items: { select: { productTitle: true, fictionCreditsSnapshot: true } } },
    }),
    prisma.fictionAuthor.findMany({ where: { userId: { in: earnings.map(({ authorId }) => authorId) } }, select: { userId: true, penName: true } }),
  ]);
  return <>
    <section className="fiction-panel" id="commerce">
      <div className="fiction-section-head"><h2>Fiction commerce</h2><strong>{settings?.salesEnabled ? "Paid access active" : "Free access"}</strong></div>
      <p className="fiction-muted">Every capability starts off. Turn each one on separately when its terms, payment checks and refund process are ready.
        Deployment payments are {process.env.ENABLE_FICTION_COMMERCE === "true" ? "allowed" : "switched off (ENABLE_FICTION_COMMERCE)"}.</p>
      {notice === "environment" && <p role="status">Fiction payments are disabled in the deployment configuration. Credit packs and e-book sales stay off.</p>}
      <form action={saveFictionCommerce} className="fiction-form">
        <fieldset className="fiction-checks-column"><legend>Paid capabilities</legend>
          <label><input type="checkbox" name="chapterLocksEnabled" defaultChecked={settings?.chapterLocksEnabled} /> Enable paid chapter locks (each title&apos;s free opening ends where you set it)</label>
          <label><input type="checkbox" name="creditSalesEnabled" defaultChecked={settings?.creditSalesEnabled} /> Enable credit pack purchases (A$5/50, A$15/150, A$30/300)</label>
          <label><input type="checkbox" name="bookSalesEnabled" defaultChecked={settings?.bookSalesEnabled} /> Enable paid e-books and whole-volume purchases</label>
          <label><input type="checkbox" name="payoutsEnabled" defaultChecked={settings?.payoutsEnabled} /> Enable author earnings and payout records</label>
        </fieldset>
        <button className="fiction-button primary">Save commerce settings</button>
      </form>
    </section>
    <section className="fiction-panel" id="refunds">
      <h2>Fiction refund requests</h2>
      {notice === "spent" && <p role="status">The wallet has too few credits to reverse this pack. Leave this request open for manual resolution or decline it with a reason.</p>}
      {notice === "unavailable" && <p role="status">The order is unavailable for a full refund.</p>}
      {requests.map((request) => {
        const order = orders.find(({ id }) => id === request.orderId);
        const credits = order?.items[0]?.fictionCreditsSnapshot;
        return <article className="fiction-community-entry" key={request.orderId}>
          <strong>{order?.orderReference ?? request.orderId}</strong> · {order?.items[0]?.productTitle} · {order && currency.format(Number(order.totalAud))}
          <p>{request.reason}</p>
          {credits && <p>Pack: {credits} credits · Current wallet: {order?.user.fictionWallet?.balance ?? 0} credits</p>}
          <form className="fiction-form" action={resolveFictionRefund.bind(null, request.orderId)}>
            <label>External refund reference or reason for declining<input name="reference" maxLength={300} required /></label>
            <div className="fiction-actions"><button className="fiction-button outline" name="decision" value="refund">Record full refund already issued</button><button className="fiction-button outline" name="decision" value="decline">Decline request</button></div>
          </form>
        </article>;
      })}
      {!requests.length && <p className="fiction-muted">No open refund requests.</p>}
    </section>
    <section className="fiction-panel">
      <h2>Author payouts</h2><p className="fiction-muted">Manual monthly records. The minimum payable balance is A$50.</p>
      {earnings.map(({ authorId, _sum }) => {
        const balance = (_sum.cents ?? 0) - (payouts.find((row) => row.authorId === authorId)?._sum.cents ?? 0);
        return <article className="fiction-community-entry" key={authorId}>
          <strong>{authors.find(({ userId }) => userId === authorId)?.penName}</strong> · {currency.format(balance / 100)} payable
          {settings?.payoutsEnabled && balance >= 5000 && <form className="fiction-form" action={recordFictionPayout.bind(null, authorId)}>
            <label>Transfer reference<input name="reference" maxLength={300} required /></label><button className="fiction-button outline">Record completed payout</button>
          </form>}
        </article>;
      })}
      {!earnings.length && <p className="fiction-muted">No earnings recorded.</p>}
    </section>
  </>;
}
