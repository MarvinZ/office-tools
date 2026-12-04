"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { requireTenant } from "@/services/tenants";
import { inviteClientAdmin } from "@/lib/clerk-admin";
import { actionError } from "@/lib/action-error";

async function requireOrgAdmin() {
  const { orgRole } = await auth();
  if (orgRole !== "org:admin") throw new Error("Not authorized.");
}

export async function inviteTeamMemberAction(email: string, role: "org:admin" | "org:member" = "org:admin"): Promise<{ error?: string; success?: boolean }> {
  await requireOrgAdmin();
  const tenant = await requireTenant();

  const trimmed = email.trim();
  if (!trimmed) return actionError("emailRequired");

  try {
    await inviteClientAdmin(tenant.clerkOrgId, trimmed, role === "org:member" ? "org:member" : "org:admin");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to send invitation." };
  }

  revalidatePath("/team");
  return { success: true };
}
