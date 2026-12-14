import { crc32 } from "node:zlib";

const LOCAL_SIGNATURE = 0x04_03_4b_50;
const CENTRAL_SIGNATURE = 0x02_01_4b_50;
const END_SIGNATURE = 0x06_05_4b_50;
const END_MARKER = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const VERSION = 20;
/** Where each field is in a record, by the zip format's layout; the sizes are of the fixed part. */
const LOCAL = {
  size: 30,
  version: 4,
  crc: 14,
  packed: 18,
  unpacked: 22,
  nameLength: 26
} as const;
const CENTRAL = {
  size: 46,
  made: 4,
  needed: 6,
  crc: 16,
  packed: 20,
  unpacked: 24,
  nameLength: 28,
  extraLength: 30,
  commentLength: 32,
  localOffset: 42
} as const;
const END = {
  size: 22,
  thisDisk: 8,
  entries: 10,
  directorySize: 12,
  directoryOffset: 16
} as const;

/** A zip of stored (uncompressed) entries, which is all a fixture needs; a test builds an archive without a package. */
export function storedZip(entries: Record<string, string>) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(LOCAL.size);
    local.writeUInt32LE(LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(VERSION, LOCAL.version);
    local.writeUInt32LE(crc32(data), LOCAL.crc);
    local.writeUInt32LE(data.length, LOCAL.packed);
    local.writeUInt32LE(data.length, LOCAL.unpacked);
    local.writeUInt16LE(nameBytes.length, LOCAL.nameLength);
    const central = Buffer.alloc(CENTRAL.size);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(VERSION, CENTRAL.made);
    central.writeUInt16LE(VERSION, CENTRAL.needed);
    central.writeUInt32LE(crc32(data), CENTRAL.crc);
    central.writeUInt32LE(data.length, CENTRAL.packed);
    central.writeUInt32LE(data.length, CENTRAL.unpacked);
    central.writeUInt16LE(nameBytes.length, CENTRAL.nameLength);
    central.writeUInt32LE(offset, CENTRAL.localOffset);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += LOCAL.size + nameBytes.length + data.length;
  }

  const directory = Buffer.concat(centrals);
  const count = Object.keys(entries).length;
  const end = Buffer.alloc(END.size);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(count, END.thisDisk);
  end.writeUInt16LE(count, END.entries);
  end.writeUInt32LE(directory.length, END.directorySize);
  end.writeUInt32LE(offset, END.directoryOffset);
  return Buffer.concat([...locals, directory, end]);
}

/** The entry names of a zip, in its central directory's order. */
export function zipEntryNames(zip: Buffer) {
  const end = zip.lastIndexOf(END_MARKER);
  const count = zip.readUInt16LE(end + END.entries);
  let cursor = zip.readUInt32LE(end + END.directoryOffset);
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    const nameLength = zip.readUInt16LE(cursor + CENTRAL.nameLength);
    const nameStart = cursor + CENTRAL.size;
    names.push(zip.toString("utf8", nameStart, nameStart + nameLength));
    cursor +=
      CENTRAL.size +
      nameLength +
      zip.readUInt16LE(cursor + CENTRAL.extraLength) +
      zip.readUInt16LE(cursor + CENTRAL.commentLength);
  }

  return names;
}
