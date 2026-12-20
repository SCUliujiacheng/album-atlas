// The packaged app has a dedicated HTTPS origin. Normal web and PWA exports
// never wait for a native bridge, even if a page sends a fake window message.
export const android = globalThis.location?.origin === 'https://appassets.androidplatform.net';

let port;
if (android) {
  document.documentElement.classList.add('android');
  window.addEventListener('message', (event) => {
    if (!port && event.data === 'atlas-export-v1' && event.ports.length === 1) {
      port = event.ports[0];
    }
  });
}

function request(command) {
  return new Promise((resolve, reject) => {
    if (!port) return reject(new Error('Android export unavailable'));
    const timer = setTimeout(() => {
      // Don't allow a late reply to acknowledge a different write.
      port.close();
      port = null;
      reject(new Error('Android export timed out'));
    }, 30000);
    port.onmessage = ({ data }) => {
      clearTimeout(timer);
      port.onmessage = null;
      if (data === 'ok') resolve();
      else reject(new Error('Android write failed'));
    };
    try { port.postMessage(command); }
    catch (error) { clearTimeout(timer); reject(error); }
  });
}

export async function saveToDownloads(produce, send = request) {
  const block = 192 * 1024;
  let bytes = 0;
  await send('begin');
  try {
    await produce(async (chunk) => {
      for (let offset = 0; offset < chunk.length; offset += block) {
        const part = chunk.subarray(offset, offset + block);
        let raw = '';
        for (let i = 0; i < part.length; i += 8192) {
          raw += String.fromCharCode(...part.subarray(i, i + 8192));
        }
        await send('data:' + btoa(raw));
        bytes += part.length;
      }
    });
    await send('finish:' + bytes);
  } catch (error) {
    try { await send('abort'); } catch { /* keep the original error */ }
    throw error;
  }
}
