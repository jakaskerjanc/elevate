// A minimal OSM PBF reader (https://wiki.openstreetmap.org/wiki/PBF_Format): enough to pull
// tagged nodes, ways and relations out of a regional extract without a native tool. Only
// zlib-compressed and raw blobs (what Geofabrik and osmium write). Ids are JavaScript numbers,
// which is exact up to 2^53 (OSM ids are about 2^34).
import { closeSync, openSync, readSync } from "node:fs";
import { inflateSync } from "node:zlib";

export type Tags = Record<string, string>;
export interface OsmNode { id: number; lon: number; lat: number; tags: Tags }
export interface OsmWay { id: number; refs: number[]; tags: Tags }
export interface OsmMember { type: "node" | "way" | "relation"; ref: number; role: string }
export interface OsmRelation { id: number; members: OsmMember[]; tags: Tags }

export interface Handlers {
  /** Called for every node; `tagged` is false for untagged ones (tags is then empty). */
  node?: (id: number, lon: number, lat: number, tags: Tags | undefined) => void;
  way?: (way: OsmWay) => void;
  relation?: (rel: OsmRelation) => void;
}

/** Which element types a data block holds, and its node id range, from a first pass. */
export interface BlockInfo { offset: number; size: number; nodes: boolean; ways: boolean; relations: boolean; minNode: number; maxNode: number }

// ---------------------------------------------------------------- protobuf decoding
class Reader {
  pos: number;
  readonly buf: Uint8Array;
  readonly end: number;
  constructor(buf: Uint8Array, pos = 0, end = buf.length) {
    this.buf = buf;
    this.pos = pos;
    this.end = end;
  }
  varint(): number {
    const b = this.buf;
    let x = 0;
    let shift = 1;
    let byte: number;
    do {
      byte = b[this.pos++];
      x += (byte & 0x7f) * shift;
      shift *= 128;
    } while (byte & 0x80);
    return x;
  }
  /** zigzag-encoded sint32/sint64 */
  svarint(): number {
    const n = this.varint();
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
  }
  bytes(): Uint8Array {
    const len = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  /** A length-delimited field as a sub-reader. */
  sub(): Reader {
    const len = this.varint();
    const r = new Reader(this.buf, this.pos, this.pos + len);
    this.pos += len;
    return r;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      const len = this.varint(); // read before pos: `this.pos += this.varint()` would drop the length's own bytes
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`unsupported wire type ${wire}`);
  }
  /** Packed repeated varints (or a single unpacked one). */
  packed(wire: number, signed: boolean, out: number[] = []): number[] {
    if (wire !== 2) {
      out.push(signed ? this.svarint() : this.varint());
      return out;
    }
    const r = this.sub();
    while (r.pos < r.end) out.push(signed ? r.svarint() : r.varint());
    return out;
  }
}

const utf8 = new TextDecoder();

// ---------------------------------------------------------------- file level
function readAt(fd: number, offset: number, size: number): Buffer {
  const buf = Buffer.allocUnsafe(size);
  let done = 0;
  while (done < size) {
    const n = readSync(fd, buf, done, size - done, offset + done);
    if (n === 0) throw new Error("unexpected end of file");
    done += n;
  }
  return buf;
}

/** Lists the OSMData blocks of a file (offset and size of each Blob). */
export function listBlocks(path: string): { offset: number; size: number }[] {
  const fd = openSync(path, "r");
  try {
    const blocks: { offset: number; size: number }[] = [];
    let pos = 0;
    for (;;) {
      let head: Buffer;
      try {
        head = readAt(fd, pos, 4);
      } catch {
        break;
      }
      const headerLen = head.readUInt32BE(0);
      const header = new Reader(readAt(fd, pos + 4, headerLen));
      let type = "";
      let dataSize = 0;
      while (header.pos < header.end) {
        const key = header.varint();
        if (key >> 3 === 1) type = utf8.decode(header.bytes());
        else if (key >> 3 === 3) dataSize = header.varint();
        else header.skip(key & 7);
      }
      const offset = pos + 4 + headerLen;
      if (type === "OSMData") blocks.push({ offset, size: dataSize });
      pos = offset + dataSize;
    }
    return blocks;
  } finally {
    closeSync(fd);
  }
}

function decompress(blob: Uint8Array): Uint8Array {
  const r = new Reader(blob);
  while (r.pos < r.end) {
    const key = r.varint();
    const field = key >> 3;
    if (field === 1) return r.bytes();
    if (field === 3) return inflateSync(r.bytes());
    if (field === 2) r.varint();
    else if (field >= 4 && field <= 7) throw new Error(`unsupported blob compression (field ${field})`);
    else r.skip(key & 7);
  }
  throw new Error("empty blob");
}

/**
 * Reads the given blocks (all of them by default) and calls the handlers. Returns what each
 * block held, so a later pass can read only the blocks it needs.
 */
export function readPbf(path: string, handlers: Handlers, blocks = listBlocks(path)): BlockInfo[] {
  const fd = openSync(path, "r");
  const infos: BlockInfo[] = [];
  try {
    for (const b of blocks) {
      const data = decompress(readAt(fd, b.offset, b.size));
      infos.push({ ...b, ...readBlock(data, handlers) });
    }
  } finally {
    closeSync(fd);
  }
  return infos;
}

