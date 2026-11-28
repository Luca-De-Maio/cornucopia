import CheckoutForm from "@/components/CheckoutForm";
import SiteHeader from "@/components/SiteHeader";
import { PAYMENT_METHODS, WINDOWS, ZONES } from "@/lib/config";
import { listProducts } from "@/lib/data";
import { dateLabel } from "@/lib/format";
import { deliveryDates } from "@/lib/logic";

export const dynamic = "force-dynamic";

export default function CheckoutPage() {
  const dates = deliveryDates(new Date()).map((d) => ({ value: d, label: dateLabel(d) }));
  return (
    <>
      <SiteHeader ticker={false} />
      <main className="wrap" style={{ paddingTop: 24, paddingBottom: 48 }}>
        <h1>Tu pedido</h1>
        <CheckoutForm
          products={listProducts()}
          dates={dates}
          windows={WINDOWS}
          zones={ZONES}
          payments={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))}
        />
      </main>
    </>
  );
}
