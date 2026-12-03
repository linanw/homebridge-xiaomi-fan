const { readFile } = require('fs').promises;
const { isIP } = require('net');
const { join } = require('path');
const { HomebridgePluginUiServer } = require('@homebridge/plugin-ui-utils');

const asId = value => {
  const text = Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && /^[a-z0-9][a-z0-9._:-]{0,95}$/i.test(text) &&
    !/^(unknown|null|undefined)$/i.test(text) ? text : null;
};

function asMac(value) {
  if (typeof value !== 'string' ||
    !/^(?:[a-f0-9]{12}|[a-f0-9]{2}([:-])(?:[a-f0-9]{2}\1){4}[a-f0-9]{2})$/i.test(value)) {
    return null;
  }
  const parts = value.replace(/[:-]/g, '').toLowerCase().match(/../g);
  return parts.join(':');
}

async function readInventory(configPath, storagePath) {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const fans = (config.platforms || []).filter(platform => platform.platform === 'xiaomifan').flatMap(platform => [
    ...(Array.isArray(platform.devices) ? platform.devices : []),
    ...(Array.isArray(platform.fans) ? platform.fans : []),
  ]);
  return Promise.all(fans.filter(fan => fan && typeof fan === 'object').map(async fan => {
    const ip = typeof fan.ip === 'string' && isIP(fan.ip) ? fan.ip : null;
    let cached = {};
    if (ip && typeof fan.token === 'string' && /^[a-f0-9]{32}$/i.test(fan.token)) {
      const directory = typeof fan.prefsDir === 'string' && fan.prefsDir
        ? fan.prefsDir : join(storagePath, '.xiaomiFan');
      const filename = join(directory, `info_${ip.replace(/\./g, '')}_${fan.token}`);
      try {
        cached = JSON.parse(await readFile(filename, 'utf8')) || {};
      } catch {
        // A missing or unreadable cache still leaves the configured ID and IP.
        // The cache path includes the token, so do not log it.
      }
    }
    return {
      name: typeof fan.name === 'string' && fan.name.trim() ? fan.name : 'Xiaomi fan',
      id: asId(cached.deviceId) || asId(fan.deviceId),
      ip,
      mac: asMac(cached.mac),
    };
  }));
}

class XiaomiFanUi extends HomebridgePluginUiServer {
  constructor() {
    super();
    this.onRequest('/device-network', async () => {
      try {
        return await readInventory(this.homebridgeConfigPath, this.homebridgeStoragePath);
      } catch {
        throw new Error('Could not read Xiaomi Fan configuration.');
      }
    });
    this.ready();
  }
}

new XiaomiFanUi();
