const { readFile, appendFile } = require('node:fs/promises');
const { join } = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

const rules = `# Expo services & pickers / filesystem reflection
-keep @interface expo.modules.kotlin.services.ServiceInterface { *; }
-keep class expo.modules.imageloader.** { *; }
-keep class expo.modules.imagepicker.** { *; }
-keep class expo.modules.documentpicker.** { *; }
-keep class expo.modules.filesystem.** { *; }`;

module.exports = function withUploadProguard(config) {
  return withDangerousMod(config, ['android', async (mod) => {
    const path = join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
    const contents = await readFile(path, 'utf8');
    if (!contents.includes(rules)) await appendFile(path, `\n${rules}\n`);
    return mod;
  }]);
};
