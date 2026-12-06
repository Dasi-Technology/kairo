import type { Metadata, Viewport } from "next";
import "./globals.css";
import "../features/ap.css";
import "../features/suppliers-funds.css";
import "../features/automations.css";
import "./kairo-extended.css";
import { KairoProvider } from "@/components/KairoContext";
import { KairoShell } from "@/components/KairoShell";

export const metadata: Metadata = {
  title: "Kairo · Tesorería",
  description:
    "Plataforma financiera integral de tesorería, conciliación bancaria, rendiciones, cobranza y contabilidad para empresas en Chile.",
  icons: { icon: "/kairo.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-CL">
      <body>
        <KairoProvider>
          <KairoShell>{children}</KairoShell>
        </KairoProvider>
      </body>
    </html>
  );
}
