const assert = require('node:assert/strict');
const {spawn, execFileSync, fork} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function port() {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const found = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return found;
}

async function running(prefix, dir, onlyOld) {
  const root = path.join(prefix, 'node_modules');
  const plugin = path.join(root, '@linanw/homebridge-xiaomi-fan');
  const probe = path.join(dir, 'fan.json');
  await fs.rm(probe, {force: true});
  const config = JSON.parse(await fs.readFile(path.join(dir, 'config.json')));
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'fixture.cjs'), path.join(root, 'homebridge/bin/homebridge.js'),
    '-P', root, '-U', dir, '-I', '-D', '-T', '--strict-plugin-resolution'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {...process.env, XIAOMI_FIXTURE_PLUGIN: plugin, XIAOMI_FIXTURE_STATE: path.join(dir, 'state.json')},
  });
  let log = '';
  child.stdout.on('data', text => { log += text; });
  child.stderr.on('data', text => { log += text; });
  const finished = once(child, 'exit');
  try {
    for (let i = 0; i < 42; i++) {
      const hap = await fetch('http://127.0.0.1:' + config.bridge.port + '/accessories')
        .then(r => r.ok ? r.json() : null).catch(() => null);
      const matter = !onlyOld && await fs.readFile(probe).then(JSON.parse).catch(() => null);
      if (hap?.accessories.length === 2 && (onlyOld || matter)) {
        return {hap: hap.accessories.map(row => [row.aid, row.services.map(service =>
          [service.iid, service.type, service.characteristics.map(ch => [ch.iid,ch.type])])]), matter};
      }
      if (child.exitCode !== null) break;
      await delay(250);
    }
    throw new Error(log.split('\n').slice(-45).join('\n'));
  } finally {
    child.kill('SIGTERM');
    await finished;
  }
}

async function checkUi(prefix, storage) {
  const env = {...process.env, HOMEBRIDGE_STORAGE_PATH: storage, HOMEBRIDGE_CONFIG_PATH: path.join(storage,'config.json')};
  const entry = path.join(prefix, 'node_modules/@linanw/homebridge-xiaomi-fan/homebridge-ui/server.js');
  const child = fork(entry, [], {silent: true, env});
  try {
    const [ready] = await once(child, 'message');
    assert.equal(ready.action, 'ready');
    child.send({action:'request',path:'/device-network',requestId:1});
    const [reply] = await once(child, 'message');
    assert.deepEqual(reply.payload.data,[{name:'Fixture fan',id:'9844389210',ip:'192.0.2.21',mac:'02:01:00:47:ab:35'}]);
  } finally {
    child.kill();
  }
}

async function main(archive) {
  assert.ok(archive);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'xiaomifan-qa-'));
  try {
    const storage = path.join(dir,'storage');
    const prefix = path.join(dir,'test');
    await fs.mkdir(storage);
    const config = {
      bridge: {name:'QA Fan', username:'12:83:44:55:81:FE', port:await port(), pin:'382-85-210', bind:['lo']},
      platforms: [{platform:'xiaomifan', devices:[{name:'Fixture fan',ip:'192.0.2.21',token:'1234567890abcdef'.repeat(2),pollingInterval:1}],
        matterRooms:[{key:'study',label:'Study'}]}, {platform:'XiaomiQaProbe'}],
    };
    await fs.writeFile(path.join(storage,'config.json'), JSON.stringify(config));
    await fs.writeFile(path.join(storage,'state.json'), '{}');
    // The older public package contains an embedded credential. QA uses the same
    // HAP path from this tarball with Matter disabled, without loading that credential.
    execFileSync('npm',['install','--prefix',prefix,'--ignore-scripts','--no-audit','--no-fund','homebridge@2.4.0',path.resolve(archive)], {stdio:'pipe'});
    const probe = path.join(prefix, 'node_modules/homebridge-xiaomifan-probe');
    await fs.mkdir(probe);
    await fs.writeFile(path.join(probe,'package.json'), JSON.stringify({name:'homebridge-xiaomifan-probe',version:'1.0.0',
      keywords:['homebridge-plugin'],main:'probe.cjs',engines:{homebridge:'2.4.0'}}));
    await fs.copyFile(path.join(__dirname,'probe.cjs'),path.join(probe,'probe.cjs'));
    const legacy = await running(prefix,storage,true);
    config.bridge.matter = {enabled:true,port:await port()};
    await fs.writeFile(path.join(storage,'config.json'), JSON.stringify(config));
    const first = await running(prefix,storage,false);
    await fs.writeFile(path.join(storage,'state.json'), '{"power":"on","speed_level":73}');
    const second = await running(prefix,storage,false);
    assert.deepEqual(legacy.hap,first.hap);
    assert.deepEqual(first.hap,second.hap);
    assert.deepEqual(first.matter.identity,second.matter.identity);
    assert.equal(first.matter.level,0);
    assert.equal(second.matter.level,73);
    assert.equal(await fs.stat(path.join(storage,'state.json.writes')).catch(() => null),null);
    await checkUi(prefix, storage);
    console.log('Packaged Xiaomi Fan ran in Homebridge with stable HomeKit and Matter identities, live telemetry, and sanitized device panel IPC.');
  } finally {
    await fs.rm(dir,{force:true,recursive:true});
  }
}

main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1});
