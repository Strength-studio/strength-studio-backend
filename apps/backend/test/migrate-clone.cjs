const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
module.exports = function migrateClone(api, migration) {
  for (const value of [api, migration]) {
    const u = new URL(value);
    if (
      !['127.0.0.1', 'localhost'].includes(u.hostname) ||
      !/^\/studio_[a-z0-9_]+(?:test|dashboard)_[a-z0-9]+$/.test(u.pathname)
    ) {
      throw new Error('Migrations require an isolated test clone');
    }
  }
  execFileSync(
    process.execPath,
    [
      require.resolve('prisma/build/index.js'),
      'migrate',
      'deploy',
      '--schema',
      resolve(__dirname, '../prisma/schema.prisma'),
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL: String(api),
        MIGRATION_DATABASE_URL: String(migration),
      },
      stdio: 'pipe',
    },
  );
};
