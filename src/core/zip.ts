import { open } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

/** Minimal dependency-free ZIP reader (stored + deflate), enough for jars, natives and modpacks. */
export interface ZipEntry {
  name: string;
  compressedSize: number;
  size: number;
  method: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export class ZipFile {
  private constructor(private fh: Awaited<ReturnType<typeof open>>, readonly entries: ZipEntry[]) {}

  static async open(path: string): Promise<ZipFile> {
    const fh = await open(path, 'r');
    try {
      const { size } = await fh.stat();
      const tailLen = Math.min(size, 65557);
      const tail = Buffer.alloc(tailLen);
      await fh.read(tail, 0, tailLen, size - tailLen);
      let eocd = -1;
      for (let i = tailLen - 22; i >= 0; i--) {
        if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error('ZIP dosyası okunamadı (EOCD yok).');
      let count = tail.readUInt16LE(eocd + 10);
      let cdSize = tail.readUInt32LE(eocd + 12);
      let cdOffset = tail.readUInt32LE(eocd + 16);
      if (cdOffset === 0xffffffff || count === 0xffff) {
        // ZIP64 end of central directory locator sits right before the EOCD.
        const loc = eocd - 20;
        if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
          const z64Off = Number(tail.readBigUInt64LE(loc + 8));
          const z64 = Buffer.alloc(56);
          await fh.read(z64, 0, 56, z64Off);
          count = Number(z64.readBigUInt64LE(32));
          cdSize = Number(z64.readBigUInt64LE(40));
          cdOffset = Number(z64.readBigUInt64LE(48));
        }
      }
      const cd = Buffer.alloc(cdSize);
      await fh.read(cd, 0, cdSize, cdOffset);
      const entries: ZipEntry[] = [];
      let p = 0;
      for (let i = 0; i < count; i++) {
        if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP merkez dizini bozuk.');
        const method = cd.readUInt16LE(p + 10);
        let compressedSize = cd.readUInt32LE(p + 20);
        let uncompressed = cd.readUInt32LE(p + 24);
        const nameLen = cd.readUInt16LE(p + 28);
        const extraLen = cd.readUInt16LE(p + 30);
        const commentLen = cd.readUInt16LE(p + 32);
        let localHeaderOffset = cd.readUInt32LE(p + 42);
        const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
        // ZIP64 extra field
        let e = p + 46 + nameLen;
        const eEnd = e + extraLen;
        while (e + 4 <= eEnd) {
          const id = cd.readUInt16LE(e), len = cd.readUInt16LE(e + 2);
          if (id === 0x0001) {
            let q = e + 4;
            if (uncompressed === 0xffffffff) { uncompressed = Number(cd.readBigUInt64LE(q)); q += 8; }
            if (compressedSize === 0xffffffff) { compressedSize = Number(cd.readBigUInt64LE(q)); q += 8; }
            if (localHeaderOffset === 0xffffffff) { localHeaderOffset = Number(cd.readBigUInt64LE(q)); }
          }
          e += 4 + len;
        }
        entries.push({ name, method, compressedSize, size: uncompressed, localHeaderOffset, isDirectory: name.endsWith('/') });
        p += 46 + nameLen + extraLen + commentLen;
      }
      return new ZipFile(fh, entries);
    } catch (e) {
      await fh.close();
      throw e;
    }
  }

  find(name: string): ZipEntry | undefined {
    return this.entries.find((e) => e.name === name);
  }

  async read(entry: ZipEntry): Promise<Buffer> {
    const lh = Buffer.alloc(30);
    await this.fh.read(lh, 0, 30, entry.localHeaderOffset);
    if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error('ZIP yerel başlığı bozuk.');
    const start = entry.localHeaderOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
    const data = Buffer.alloc(entry.compressedSize);
    await this.fh.read(data, 0, entry.compressedSize, start);
    if (entry.method === 0) return data;
    if (entry.method === 8) return inflateRawSync(data);
    throw new Error(`Desteklenmeyen sıkıştırma yöntemi: ${entry.method}`);
  }

  async close(): Promise<void> { await this.fh.close(); }
}
