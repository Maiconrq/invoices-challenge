import { readFileSync } from "node:fs";
import { join } from "node:path";

function loadEnvLocal(): void {
  if (process.env.DATABASE_URL) return;

  const envPath = join(process.cwd(), ".env.local");
  const content = readFileSync(envPath, "utf8");

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;

    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

function parseStatements(schema: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;

  for (let i = 0; i < schema.length; i++) {
    if (schema[i] === "$" && schema[i + 1] === "$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      i += 1;
      continue;
    }

    if (!inDollarQuote && schema[i] === ";") {
      const statement = current.trim();
      if (statement.length > 0) {
        statements.push(statement);
      }
      current = "";
      continue;
    }

    current += schema[i];
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }

  return statements;
}

async function main(): Promise<void> {
  loadEnvLocal();

  const { sql } = await import("../lib/db");

  const schemaPath = join(process.cwd(), "lib/schema.sql");
  const schema = readFileSync(schemaPath, "utf8");
  const statements = parseStatements(schema);

  for (const statement of statements) {
    await sql.query(statement);
    console.log(`OK: ${statement.split("\n")[0]}`);
  }

  console.log("Migration complete.");
}

main().catch((error: unknown) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
