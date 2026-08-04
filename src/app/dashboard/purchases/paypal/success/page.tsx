import { redirect } from "next/navigation";
import { capturePayPalCheckout } from "@/lib/paypal";

export default async function PayPalSuccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const orderId = query.orderId;
  const token = query.token;

  if (!orderId || !token) {
    redirect("/dashboard/purchases?error=paypal_return");
  }

  try {
    await capturePayPalCheckout({
      localOrderId: orderId,
      payPalOrderId: token,
    });
    redirect("/dashboard/purchases?paypal=success");
  } catch {
    redirect("/dashboard/purchases?paypal=failed");
  }
}
