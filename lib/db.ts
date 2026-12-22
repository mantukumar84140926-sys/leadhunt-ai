import { neon } from "@neondatabase/serverless";

/**
 * Create the Neon SQL client only when a request needs it.
 * This keeps next build safe before DATABASE_URL is configured.
 */
export function getSql() {
  const connectionString = process.env.LEADHUT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("LEADHUT_DATABASE_URL (or DATABASE_URL fallback) is not configured");
  }
  return neon(connectionString);
}
