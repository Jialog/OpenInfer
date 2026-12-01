import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from './postgres.ts';
import { readdir } from 'node:fs/promises';
import { migrate } from '../src/database.ts';
test('runtime migrator initializes an empty database once and rejects changed applied SQL',async()=>{
 const db=await createDatabase(false);try{
  await Promise.all([migrate(db.pool),migrate(db.pool)]);
  const files=(await readdir(new URL('../migrations/',import.meta.url))).filter(name=>/^\d+.*\.sql$/.test(name)).sort();
  const applied=await db.pool.query('SELECT name FROM schema_migrations ORDER BY name');
  assert.deepEqual(applied.rows.map(row=>row.name),files);
  assert.equal((await db.pool.query('SELECT count(*) FROM requests')).rows[0].count,'0');
  await db.pool.query("UPDATE schema_migrations SET sha256='different'");
  await assert.rejects(migrate(db.pool),/Migration checksum mismatch/);
 }finally{await db.close();}
});
