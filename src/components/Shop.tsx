"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/lib/cart";
import CartChat from "./CartChat";
import { MIN_ORDER } from "@/lib/config";
import { money, qtyLabel } from "@/lib/format";
import { quote } from "@/lib/logic";
import { tone } from "@/lib/look";
import type { Product } from "@/lib/types";
import puesto from "../../public/img/puesto.jpg";

/** Cómo se lee el precio en el cartelito: "$1.680 el kilo", "$1.210 la planta". */
function per(p: Product): string {
  if (p.unit === "kg") return "el kilo";
  if (p.unit === "maple") return "el maple";
  const pr = p.presentation.toLowerCase();
  if (pr.startsWith("atado")) return "el atado";
  if (pr.startsWith("planta")) return "la planta";
  if (pr.startsWith("bandeja")) return "la bandeja";
  if (pr.startsWith("paquete")) return "el paquete";
  if (pr.startsWith("docena")) return "la docena";
  if (/^\d+\s?g/.test(pr)) return `los ${pr}`;
  return "c/u";
}

function meta(p: Product): string {
  if (p.unit === "kg") return "Por kilo · se pesa al armar";
  if (p.unit === "maple") return "Maple de 30";
  if (!p.presentation || p.presentation === "unidad") return "Por unidad";
  return p.presentation;
}

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const catId = (c: string) => "cat-" + norm(c).replace(/[^a-z0-9]+/g, "-");

export default function Shop(props: { products: Product[]; canasta: { productId: number; qty: number }[]; photos: string[]; chat?: boolean }) {
  const { products, canasta, photos, chat } = props;
  const { cart, ready, setQty, addMany } = useCart();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<string | null>(null);
  const withPhoto = new Set(photos);
  const byTab = tab ? products.filter((p) => p.category === tab) : products;
  const visible = search.trim() ? byTab.filter((p) => norm(p.name).includes(norm(search.trim()))) : byTab;
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ product: byId.get(Number(id))!, qty }))
    .filter((l) => l.product);
  const q = quote(lines);
  const items = lines.length;
  const basketTotal = canasta.reduce((s, c) => s + Math.round((byId.get(c.productId)?.price ?? 0) * c.qty), 0);
  const categories = [...new Set(visible.map((p) => p.category))];
  const allCategories = [...new Set(products.map((p) => p.category))];

  return (
    <>
      <section className="feature basket" id="canasta">
        <Image src={puesto} alt="Puesto de verdura con tomates, ajos, alcauciles y hongos" fill sizes="100vw" />
        <div className="feature-copy">
          <p className="kicker">La más pedida · unos 13 kg para una semana</p>
          <h2>Canasta para dos</h2>
          <p className="basket-list">{canasta.map((c) => byId.get(c.productId)?.name).filter(Boolean).join(" · ")}</p>
          <p className="basket-price num">{money(basketTotal)}</p>
          <button className="btn line light" onClick={() => addMany(canasta)} data-testid="add-canasta" disabled={!ready}>
            Sumar la canasta
          </button>
        </div>
      </section>

      <div className="shop-head">
        <h2>Productos</h2>
        <input
          type="search"
          placeholder={`Buscar entre ${products.length} productos`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Buscar productos"
        />
      </div>
      <div className="filters">
        <nav className="tabs" aria-label="Categorías">
          {["Todo", ...allCategories].map((c) => (
            <button key={c} type="button" className={(tab ?? "Todo") === c ? "on" : ""} onClick={() => setTab(c === "Todo" ? null : c)}>
              {c}
            </button>
          ))}
        </nav>
      </div>

      {visible.length === 0 && (
        <p className="muted" style={{ padding: "24px 0" }}>
          No encontramos «{search}». Escribinos y lo buscamos en el Mercado.
        </p>
      )}

      {categories.map((cat) => {
        const list = visible.filter((p) => p.category === cat);
        return (
          <section key={cat}>
            {categories.length > 1 && (
              <div className="cat-title" id={catId(cat)}>
                <h3>{cat}</h3>
                <span>{list.length}</span>
              </div>
            )}
            <div className="grid">
              {list.map((p) => {
                const qty = cart[p.id] ?? 0;
                const photo = withPhoto.has(p.slug);
                return (
                  <article className={`prod ${qty ? "in" : ""}`} key={p.id} data-testid={`prod-${p.slug}`}>
                    <div className={`pic tone-${tone(p.slug)}`}>
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/productos/${p.slug}.jpg`} alt={p.name} loading="lazy" />
                      ) : (
                        <span className="big" aria-hidden="true">
                          {p.name}
                        </span>
                      )}
                    </div>
                    <h4 className="name">{p.name}</h4>
                    <p className="meta">{meta(p)}</p>
                    <div className="buy">
                      <span className="price num">
                        {money(p.price)} <i>{per(p)}</i>
                      </span>
                      <div className="stepper">
                        <button aria-label={`Quitar ${p.name}`} onClick={() => setQty(p.id, qty - p.step)} disabled={!ready || qty === 0}>
                          −
                        </button>
                        <span className={`q num ${qty ? "" : "zero"}`} data-testid={`qty-${p.slug}`}>
                          {qty ? qtyLabel(qty, p.unit) : "0"}
                        </span>
                        <button aria-label={`Agregar ${p.name}`} onClick={() => setQty(p.id, qty + p.step)} disabled={!ready}>
                          +
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      {chat && <CartChat onAdd={addMany} />}

      <div className="cartbar">
        <div className="inner">
          <div>
            <strong className="num" data-testid="subtotal">
              {money(q.subtotal)}
            </strong>{" "}
            <span className="note">
              {q.subtotal === 0
                ? `Envío gratis desde ${money(MIN_ORDER)}`
                : q.missingForFreeShipping > 0
                  ? `Te faltan ${money(q.missingForFreeShipping)} para el envío gratis (si no, ${money(q.shipping)})`
                  : "Envío gratis"}
            </span>
            <div className="bar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (q.subtotal / MIN_ORDER) * 100)}%` }} />
            </div>
          </div>
          {q.subtotal > 0 ? (
            <Link className="btn citrus" href="/checkout" data-testid="go-checkout">
              Ver pedido ({items})
            </Link>
          ) : (
            <a className="btn citrus" href="#canasta">
              Empezar
            </a>
          )}
        </div>
      </div>
    </>
  );
}
