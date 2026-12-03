const { fork } = require('child_process');
const debugFree = { ...process.env, DEBUG: '' };
const tokenPattern = /^[a-f0-9]{32}$/i;
const regions = new Set(['cn', 'de', 'ru', 'sg', 'tw', 'us']);

function resolveCloudTokens(account, deviceIds) {
  if (!account || !account.username || !account.password || !regions.has(account.region || 'sg') || !deviceIds.length) {
    return Promise.resolve({});
  }
  return new Promise((resolve, reject) => {
    const child = fork(__filename, ['--lookup'], {
      env: debugFree,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    const timer = setTimeout(() => child.kill(), 30000);
    child.once('message', result => {
      if (result && typeof result === 'object') resolve(result);
      else reject(new Error('Xiaomi Cloud token lookup failed'));
      child.kill();
    });
    child.once('error', () => reject(new Error('Xiaomi Cloud token lookup could not start')));
    child.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('Xiaomi Cloud token lookup did not complete'));
    });
    child.send({
      username: account.username, password: account.password, region: account.region || 'sg', deviceIds,
    }, error => {
      if (error) child.kill();
    });
  });
}

if (process.argv[2] === '--lookup' && process.send) {
  process.once('message', async ({username, password, region, deviceIds}) => {
    try {
      const { miCloudProtocol } = require('node-mihome');
      await miCloudProtocol.login(username, password);
      const devices = await miCloudProtocol.getDevices(deviceIds, {country: region});
      const tokens = Object.fromEntries(devices.filter(device => deviceIds.includes(String(device.did))
        && tokenPattern.test(device.token)).map(device => [String(device.did), device.token]));
      miCloudProtocol.logout();
      process.send(tokens);
    } catch {
      process.send(null);
    }
  });
}

module.exports = { resolveCloudTokens, tokenPattern };
