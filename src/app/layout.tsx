import type { Metadata } from "next";
import { ASSISTANT_CONFIG } from "@/config/assistant";
import "./globals.css";

export const metadata: Metadata = {
  title: `${ASSISTANT_CONFIG.name} — AI HUD Assistant`,
  description: `${ASSISTANT_CONFIG.name} cosmic HUD assistant powered by ${ASSISTANT_CONFIG.provider}.`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-cyan-400/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
