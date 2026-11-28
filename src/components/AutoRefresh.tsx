"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Vuelve a pedir la página cada tanto, para que el estado del pedido se vea en vivo sin recargar a mano. */
export default function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
