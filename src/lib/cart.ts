"use client";
import { useCallback, useEffect, useState } from "react";

export type Cart = Record<number, number>;
const KEY = "verdu_cart_v1";

function read(): Cart {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Cart) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function write(c: Cart) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* sin almacenamiento: el carrito vive solo en memoria */
  }
}

export function useCart() {
  const [cart, setCart] = useState<Cart>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setCart(read());
    setReady(true);
  }, []);

  const update = useCallback((fn: (c: Cart) => Cart) => {
    setCart((prev) => {
      const next = fn(prev);
      write(next);
      return next;
    });
  }, []);

  const setQty = useCallback(
    (id: number, qty: number) =>
      update((c) => {
        const next = { ...c };
        if (qty <= 0) delete next[id];
        else next[id] = Math.round(qty * 100) / 100;
        return next;
      }),
    [update],
  );

  const addMany = useCallback(
    (items: { productId: number; qty: number }[]) =>
      update((c) => {
        const next = { ...c };
        for (const it of items) next[it.productId] = Math.round(((next[it.productId] ?? 0) + it.qty) * 100) / 100;
        return next;
      }),
    [update],
  );

  const clear = useCallback(() => update(() => ({})), [update]);

  return { cart, ready, setQty, addMany, clear };
}
