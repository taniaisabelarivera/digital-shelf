import { readFileSync } from "node:fs";
import { pool } from "../server/db.js";
import { hashPassword } from "../server/password.js";

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

try {
  await pool.query(read("schema.sql"));

  if (process.argv.includes("--seed")) {
    await pool.query(read("seed.sql"));
    const { rows } = await pool.query("select id from users where password_hash = 'placeholder'");
    for (const { id } of rows) {
      await pool.query("update users set password_hash = $1 where id = $2", [hashPassword("password123"), id]);
    }
    console.log("Demo logins: alex@csu.fullerton.edu / password123 (also bree@, cam@, dani@)");
  }
  console.log("Database ready (Supabase Postgres).");
} finally {
  await pool.end();
}