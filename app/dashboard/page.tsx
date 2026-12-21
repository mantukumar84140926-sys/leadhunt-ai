import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import DashboardClient from "./dashboard-client";
import { authOptions } from "@/lib/auth-options";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const workspaceId = (session?.user as (typeof session.user & { workspaceId?: string }) | undefined)?.workspaceId;
  if (!session?.user || !workspaceId) redirect("/login");
  return <DashboardClient />;
}
