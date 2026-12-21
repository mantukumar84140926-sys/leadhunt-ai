import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import DashboardClient from "./dashboard-client";
import { authOptions } from "@/lib/auth-options";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  const workspaceId = user
    ? (user as typeof user & { workspaceId?: string }).workspaceId
    : undefined;

  if (!user || !workspaceId) redirect("/login");
  return <DashboardClient />;
}
