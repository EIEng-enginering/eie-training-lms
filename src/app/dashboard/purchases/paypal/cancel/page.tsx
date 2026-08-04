import { redirect } from "next/navigation";

export default function PayPalCancelPage() {
  redirect("/dashboard/purchases?paypal=cancelled");
}
