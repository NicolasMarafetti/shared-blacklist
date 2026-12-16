import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shared Blacklist — liste noire partagée pour WoW Forever",
  description:
    "Télécharge l'application Windows de Shared Blacklist, la liste noire commune à tous les joueurs de WoW Forever.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
