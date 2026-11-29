import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

/**
 * Creates a fresh, empty SQLite test database (prisma/test.db) from the Prisma schema.
 * The dev database (prisma/dev.db) is never touched.
 */
export default function setup() {
  for (const suffix of ["", "-journal"]) {
    rmSync(path.resolve(__dirname, "../prisma/test.db" + suffix), { force: true });
  }
  execSync("npx prisma db push --skip-generate", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
  });
}
