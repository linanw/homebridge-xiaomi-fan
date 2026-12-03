const fs = require('node:fs');
const path = require('node:path');

module.exports = api => {
  api.registerPlatform('XiaomiQaProbe', class {});
  if (!api.matter) return;
  const identity = api.hap.uuid.generate('xiaomifan/9844389210');
  const uuid = api.matter.uuid.generate('xiaomifan/' + identity);
  api.on('didFinishLaunching', () => {
    const start = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - start > 23000) clearInterval(timer);
      const wanted = (() => {
        const report = JSON.parse(fs.readFileSync(path.join(api.user.storagePath(),'state.json')));
        return report.power === 'on' ? report.speed_level : 0;
      })();
      try {
        const fan = await api.matter.getAccessoryState(uuid,'fanControl');
        const meta = await api.matter.getAccessoryState(uuid,'matterDeskPluginMetadata');
        const basic = await api.matter.getAccessoryState(uuid,'bridgedDeviceBasicInformation');
        if (fan?.percentCurrent !== wanted || meta?.state?.identity !== identity || !basic?.reachable || !basic?.uniqueId) return;
        clearInterval(timer);
        const store = path.join(api.user.storagePath(),'matter','1283445581FE','1283445581FE');
        const number = Number(fs.readFileSync(path.join(store,'root.parts.homebridge-aggregator.parts.' + uuid + '.__number__'),'utf8'));
        fs.writeFileSync(path.join(api.user.storagePath(),'fan.json'), JSON.stringify({identity:[identity,number,basic.uniqueId],level:wanted}));
      } catch {}
    },250);
    timer.unref();
  });
};
