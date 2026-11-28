import type { Metadata, Viewport } from "next";
import { BRAND } from "@/lib/config";
import { display, mono, serif } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: BRAND,
  description: "Verdura y fruta del Mercado Central, elegidas a mano y entregadas en ventanas de 2 horas.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F4F2F0" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" data-scroll-behavior="smooth" className={`${display.variable} ${serif.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
