import { attachMetadata } from './matterdesk/cluster.mjs'

const plugin = '@linanw/homebridge-xiaomi-fan'
const platform = 'xiaomifan'

function label(name) {
  let value = ''
  for (const char of name) {
    if (Buffer.byteLength(value + char) > 32) break
    value += char
  }
  return value
}

export async function registerFan(device, id) {
  const { api } = device
  const bridge = api.matter
  const identity = api.hap.uuid.generate('xiaomifan/' + id)
  const uuid = bridge.uuid.generate('xiaomifan/' + identity)
  let last = ''
  let changes = Promise.resolve()
  let state = { fanMode: 0, fanModeSequence: 0, percentCurrent: 0, percentSetting: 0 }
  const connected = () => device.fanDevice?.isFanConnected()
  const ensureConnected = () => {
    if (!connected()) throw new Error('Xiaomi fan is not connected')
    return device.fanDevice
  }
  async function power(on) {
    const fan = ensureConnected()
    if (fan.isPowerOn() === on) return
    if (await fan.setPowerOn(on) === false) throw new Error('Xiaomi fan rejected power change')
  }
  async function speed(percent) {
    const fan = ensureConnected()
    if (percent === null) return
    if (percent === 0) return power(false)
    if (fan.supportsFanSpeed() && fan.getRotationSpeed() !== percent) {
      if (await fan.setRotationSpeed(percent) === false) throw new Error('Xiaomi fan rejected speed change')
    }
    await power(true)
  }
  const accessory = {
    UUID: uuid, deviceType: bridge.deviceTypes.Fan, displayName: label(device.name),
    manufacturer: 'Xiaomi', model: label(device.fanDevice.getFanModel() || 'Fan'), serialNumber: id,
    context: { xiaomiDeviceId: id },
    clusters: { fanControl: state, bridgedDeviceBasicInformation: { reachable: !!connected() } },
    handlers: {
      fanControl: {
        fanModeChange: async ({ fanMode }) => {
          if (fanMode === state.fanMode && connected() && device.fanDevice.isPowerOn() === (fanMode !== 0)) return
          if (fanMode === 0) return power(false)
          await speed([0, 33, 66, 100, 100, 100, 100][fanMode] ?? 100)
        },
        percentSettingChange: async ({ percentSetting }) => {
          if (percentSetting === state.percentSetting && connected() &&
            device.fanDevice.isPowerOn() === (percentSetting !== 0)) return
          await speed(percentSetting)
        },
      },
    },
  }
  const update = (cluster, attributes) => bridge.updateAccessoryState(uuid, cluster, attributes)
  const metadata = attachMetadata(accessory, {
    directory: api.user.storagePath(), namespace: 'xiaomifan', identity, name: device.name,
    rooms: device.matterRooms, label, update, warn: () => device.logWarn('Could not refresh Matter device metadata.'),
  })
  await bridge.registerPlatformAccessories(plugin, platform, [accessory])
  const expires = Date.now() + 20000
  while ((await bridge.getAccessoryState(uuid, 'matterDeskPluginMetadata'))?.state?.identity !== identity) {
    if (Date.now() > expires) {
      metadata.stop()
      throw new Error('Xiaomi Fan Matter endpoint did not become ready')
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await metadata.start()
  return {
    report(reported) {
      changes = changes.then(async () => {
        const reachable = !!connected()
        if (reachable && reported) {
          const fan = device.fanDevice
          const active = fan.isPowerOn()
          const percent = active ? (fan.supportsFanSpeed() ? device.adjustToPercentageRange(fan.getRotationSpeed()) : 100) : 0
          state = {
            fanMode: active ? (percent <= 33 ? 1 : percent <= 66 ? 2 : 3) : 0,
            fanModeSequence: 0,
            percentCurrent: percent,
            percentSetting: percent,
          }
        }
        const projection = JSON.stringify([reachable, state])
        if (last === projection) return
        await update('bridgedDeviceBasicInformation', { reachable })
        await update('fanControl', state)
        last = projection
      }).catch(() => device.logWarn('Could not refresh Matter fan readings.'))
      return changes
    },
    stop: metadata.stop,
  }
}
