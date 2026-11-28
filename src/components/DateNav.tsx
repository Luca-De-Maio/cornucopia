import Link from "next/link";
import { orderDates } from "@/lib/data";
import { dateLabel } from "@/lib/format";
import { deliveryDates } from "@/lib/logic";

/** Fecha elegida por ?fecha=, o el próximo reparto. */
export function pickDate(fecha?: string): string {
  if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) return fecha;
  return deliveryDates(new Date(), 1)[0];
}

export default function DateNav({ current, base }: { current: string; base: string }) {
  const dates = [...new Set([...deliveryDates(new Date(), 2), ...orderDates(), current])].sort().reverse();
  return (
    <div className="dates">
      {dates.map((d) => (
        <Link key={d} href={`${base}?fecha=${d}`} className={d === current ? "on" : ""}>
          {dateLabel(d)}
        </Link>
      ))}
    </div>
  );
}
