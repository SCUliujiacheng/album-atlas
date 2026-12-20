import test from 'node:test';
import assert from 'node:assert/strict';
import { saveToDownloads } from '../src/android.js';
import { exportAlbums } from '../src/archive.js';
import { unzipSync } from '../vendor/fflate.mjs';

const MiB = 1024 * 1024;
const groups = [{name: '旅行', photoIds: [1]}];
const photo = blob => ({id: 1, name: '原图.jpg', blob});

test('Android receives ordered, bounded writes including ZIP directory and intact original', async () => {
  const pixels = Uint8Array.from({length: 2 * MiB + 11}, (_, i) => (i * 17 + 3) % 251);
  const writes = [];
  let sent = 0, sending = false, finished = false;
  const reads = [];
  class TrackedBlob extends Blob {
    slice(start, end) {
      assert.equal(sending, false);
      assert.ok(sent >= start, 'previous source chunks must be acknowledged before reading more');
      reads.push([start, end]);
      return super.slice(start, end);
    }
  }
  await saveToDownloads(async write => {
    const result = await exportAlbums([photo(new TrackedBlob([pixels]))], groups, write);
    assert.equal(result, undefined, 'native export should not assemble a second ZIP blob');
  }, async command => {
    assert.equal(sending, false, 'only one bridge call may be pending');
    sending = true;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(finished, false);
    if (command === 'begin') {
      assert.deepEqual(reads, []);
    } else if (command.startsWith('data:')) {
      const bytes = Buffer.from(command.slice(5), 'base64');
      assert.ok(bytes.length > 0 && bytes.length <= 192 * 1024);
      writes.push(bytes);
      sent += bytes.length;
    } else {
      assert.equal(command, 'finish:' + sent);
      finished = true;
    }
    sending = false;
  });
  assert.equal(finished, true);
  assert.deepEqual(reads, [[0, MiB], [MiB, 2 * MiB], [2 * MiB, 3 * MiB]]);
  const files = unzipSync(new Uint8Array(Buffer.concat(writes)));
  assert.deepEqual(files['旅行/原图.jpg'], pixels);
  const manifest = JSON.parse(new TextDecoder().decode(files['album-atlas.json']));
  assert.deepEqual(manifest.photos, [{original: '原图.jpg', path: '旅行/原图.jpg', bytes: pixels.length}]);
});

test('Android write failure aborts before the next MiB and preserves the original error', async () => {
  let reads = 0;
  class TrackedBlob extends Blob {
    slice(start, end) {
      reads++;
      return super.slice(start, end);
    }
  }
  const blob = new TrackedBlob([new Uint8Array(2 * MiB)]);
  const commands = [];
  const failure = new Error('storage full');
  await assert.rejects(saveToDownloads(
    write => exportAlbums([photo(blob)], groups, write),
    async command => {
      commands.push(command.split(':', 1)[0]);
      if (command.startsWith('data:') && command.length > 1024) throw failure;
      if (command === 'abort') throw new Error('cleanup failed');
    },
  ), error => error === failure);
  assert.equal(reads, 1);
  assert.equal(commands[0], 'begin');
  assert.equal(commands.at(-1), 'abort');
  assert.ok(!commands.includes('finish'));
});

test('a rejected final ZIP directory write aborts instead of finalizing a partial file', async () => {
  const commands = [];
  await assert.rejects(saveToDownloads(
    write => exportAlbums([photo(new Blob(['small']))], groups, write),
    async command => {
      commands.push(command.split(':', 1)[0]);
      if (command.startsWith('data:') && Buffer.from(command.slice(5), 'base64').readUInt32LE(0) === 0x02014b50) {
        throw new Error('directory write rejected');
      }
    },
  ), /directory write rejected/);
  assert.equal(commands.at(-1), 'abort');
  assert.ok(!commands.includes('finish'));
});

test('a missing destination after writing some data aborts the pending download', async () => {
  const commands = [];
  const photos = [photo(new Blob(['a'])), {...photo(new Blob(['b'])), id: 2}];
  await assert.rejects(saveToDownloads(
    write => exportAlbums(photos, groups, write),
    async command => { commands.push(command.split(':', 1)[0]); },
  ), /need a destination/);
  assert.ok(commands.includes('data'));
  assert.equal(commands.at(-1), 'abort');
  assert.ok(!commands.includes('finish'));
});
