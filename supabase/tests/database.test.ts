import { PGlite } from 'npm:@electric-sql/pglite@0.6.3'

Deno.test('PostgreSQL enforces exercise roles, revision guards, audit and publication', async () => {
  const db = new PGlite()
  try {
    // Emulate only the Auth and publication primitives supplied by Supabase.
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      grant usage on schema auth to anon, authenticated, service_role;
      create publication supabase_realtime;
    `)
    const migrations = new URL('../migrations/', import.meta.url)
    const files: string[] = []
    for await (const entry of Deno.readDir(migrations)) {
      if (entry.isFile && entry.name.endsWith('.sql')) files.push(entry.name)
    }
    for (const file of files.sort()) await db.exec(await Deno.readTextFile(new URL(file, migrations)))
    await db.exec(await Deno.readTextFile(new URL('./database.test.sql', import.meta.url)))
  } finally {
    await db.close()
  }
})
