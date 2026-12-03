const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { resolveCloudTokens } = require('../lib/cloud-token');

test('cloud lookup skips incomplete optional configuration', async () => {
  assert.deepEqual(await resolveCloudTokens(undefined, ['123']), {});
  assert.deepEqual(await resolveCloudTokens({username: 'fixture', password: 'fixture', region: 'xx'}, ['123']), {});
  assert.deepEqual(await resolveCloudTokens({username: 'fixture', password: 'fixture'}, []), {});
});

test('cloud lookup sends configured credentials privately and returns only requested device tokens', t => {
  const dir = mkdtempSync(join(tmpdir(), 'xiaomi-cloud-qa-'));
  t.after(() => rmSync(dir, {force: true, recursive: true}));
  const stub = join(dir, 'stub.cjs');
  writeFileSync(stub, `
    const assert = require('node:assert/strict');
    const mod = require('node:module');
    const load = mod._load;
    mod._load = function(name, ...args) {
      if (name !== 'node-mihome') return load.call(this, name, ...args);
      assert.equal(process.env.DEBUG, '');
      return {miCloudProtocol: {
        async login(user, password) { assert.deepEqual([user,password],['fixture-user','fixture-password']); },
        async getDevices(ids, {country}) {
          assert.deepEqual(ids,['1844674407370955161','99']); assert.equal(country,'sg');
          return [
            {did:'1844674407370955161',token:'a'.repeat(32),extraSecret:'must-not-expose'},
            {did:'99',token:'invalid'},
            {did:'100',token:'b'.repeat(32)},
          ];
        },
        logout() {},
      }};
    };
  `);
  const caller=join(dir,'caller.cjs');
  writeFileSync(caller,`
    const lookup=require(${JSON.stringify(resolve(__dirname, '../lib/cloud-token'))});
    lookup.resolveCloudTokens({username:'fixture-user',password:'fixture-password'},['1844674407370955161','99'])
      .then(tokens=>console.log(JSON.stringify(tokens))).catch(()=>process.exit(1));
  `);
  const result=execFileSync(process.execPath,['-r',stub,caller],{
    env:{...process.env,DEBUG:'*'},encoding:'utf8',timeout:10000,
  });
  assert.deepEqual(JSON.parse(result),{'1844674407370955161':'a'.repeat(32)});
});