// ---------------------------------------------------------------- PrimitiveBlock
function readBlock(data: Uint8Array, h: Handlers): Omit<BlockInfo, "offset" | "size"> {
  const info = { nodes: false, ways: false, relations: false, minNode: Infinity, maxNode: -Infinity };
  const r = new Reader(data);
  let strings: string[] = [];
  const groups: Reader[] = [];
  let granularity = 100;
  let latOffset = 0;
  let lonOffset = 0;
  while (r.pos < r.end) {
    const key = r.varint();
    const field = key >> 3;
    if (field === 1) {
      const st = r.sub();
      strings = [];
      while (st.pos < st.end) {
        const k = st.varint();
        if (k >> 3 === 1) strings.push(utf8.decode(st.bytes()));
        else st.skip(k & 7);
      }
    } else if (field === 2) groups.push(r.sub());
    else if (field === 17) granularity = r.varint();
    else if (field === 19) latOffset = r.varint();
    else if (field === 20) lonOffset = r.varint();
    else r.skip(key & 7);
  }
  const coord = (offset: number, v: number) => (offset + granularity * v) * 1e-9;
  const tagsOf = (keys: number[], vals: number[]): Tags => {
    const tags: Tags = {};
    for (let i = 0; i < keys.length; i++) tags[strings[keys[i]]] = strings[vals[i]];
    return tags;
  };
  const seeNode = (id: number) => {
    info.nodes = true;
    if (id < info.minNode) info.minNode = id;
    if (id > info.maxNode) info.maxNode = id;
  };

  for (const g of groups) {
    while (g.pos < g.end) {
      const key = g.varint();
      const field = key >> 3;
      if (field === 2) {
        // DenseNodes: delta-coded ids and coordinates, tags as 0-terminated key/value runs.
        const d = g.sub();
        let ids: number[] = [];
        let lats: number[] = [];
        let lons: number[] = [];
        let kv: number[] = [];
        while (d.pos < d.end) {
          const k = d.varint();
          const f = k >> 3;
          if (f === 1) ids = d.packed(k & 7, true);
          else if (f === 8) lats = d.packed(k & 7, true);
          else if (f === 9) lons = d.packed(k & 7, true);
          else if (f === 10) kv = d.packed(k & 7, false);
          else d.skip(k & 7);
        }
        let id = 0;
        let lat = 0;
        let lon = 0;
        let j = 0;
        for (let i = 0; i < ids.length; i++) {
          id += ids[i];
          lat += lats[i];
          lon += lons[i];
          seeNode(id);
          let tags: Tags | undefined;
          if (kv.length) {
            while (j < kv.length && kv[j] !== 0) {
              (tags ??= {})[strings[kv[j]]] = strings[kv[j + 1]];
              j += 2;
            }
            j++;
          }
          h.node?.(id, coord(lonOffset, lon), coord(latOffset, lat), tags);
        }
      } else if (field === 1) {
        const n = g.sub();
        let id = 0;
        let lat = 0;
        let lon = 0;
        let keys: number[] = [];
        let vals: number[] = [];
        while (n.pos < n.end) {
          const k = n.varint();
          const f = k >> 3;
          if (f === 1) id = n.svarint();
          else if (f === 2) keys = n.packed(k & 7, false);
          else if (f === 3) vals = n.packed(k & 7, false);
          else if (f === 8) lat = n.svarint();
          else if (f === 9) lon = n.svarint();
          else n.skip(k & 7);
        }
        seeNode(id);
        h.node?.(id, coord(lonOffset, lon), coord(latOffset, lat), keys.length ? tagsOf(keys, vals) : undefined);
      } else if (field === 3) {
        info.ways = true;
        if (!h.way) {
          g.skip(key & 7);
          continue;
        }
        const w = g.sub();
        let id = 0;
        let keys: number[] = [];
        let vals: number[] = [];
        let refs: number[] = [];
        while (w.pos < w.end) {
          const k = w.varint();
          const f = k >> 3;
          if (f === 1) id = w.varint();
          else if (f === 2) keys = w.packed(k & 7, false);
          else if (f === 3) vals = w.packed(k & 7, false);
          else if (f === 8) refs = w.packed(k & 7, true);
          else w.skip(k & 7);
        }
        for (let i = 1; i < refs.length; i++) refs[i] += refs[i - 1];
        h.way({ id, refs, tags: tagsOf(keys, vals) });
      } else if (field === 4) {
        info.relations = true;
        if (!h.relation) {
          g.skip(key & 7);
          continue;
        }
        const rel = g.sub();
        let id = 0;
        let keys: number[] = [];
        let vals: number[] = [];
        let roles: number[] = [];
        let memids: number[] = [];
        let types: number[] = [];
        while (rel.pos < rel.end) {
          const k = rel.varint();
          const f = k >> 3;
          if (f === 1) id = rel.varint();
          else if (f === 2) keys = rel.packed(k & 7, false);
          else if (f === 3) vals = rel.packed(k & 7, false);
          else if (f === 8) roles = rel.packed(k & 7, false);
          else if (f === 9) memids = rel.packed(k & 7, true);
          else if (f === 10) types = rel.packed(k & 7, false);
          else rel.skip(k & 7);
        }
        let ref = 0;
        const members: OsmMember[] = memids.map((d, i) => {
          ref += d;
          return { type: (["node", "way", "relation"] as const)[types[i]], ref, role: strings[roles[i]] };
        });
        h.relation({ id, members, tags: tagsOf(keys, vals) });
      } else g.skip(key & 7);
    }
  }
  return info;
}
