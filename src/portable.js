async function collect(stream, limit, message) {
  const reader = stream.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error(message);
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  const result = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export async function gzipFile(magic, bytes, limit, message) {
  const header = new TextEncoder().encode(magic);
  const zipped = await collect(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')), limit - header.length, message);
  const result = new Uint8Array(header.length + zipped.length);
  result.set(header); result.set(zipped, header.length);
  return result;
}

export function gunzipFile(bytes, headerLength, limit, message) {
  return collect(new Blob([bytes.subarray(headerLength)]).stream().pipeThrough(new DecompressionStream('gzip')), limit, message);
}

export const codeLimit = (prefix, byteLimit) => prefix.length + Math.ceil(byteLimit * 4 / 3);

export function encodeCode(prefix, bytes) {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return prefix + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeCode(prefix, code, limit, label) {
  const text = code.trim();
  if (!text.startsWith(prefix)) throw new Error(`Paste a ${label.toLowerCase()} code from Margin of Error.`);
  const payload = text.slice(prefix.length).replace(/\s+/g, '');
  if (prefix.length + payload.length > limit) throw new Error(`${label} code is too large.`);
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) throw new Error(`${label} code is invalid.`);
  const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
