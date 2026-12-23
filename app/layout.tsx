import Link from "next/link";
import { Bricolage_Grotesque } from "next/font/google";
import "./globals.css";

const font = Bricolage_Grotesque({ subsets: ["latin"] });
export const metadata = { title: "Bandmates" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={font.className}>
        <header>
          <Link href="/">Bandmates</Link>
          <Link href="/profile">My profile</Link>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
