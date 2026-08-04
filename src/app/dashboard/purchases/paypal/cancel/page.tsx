import { redirect } from "next/navigation";
import { cancelPendingPayPalOrder } from "@/lib/orders";
import { requireUser } from "@/lib/session";

export default async function PayPalCancelPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const orderId = params.orderId;

  if (orderId) {
    await cancelPendingPayPalOrder({
      orderId,
      userId: user.id,
    });
  }

  redirect("/dashboard/purchases?paypal=cancelled");
}
