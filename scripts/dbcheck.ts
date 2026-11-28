// Quick Supabase check with the configured server key (no secrets printed).
import { existsSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
import { createClient } from "@supabase/supabase-js";
async function main() {
  const c = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const id = crypto.randomUUID();
  const ins = await c.from("projects").insert({ id, title: "dbcheck" });
  console.log("insert projects:", ins.error?.message ?? "ok");
  const sel = await c.from("projects").select("id").eq("id", id);
  console.log("select:", sel.error?.message ?? `${sel.data?.length} row`);
  const up = await c.storage.from("snippets").upload(`dbcheck/${id}.txt`, new Blob(["x"]), { contentType: "text/plain" });
  console.log("storage upload:", up.error?.message ?? "ok");
  await c.storage.from("snippets").remove([`dbcheck/${id}.txt`]);
  await c.from("projects").delete().eq("id", id);
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const a = await anon.from("projects").select("id").limit(1);
  console.log("anon read (should be 0 rows / blocked by RLS):", a.error?.message ?? `${a.data?.length} rows`);
}
main();
