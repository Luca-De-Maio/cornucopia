import type { PaymentMethod, Status } from "./config";

export type Unit = "kg" | "unidad" | "maple";
export type Storage = "frio" | "ambiente" | "fragil";

export interface Product {
  liters_per_kg?: number;
  crush?: 1 | 2 | 3;
  pick_order?: number;
  id: number;
  slug: string;
  name: string;
  category: string;
  unit: Unit;
  /** De a cuánto se pide (0,5 kg, 1 unidad). */
  step: number;
  /** Kilos estimados por unidad de venta (1 para kg). */
  est_kg: number;
  /** Cuántas unidades de venta trae un bulto del Mercado Central. */
  bulto_qty: number;
  bulto_label: string;
  /** Cómo se entrega lo que va por unidad: "atado", "bandeja 125 g", "planta ≈ 350 g". */
  presentation: string;
  storage: Storage;
  supplier: string;
  price: number;
  active: number;
  sort: number;
}

export interface Customer {
  id: number;
  phone: string;
  name: string;
  address: string;
  zone: string;
  /** Cuándo alguien del negocio verificó por WhatsApp que el número es del cliente. Sin esto no se usa saldo. */
  verified_at: string | null;
}

export interface Order {
  id: number;
  number: string;
  token: string;
  customer_id: number;
  /** Nombre de contacto del pedido (o el del cliente en pedidos viejos). */
  name: string;
  phone: string;
  customer_verified_at: string | null;
  address: string;
  zone: string;
  delivery_date: string;
  delivery_window: string;
  notes: string;
  status: Status;
  payment_method: PaymentMethod;
  subtotal: number;
  shipping: number;
  credit_applied: number;
  total: number;
  adjustment: number;
  route_order: number | null;
  created_at: string;
  substitution: "reintegrar" | "reemplazar";
  expires_at: string | null;
  delivered_at: string | null;
  terms_version: string | null;
  invoice_number: string | null;
  parent_id: number | null;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  name: string;
  unit: Unit;
  storage: Storage;
  price: number;
  qty: number;
  amount: number;
  real_kg: number | null;
  adjustment: number;
}
