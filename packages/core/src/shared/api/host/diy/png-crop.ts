import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { readFileSync } from 'node:fs';
import { writeBytesFile } from '@dsh-workbench/shared/host-internal/runtime';
import { decode, encode } from 'fast-png';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

export interface PngRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PngCrop {
  readonly ok: boolean;
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
  readonly clamped: boolean;
  readonly reason: string;
}

export interface PngCropFile {
  readonly ok: boolean;
  readonly clamped: boolean;
  readonly reason: string;
}

interface Header {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
}

function headerOf(bytes: Buffer): { readonly header: Header } | { readonly reason: string } {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(SIGNATURE)) return { reason: '不是一张 PNG' };
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR') {
      const data = bytes.subarray(at + 8, at + 8 + length);
      const width = data.readUInt32BE(0);
      const height = data.readUInt32BE(4);
      const depth = data[8] ?? 0;
      const color = data[9] ?? 0;
      const interlace = data[12] ?? 0;
      const channels = CHANNELS[color] ?? 0;
      if (depth !== 8 || channels === 0) {
        return { reason: `这张 PNG 的形状不认（位深 ${String(depth)} / 颜色类型 ${String(color)}）` };
      }
      if (interlace !== 0) return { reason: '这张 PNG 是隔行的，不认' };
      return { header: { width, height, channels } };
    }
    at += 12 + length;
  }
  return { reason: '这张 PNG 没有 IHDR' };
}

export function cropPng(bytes: Buffer, rect: PngRect): PngCrop {
  const found = headerOf(bytes);
  if ('reason' in found) {
    return { ok: false, bytes: Buffer.alloc(0), width: 0, height: 0, clamped: false, reason: found.reason };
  }
  const { header } = found;
  const x = Math.max(0, Math.min(header.width - 1, Math.trunc(rect.x)));
  const y = Math.max(0, Math.min(header.height - 1, Math.trunc(rect.y)));
  const width = Math.max(1, Math.min(header.width - x, Math.trunc(rect.width)));
  const height = Math.max(1, Math.min(header.height - y, Math.trunc(rect.height)));
  const clamped = x !== Math.trunc(rect.x) || y !== Math.trunc(rect.y) || width !== Math.trunc(rect.width) || height !== Math.trunc(rect.height);
  const image = decode(bytes);
  const stride = header.width * header.channels;
  const outStride = width * header.channels;
  const pixels = new Uint8Array(outStride * height);
  for (let row = 0; row < height; row += 1) {
    const from = (y + row) * stride + x * header.channels;
    pixels.set(image.data.subarray(from, from + outStride), row * outStride);
  }
  const encoded = encode({ width, height, data: pixels, depth: 8, channels: header.channels }, { zlib: { level: 9 } });
  return {
    ok: true,
    bytes: Buffer.from(encoded),
    width,
    height,
    clamped,
    reason: clamped ? '矩形超出图外，已经按边界收进来' : '',
  };
}

export function cropPngFile(input: string, output: string, rect: PngRect): PngCropFile {
  let source: Buffer;
  try {
    source = readFileSync(input);
  } catch (error) {
    return { ok: false, clamped: false, reason: `读不到那张截图：${messageOf(error)}` };
  }
  const cropped = cropPng(source, rect);
  if (!cropped.ok) return { ok: false, clamped: false, reason: cropped.reason };
  try {
    writeBytesFile(output, cropped.bytes);
  } catch (error) {
    return { ok: false, clamped: false, reason: `裁好的图写不回去：${messageOf(error)}` };
  }
  return { ok: true, clamped: cropped.clamped, reason: cropped.reason };
}
