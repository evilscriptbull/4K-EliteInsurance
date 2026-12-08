import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { associates as associatesTable } from "@/lib/db/schema";

export interface Associate {
  id: string;
  name: string;
  email: string;
  active: boolean;
  passwordSetAt: Date | null;
  /** A flag only for now -- nothing enforces "admin" yet (see schema.ts). */
  role: "associate" | "admin";
}

/**
 * No in-memory fallback here, unlike leads/conversations — there's no safe
 * placeholder roster to invent if DATABASE_URL isn't configured. An empty
 * list means no one gets pinged/can claim, which is the honest behavior
 * (see lib/compliance/guardrails.ts — leastPrivilegeDataAccess).
 */
export async function listActiveAssociates(): Promise<readonly Associate[]> {
  const db = getDb();
  if (!db) {
    console.warn("[associates] DATABASE_URL not configured — no associates available.");
    return [];
  }
  return db.select().from(associatesTable).where(eq(associatesTable.active, true));
}

export async function getAssociate(id: string): Promise<Associate | null> {
  const db = getDb();
  if (!db) return null;
  const rows = await db.select().from(associatesTable).where(eq(associatesTable.id, id)).limit(1);
  return rows[0] ?? null;
}

/**
 * Called by /api/staff/complete-setup once updateUser() has actually
 * succeeded on /staff/set-password — this, not Supabase's own
 * email_confirmed_at/last_sign_in_at, is the real signal that someone
 * finished onboarding (see schema.ts's comment on `passwordSetAt` for why).
 */
export async function markPasswordSet(id: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.update(associatesTable).set({ passwordSetAt: new Date() }).where(eq(associatesTable.id, id));
}
