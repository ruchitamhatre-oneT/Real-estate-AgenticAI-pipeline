import "./globals.css";
import Shell from "@/components/Shell";

export const metadata = { title: "Real Estate Intelligence" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
