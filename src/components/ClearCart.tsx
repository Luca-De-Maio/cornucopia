"use client";
import { useEffect } from "react";

/** Vacía el carrito una vez que el pedido quedó guardado. */
export default function ClearCart() {
  useEffect(() => {
    try {
      localStorage.removeItem("verdu_cart_v1");
    } catch {
      /* nada que limpiar */
    }
  }, []);
  return null;
}
