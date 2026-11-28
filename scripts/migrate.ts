// Apply supabase/migrations/*.sql to SUPABASE_DB_URL. Run: npm run db:migrate
import { readdirSync, readFileSync, existsSync } from "node:fs";
import postgres from "postgres";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error("Set SUPABASE_DB_URL in .env.local (Supabase → Project Settings → Database → Connection string).");
  process.exit(1);
}
async function main() {
const sql = postgres(url!, { ssl: "require", max: 1 });
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  console.log(`applying ${f}`);
  await sql.unsafe(readFileSync(`supabase/migrations/${f}`, "utf8"));
}
const tables = await sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`;
console.log("public tables:", tables.map((t) => t.table_name).join(", "));
await sql.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
