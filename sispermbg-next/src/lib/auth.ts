import crypto from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sppgProfiles, users } from "@/db/schema";

export type SessionRole = "USER" | "ADMIN";

export interface ActiveWorkspaceContext {
  userId: string;
  email: string;
  displayName: string;
  role: SessionRole;
  sppgId: string;
  namaLembaga: string;
}

const SESSION_COOKIE_NAME = "sisper_session";

function verifySignedSessionCookie(rawValue: string | undefined): {
  userId: string;
  role: SessionRole;
} | null {
  if (!rawValue) return null;
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) return null;

  const [payloadB64, sigB64] = rawValue.split(".");
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as { userId?: string; role?: SessionRole; exp?: number };
    if (!parsed.userId || !parsed.exp || Date.now() > parsed.exp) return null;
    return {
      userId: parsed.userId,
      role: parsed.role === "ADMIN" ? "ADMIN" : "USER",
    };
  } catch {
    return null;
  }
}

export const SOLE_ADMIN_EMAIL = "syukriyusuf00@gmail.com";

export function isAdminRole(ctx: ActiveWorkspaceContext): boolean {
  return (
    ctx.role === "ADMIN" &&
    ctx.email.toLowerCase().trim() === SOLE_ADMIN_EMAIL
  );
}

/**
 * Resolves the active user & SPPG profile context strictly via verified HMAC session cookie
 * (when configured) or falls back to the primary seeded SPPG profile for single-tenant setup.
 */
export async function getActiveWorkspaceContext(): Promise<ActiveWorkspaceContext> {
  const cookieStore = await cookies();
  const signed = verifySignedSessionCookie(
    cookieStore.get(SESSION_COOKIE_NAME)?.value
  );

  if (signed) {
    const [matched] = await db
      .select({
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        sppgId: sppgProfiles.id,
        namaLembaga: sppgProfiles.namaLembaga,
      })
      .from(users)
      .innerJoin(sppgProfiles, eq(sppgProfiles.ownerUserId, users.id))
      .where(eq(users.id, signed.userId))
      .limit(1);

    if (matched) {
      return {
        userId: matched.userId,
        email: matched.email,
        displayName: matched.displayName,
        role: matched.role,
        sppgId: matched.sppgId,
        namaLembaga: matched.namaLembaga,
      };
    }
  }

  const [primary] = await db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      sppgId: sppgProfiles.id,
      namaLembaga: sppgProfiles.namaLembaga,
    })
    .from(sppgProfiles)
    .innerJoin(users, eq(users.id, sppgProfiles.ownerUserId))
    .limit(1);

  if (primary) {
    return {
      userId: primary.userId,
      email: primary.email,
      displayName: primary.displayName,
      role: primary.role,
      sppgId: primary.sppgId,
      namaLembaga: primary.namaLembaga,
    };
  }

  const ownerEmail = (process.env.DEFAULT_OWNER_EMAIL || "admin@sppg.local")
    .trim()
    .toLowerCase();
  const defaultName =
    process.env.DEFAULT_SPPG_NAME?.trim() || "SPPG Muna Barat Sawerigadi Ondoke";

  await db
    .insert(users)
    .values({
      email: ownerEmail,
      displayName: "Administrator Utama SPPG",
      role: "ADMIN",
      approvalStatus: "aktif",
      approvedAt: new Date(),
      approvedBy: "auto_bootstrap",
    })
    .onConflictDoNothing({ target: users.email });

  const [owner] = await db
    .select()
    .from(users)
    .where(eq(users.email, ownerEmail))
    .limit(1);

  await db
    .insert(sppgProfiles)
    .values({
      ownerUserId: owner.id,
      idSppg: "SPPG-001",
      namaLembaga: defaultName,
      kabKota: "Muna Barat",
      provinsi: "Sulawesi Tenggara",
    })
    .onConflictDoNothing({ target: sppgProfiles.ownerUserId });

  const [profile] = await db
    .select()
    .from(sppgProfiles)
    .where(eq(sppgProfiles.ownerUserId, owner.id))
    .limit(1);

  return {
    userId: owner.id,
    email: owner.email,
    displayName: owner.displayName,
    role: owner.role,
    sppgId: profile.id,
    namaLembaga: profile.namaLembaga,
  };
}
