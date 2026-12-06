// Metadata only. No account rows or values belong in the portable inventory.
async function schemaInventory(db) {
  const tables = await db.$queryRaw`
    SELECT n.nspname || '.' || c.relname AS name,
      jsonb_agg(a.attname ORDER BY a.attnum) AS columns
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname IN ('public', 'commission_private')
      AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      AND a.attnum > 0 AND NOT a.attisdropped
    GROUP BY n.nspname, c.relname ORDER BY n.nspname, c.relname`;
  const foreignKeys = await db.$queryRaw`
    SELECT ns.nspname || '.' || src.relname AS source,
      nt.nspname || '.' || dst.relname AS target,
      ARRAY(SELECT a.attname FROM unnest(f.conkey) WITH ORDINALITY k(num, pos)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = src.oid AND a.attnum = k.num
        ORDER BY k.pos) AS columns,
      ARRAY(SELECT a.attname FROM unnest(f.confkey) WITH ORDINALITY k(num, pos)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = dst.oid AND a.attnum = k.num
        ORDER BY k.pos) AS "targetColumns",
      f.confdeltype::text AS "deleteAction"
    FROM pg_catalog.pg_constraint f
    JOIN pg_catalog.pg_class src ON src.oid = f.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid = src.relnamespace
    JOIN pg_catalog.pg_class dst ON dst.oid = f.confrelid
    JOIN pg_catalog.pg_namespace nt ON nt.oid = dst.relnamespace
    WHERE f.contype = 'f' AND ns.nspname IN ('public', 'commission_private')
    ORDER BY source, target, f.conname`;
  return { tables, foreignKeys };
}
module.exports = { schemaInventory };
