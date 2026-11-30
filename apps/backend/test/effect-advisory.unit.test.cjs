const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

test('Prisma-resolved Effect rejects adversarial string templates without blocking', { timeout: 10_000 }, () => {
  const prismaRequire = createRequire(require.resolve('prisma/package.json'));
  const configEntry = prismaRequire.resolve('@prisma/config');
  // Exercise GHSA-7589-6fvf-x4pw through the actual transitive dependency.
  // A separate process bounds the old matcher's CPU time if a future lock regresses.
  const result = execFileSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { createRequire } = require('node:module');
    const S = createRequire(process.argv[1])('effect/Schema');
    const schema = S.TemplateLiteral(S.String, ':', S.String, ':', S.String, 'X');
    assert.equal(S.decodeUnknownSync(schema)('one:two:threeX'), 'one:two:threeX');
    assert.equal(S.is(schema)(':'.repeat(25_000)), false);
    assert.equal(S.is(schema)(42), false);
    process.stdout.write('ok');
  `, configEntry], { encoding: 'utf8', timeout: 6_000, maxBuffer: 64 * 1024 });
  assert.equal(result, 'ok');
});
