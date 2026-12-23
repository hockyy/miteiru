// Only the SFNT tables used for matching ASS styles are needed in these fixtures.
export function names(...entries: [id: number, text: string, platform?: number][]) {
  const records = Buffer.alloc(6 + 12 * entries.length);
  records.writeUInt16BE(entries.length, 2);
  records.writeUInt16BE(records.length, 4);
  let offset = 0;
  const strings = entries.map(([id, text, platform = 3], index) => {
    const bytes = platform === 1 ? Buffer.from(text, "latin1") : Buffer.from(text, "utf16le").swap16();
    const at = 6 + 12 * index;
    records.writeUInt16BE(platform, at);
    records.writeUInt16BE(platform === 3 ? 1 : 0, at + 2);
    records.writeUInt16BE(id, at + 6);
    records.writeUInt16BE(bytes.length, at + 8);
    records.writeUInt16BE(offset, at + 10);
    offset += bytes.length;
    return bytes;
  });
  return Buffer.concat([records, ...strings]);
}

export function face(font: Buffer, start: number, tables: [string, number, Buffer][]) {
  font.writeUInt32BE(0x10000, start);
  font.writeUInt16BE(tables.length, start + 4);
  tables.forEach(([tag, offset, bytes], index) => {
    const at = start + 12 + 16 * index;
    font.write(tag, at);
    font.writeUInt32BE(offset, at + 8);
    font.writeUInt32BE(bytes.length, at + 12);
    bytes.copy(font, offset);
  });
}
