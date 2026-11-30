const {
  mkdtempSync,
  cpSync,
  mkdirSync,
  readdirSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
// Upgrade tests construct the shipped historical schema themselves. They never
// depend on the caller's template database being at an obsolete migration.
module.exports = function migrateBaseline(
  api,
  migration,
  before = "20261129110000_m2_entitlement_verification",
) {
  for (const value of [api, migration]) {
    const u = new URL(value);
    if (
      !["127.0.0.1", "localhost"].includes(u.hostname) ||
      !/^\/studio_[a-z0-9_]+test_[a-z0-9]+$/.test(u.pathname)
    )
      throw Error("Isolated test database required");
  }
  const scratch = mkdtempSync(join(tmpdir(), "studio-migration-baseline-")),
    source = resolve(__dirname, "../prisma");
  try {
    cpSync(join(source, "schema.prisma"), join(scratch, "schema.prisma"));
    mkdirSync(join(scratch, "migrations"));
    for (const name of readdirSync(join(source, "migrations")))
      if (name === "migration_lock.toml" || name < before)
        cpSync(
          join(source, "migrations", name),
          join(scratch, "migrations", name),
          { recursive: true },
        );
    execFileSync(
      process.execPath,
      [
        require.resolve("prisma/build/index.js"),
        "migrate",
        "deploy",
        "--schema",
        join(scratch, "schema.prisma"),
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: String(api),
          MIGRATION_DATABASE_URL: String(migration),
        },
        stdio: "pipe",
      },
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};
