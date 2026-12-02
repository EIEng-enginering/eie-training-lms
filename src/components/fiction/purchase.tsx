import { startFictionCheckout } from "@/lib/fiction/commerce-actions";

export function PurchaseButtons({ productId, coupons = false }: { productId: string; coupons?: boolean }) {
  return <form action={startFictionCheckout.bind(null, productId)} className="fiction-actions">
    {coupons && <label>Coupon code<input name="coupon" maxLength={50} autoComplete="off" /></label>}
    <button className="fiction-button primary" name="method" value="paypal">PayPal</button>
    <button className="fiction-button outline" name="method" value="bank">Bank transfer</button>
  </form>;
}
