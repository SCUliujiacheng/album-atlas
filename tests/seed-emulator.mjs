// Only add bundled photography to a dedicated, empty Android test emulator.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const serial = process.env.ANDROID_SERIAL;
assert.match(serial || '', /^emulator-\d+$/);
const adb = (...args) => execFileSync(process.env.ADB || 'adb', ['-s', serial, ...args], {encoding:'utf8'}).trim();
assert.equal(adb('emu','avd','name').split(/\s/)[0], 'AtlasQA', 'Use a disposable test AVD named AtlasQA');
const dirs = ['Pictures/Forest', 'Pictures/Coast', 'DCIM/Camera', 'Pictures/Screenshots', 'Download'];
const root = mkdtempSync(join(tmpdir(),'photos-helper-qa-'));
for (const d of dirs) {
  assert.equal(adb('shell', 'if [ -d /sdcard/' + d + ' ]; then ls -A /sdcard/' + d + '; fi'), '', 'Expected an empty ' + d);
  mkdirSync(join(root, d), {recursive:true});
}
const demo = name => readFileSync(new URL('../assets/demo/' + name + '.jpg', import.meta.url));
for (const [d,name] of [['Pictures/Forest','forest-01'], ['Pictures/Coast','shore-01']]) {
  writeFileSync(join(root,d,'reference.jpg'),demo(name));
}
for (let i=0;i<64;i++) {
  const d = i===0 ? 'Download' : i<33 ? 'Pictures/Screenshots' : 'DCIM/Camera';
  const photo = i===45 ? Buffer.from('intentionally unreadable') :
    demo(i%5===0 ? 'city-03' : i%2===0 ? 'forest-01' : 'shore-01');
  writeFileSync(join(root,d,'fixture-'+i+'.jpg'),photo);
}
console.log(adb('push', join(root,'Pictures'),join(root,'DCIM'),join(root,'Download'),'/sdcard/'));
const uris = dirs.map(d => '/sdcard/'+d+'/*.jpg').join(' ');
console.log(adb('shell','for f in '+uris+'; do am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://$f >/dev/null; done; echo indexed'));
console.log('Local originals:',root);
