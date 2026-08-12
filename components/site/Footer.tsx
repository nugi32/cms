import Link from "next/link";
import { siteConfig } from "@/lib/site";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner font-mono">
        <span>{siteConfig.footerNote}</span>
        <Link href="/admin">Admin →</Link>
      </div>
    </footer>
  );
}
