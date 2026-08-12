"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { CollectionSchema } from "@/lib/schemas";
import Sidebar from "@/components/admin/Sidebar";
import { siteConfig } from "@/lib/site";
import { Menu } from "lucide-react";

export default function AdminShell({
  schemas,
  userEmail,
  children,
}: {
  schemas: CollectionSchema[];
  userEmail?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const openMobile = useCallback(() => {
    setCollapsed(false);
    setMobileOpen(true);
  }, []);

  const closeMobile = useCallback(() => {
    setMobileOpen(false);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, []);

  return (
    <div className="admin-shell">
      <div className="admin-mobile-topbar">
        {!mobileOpen && (
          <button
            type="button"
            className="admin-mobile-topbar-btn"
            onClick={openMobile}
            aria-label="Open menu"
          >
            <Menu size={22} />
          </button>
        )}
        <span className="admin-mobile-topbar-logo font-display">{siteConfig.admin.name}</span>
      </div>

      <Sidebar
        schemas={schemas}
        userEmail={userEmail}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onToggleCollapsed={toggleCollapsed}
        onClose={closeMobile}
      />

      <div className="admin-main">
        <main className="admin-content">{children}</main>
      </div>
    </div>
  );
}
