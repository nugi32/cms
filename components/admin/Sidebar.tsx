"use client";

import {
  LayoutDashboard,
  PanelsTopLeft,
  Users,
  Code2,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Book,
  Shield,
  Server,
  Image,
  Menu,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { CollectionSchema } from "@/lib/schemas";
import { signOutAction } from "@/app/admin/actions";
import ThemeToggle from "@/components/ThemeToggle";

export default function Sidebar({
  schemas,
  userEmail,
}: {
  schemas: CollectionSchema[];
  userEmail?: string | null;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close the mobile drawer automatically whenever the route changes
  // (e.g. after tapping a nav link), so it doesn't stay open on the
  // next page.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <>
      {/* Mobile-only top bar: hamburger + logo. Hidden on desktop via CSS. */}
      <div className="admin-mobile-topbar">
        <button
          type="button"
          className="admin-mobile-topbar-toggle"
          onClick={() => {
            // Always open the drawer fully expanded on mobile, regardless
            // of whatever collapsed state the desktop sidebar was left in.
            setCollapsed(false);
            setMobileOpen(true);
          }}
          aria-label="Open menu"
        >
          <Menu size={20} />
        </button>
        <span className="admin-mobile-topbar-logo font-display">CMS Admin</span>
      </div>

      {/* Tap-to-close backdrop, only rendered while the drawer is open. */}
      {mobileOpen && (
        <div
          className="admin-sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`admin-sidebar${collapsed ? " collapsed" : ""}${
          mobileOpen ? " mobile-open" : ""
        }`}
      >
        <div className="admin-sidebar-top">
          <Link href="/admin" className="admin-sidebar-logo font-display">
            {collapsed ? "A" : "CMS Admin"}
          </Link>
          <button
            type="button"
            className="admin-sidebar-toggle admin-sidebar-toggle-desktop"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
          <button
            type="button"
            className="admin-sidebar-toggle admin-sidebar-toggle-mobile"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="admin-nav">
          {!collapsed && <span className="admin-nav-section-label">Overview</span>}
          <NavLink href="/admin" pathname={pathname} exact collapsed={collapsed} icon={<LayoutDashboard size={16} />} label="Dashboard" />
        </nav>

        <nav className="admin-nav">
          {!collapsed && <span className="admin-nav-section-label">Collections</span>}
          {schemas.map((s) => (
            <NavLink key={s.name} href={`/admin/${s.name}`} pathname={pathname} collapsed={collapsed} icon={<Server size={16} />} label={s.label} />
          ))}
        </nav>

        <nav className="admin-nav">
          {!collapsed && <span className="admin-nav-section-label">Developer</span>}
          <NavLink href="/admin/media" pathname={pathname} collapsed={collapsed} icon={<Image size={16} />} label="Media" />
          <NavLink href="/admin/api-routes" pathname={pathname} collapsed={collapsed} icon={<Code2 size={16} />} label="API Routes" />
          <NavLink href="/admin/cors" pathname={pathname} collapsed={collapsed} icon={<Shield size={16} />} label="CORS" />
        </nav>

        <nav className="admin-nav">
          {!collapsed && <span className="admin-nav-section-label">Account</span>}
          <NavLink href="/admin/users" pathname={pathname} collapsed={collapsed} icon={<Users size={16} />} label="Users" />
        </nav>

        <nav className="admin-nav">
          {!collapsed && <span className="admin-nav-section-label">Documentation</span>}
          <NavLink href="/admin/docs" pathname={pathname} collapsed={collapsed} icon={<Book size={16} />} label="Docs" />
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-sidebar-actions">
            <ThemeToggle className="btn-sm admin-sidebar-icon-btn" />
            <form action={signOutAction}>
              <button type="submit" className="admin-sidebar-icon-btn" aria-label="Sign out">
                <LogOut size={16} />
              </button>
            </form>
          </div>
          {!collapsed && userEmail && <div className="admin-sidebar-user">{userEmail}</div>}
        </div>
      </aside>
    </>
  );
}

function NavLink({
  href,
  pathname,
  exact = false,
  icon,
  label,
  collapsed = false,
}: {
  href: string;
  pathname: string;
  exact?: boolean;
  icon: React.ReactNode;
  label: string;
  collapsed?: boolean;
}) {
  const active = exact ? pathname === href : pathname.startsWith(href);
  return (
    <Link href={href} className={`admin-nav-link${active ? " active" : ""}${collapsed ? " collapsed" : ""}`}>
      <span className="admin-nav-link-icon">{icon}</span>
      {!collapsed && <span className="admin-nav-link-label">{label}</span>}
    </Link>
  );
}
