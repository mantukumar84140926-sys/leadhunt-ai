import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import DashboardClient from "./dashboard-client";
import { authOptions } from "@/lib/auth-options";
import { isWorkspaceMember } from "@/lib/workspace-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  const email = typeof user?.email === "string" ? user.email : "";
  const workspaceId = user
    ? (user as typeof user & { workspaceId?: string }).workspaceId
    : undefined;

  if (!email || !workspaceId || !(await isWorkspaceMember(email, workspaceId))) {
    redirect("/login");
  }
  return <DashboardClient />;
}
