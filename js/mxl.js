// Reads the MusicXML document inside a compressed .mxl file, which is a ZIP archive.

const END_OF_DIRECTORY = 0x06054b50;
const END_SIZE = 22; // bytes of the end-of-directory record, without its comment
const MAX_COMMENT = 65535;
const DEFLATED = 8;

export const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

export async function readMxl(bytes) {
  const files = zipDirectory(bytes);
  const container = files.get("META-INF/container.xml");
  let rootPath;
  if (container) {
    const manifest = new DOMParser().parseFromString(await unzip(bytes, container), "application/xml");
    rootPath = manifest.querySelector("rootfiles > rootfile[full-path]")?.getAttribute("full-path");
  }
  const path = rootPath ?? [...files.keys()].find((n) => /\.(musicxml|xml)$/i.test(n) && !n.startsWith("META-INF"));
  if (!files.has(path)) throw new Error("This .mxl file contains no MusicXML score.");
  return unzip(bytes, files.get(path));
}

/** Map from the name of each file in the archive to where its data starts, its size and its compression method. */
function zipDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
  const limit = Math.max(0, end - MAX_COMMENT);
  while (end >= limit && view.getUint32(end, true) !== END_OF_DIRECTORY) end--;
  if (end < limit) throw new Error("This .mxl file is damaged.");
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    files.set(name, {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

async function unzip(bytes, { method, size, start }) {
  let stream = new Blob([bytes.subarray(start, start + size)]).stream();
  if (method === DEFLATED) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}
