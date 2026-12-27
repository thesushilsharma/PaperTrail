import { defineConfig } from "drizzle-kit";

// Load .env.local if not already populated in process.env
process.loadEnvFile?.(".env.local");

const unpooledUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!unpooledUrl) {
  throw new Error("DATABASE_URL_UNPOOLED (or DATABASE_URL) must be set.");
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: unpooledUrl,
  },
});
