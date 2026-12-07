const fs = require('node:fs/promises')
const path = require('node:path')
const { withDangerousMod } = require('expo/config-plugins')

// These AndroidX classes are instantiated by reflection. R8 can otherwise
// keep their names while removing the no-argument constructors.
const rules = [
  '# WorkManager startup and input merging (Expo issue #52173)',
  '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
  '-keep class * extends androidx.work.InputMerger { <init>(); }',
].join('\n')

module.exports = function withAndroidRelease(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const proguardFile = path.join(config.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro')
      const existing = await fs.readFile(proguardFile, 'utf8')
      if (!existing.includes(rules)) {
        await fs.appendFile(proguardFile, '\n' + rules + '\n', 'utf8')
      }
      return config
    },
  ])
}
