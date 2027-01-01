import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

type AppDatabase = NeonHttpDatabase<typeof schema>;

declare global {
  // eslint-disable-next-line no-var
  var __sisperNeonClient: NeonQueryFunction<false, false> | undefined;
  // eslint-disable-next-line no-var
  var __sisperDrizzleDb: AppDatabase | undefined;
}

function resolveDatabaseUrl(): string {
  const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!url) {
    throw new Error(
      "Koneksi Neon gagal: variabel lingkungan DATABASE_URL belum dikonfigurasi."
    );
  }
  return url;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED);
}

export function getNeonSql(): NeonQueryFunction<false, false> {
  if (!globalThis.__sisperNeonClient) {
    globalThis.__sisperNeonClient = neon(resolveDatabaseUrl());
  }
  return globalThis.__sisperNeonClient;
}

export function getDb(): AppDatabase {
  if (!globalThis.__sisperDrizzleDb) {
    globalThis.__sisperDrizzleDb = drizzle(getNeonSql(), { schema });
  }
  return globalThis.__sisperDrizzleDb;
}

// Proxy singleton agar impor `db` aman saat `next build` sebelum env tersedia pada static analysis
export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export type { AppDatabase };
