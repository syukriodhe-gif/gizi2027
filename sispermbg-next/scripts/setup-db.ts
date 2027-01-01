import fs from "node:fs";
import path from "node:path";
import * as dotenv from "dotenv";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";
import { runIdempotentSeed } from "../src/db/seed";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const args = new Set(process.argv.slice(2));
  const isDeployMode = args.has("--deploy");
  const shouldSeed =
    args.has("--with-seed") ||
    process.env.RUN_DB_SEED?.toLowerCase() === "true" ||
    !isDeployMode;

  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "";

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL_UNPOOLED atau DATABASE_URL tidak ditemukan di Environment Variables."
    );
  }

  const sql = neon(connectionString);
  const ping = await sql`SELECT NOW() AS server_time`;
  console.log(`[setup-db] Koneksi Neon OK (${String(ping[0]?.server_time ?? "")}).`);

  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  const journalFile = path.join(migrationsFolder, "meta", "_journal.json");

  if (!fs.existsSync(journalFile)) {
    throw new Error(
      "Folder migrasi ./drizzle/meta/_journal.json belum ada. Jalankan `npm run db:generate` lalu commit folder drizzle/ ke Git."
    );
  }

  const db = drizzle(sql);
  console.log("[setup-db] Menjalankan migrasi skema...");
  await migrate(db, { migrationsFolder });
  console.log("[setup-db] Migrasi skema selesai.");

  if (shouldSeed) {
    const result = await runIdempotentSeed(connectionString);
    console.log(
      result.skipped
        ? `[setup-db] Seed dilewati (${result.seedKey} sudah tercatat).`
        : `[setup-db] Seed awal selesai (${result.seedKey}).`
    );
  } else {
    console.log(
      "[setup-db] Mode deploy: seed dilewati (aktifkan RUN_DB_SEED=true bila ingin seed awal otomatis)."
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[setup-db] Gagal:", err);
    process.exit(1);
  });
