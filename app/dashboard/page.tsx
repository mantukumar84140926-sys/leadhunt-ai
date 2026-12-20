import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardClient from "./dashboard-client";
import { getWorkspaceForSessionToken, SESSION_COOKIE } from "@/lib/account-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const jar = await cookies();
  const session = await getWorkspaceForSessionToken(jar.get(SESSION_COOKIE)?.value || "");
  if (!session) redirect("/login");
  return <DashboardClient />;
}
