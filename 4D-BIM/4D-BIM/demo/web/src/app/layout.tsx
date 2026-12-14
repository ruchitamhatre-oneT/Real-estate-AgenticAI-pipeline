import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/globals.css";
import { Providers } from "./providers";
import { DemoHeader } from "@/components/layout/DemoHeader";
import { APP_NAME, BASE_PATH } from "@/lib/config";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Interactive 4D construction progress demo: BIM model colored by schedule status",
  icons: { icon: `${BASE_PATH}/favicon.svg` },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <div className="flex h-screen flex-col">
            <DemoHeader />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
          </div>
        </Providers>
      </body>
    </html>
  );
}
