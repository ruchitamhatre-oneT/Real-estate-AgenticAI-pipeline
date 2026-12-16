import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./assistant.css";
import Shell from "@/components/Shell";
import { provider } from "@/lib/ai/provider";

export const metadata: Metadata = { title: "Real Estate Intelligence" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell providerName={provider()?.name ?? "an unconfigured provider"}>{children}</Shell>
      </body>
    </html>
  );
}
