import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getAllSchemas } from "@/lib/cms-service";
import AdminShell from "@/components/admin/AdminShell";
import SignOutButton from "@/components/admin/SignOutButton";
import ThemeToggle from "@/components/ThemeToggle";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session) redirect("/admin/login");

  const schemas = getAllSchemas();

  return (
    <AdminShell schemas={schemas} userEmail={session.user?.email}>
      {children}
    </AdminShell>
  );
}
