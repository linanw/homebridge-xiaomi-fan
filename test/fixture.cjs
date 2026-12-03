const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const miio = createRequire(path.join(process.env.XIAOMI_FIXTURE_PLUGIN, 'package.json'))('miio');
const observed = { power: 'off', speed_level: 55, natural_level: 0 };
const local = {...observed};
const token = '1234567890abcdef'.repeat(2);
miio.device = async options => {
  if (options.token !== token || options.address !== '192.0.2.21') throw Error('Wrong configured transport');
  return {
    id: 'miio:9844389210', miioModel: 'zhimi.fan.za1',
    management: {info: async () => ({mac: '02:01:00:47:ab:35'})}, defineProperty() {},
    _loadProperties: async () => {},
    miioProperties: () => local,
    poll: async () => Object.assign(local, observed, JSON.parse(fs.readFileSync(process.env.XIAOMI_FIXTURE_STATE, 'utf8'))),
    setProperty(key, value) { local[key] = value; },
    call: async (method, [value]) => {
      fs.appendFileSync(process.env.XIAOMI_FIXTURE_STATE + '.writes', JSON.stringify([method, value]) + '\n');
      if (method === 'set_power') observed.power = value;
      if (method === 'set_speed_level') observed.speed_level = value;
      return ['ok'];
    },
    destroy() {},
  };
};
