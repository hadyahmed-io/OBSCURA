/**
 * Pure TypeScript FIPS 180-4 Incremental SHA-256 Implementation.
 *
 * Complexity:
 * - Time:  O(N) linear in input byte length (one 64-round compression per 64-byte block).
 * - Space: O(1) constant memory (64-byte block buffer + 8x32-bit state registers + 64x32-bit schedule).
 *
 * Designed to execute identically in Browser Web Workers (chunked File.slice hashing
 * with progress reporting) and Node.js without external dependencies.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export class IncrementalSha256 {
  private readonly state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private readonly block = new Uint8Array(64);
  private readonly schedule = new Uint32Array(64);
  private blockLength = 0;
  private totalBytesLow = 0;
  private totalBytesHigh = 0;
  private finalized = false;

  update(chunk: Uint8Array): this {
    if (this.finalized) {
      throw new Error('Cannot update a finalized IncrementalSha256 instance.');
    }

    const len = chunk.length;
    const prevLow = this.totalBytesLow;
    this.totalBytesLow = (this.totalBytesLow + len) >>> 0;
    if (this.totalBytesLow < prevLow) {
      this.totalBytesHigh = (this.totalBytesHigh + 1) >>> 0;
    }

    let offset = 0;

    if (this.blockLength > 0) {
      const needed = 64 - this.blockLength;
      if (len < needed) {
        this.block.set(chunk, this.blockLength);
        this.blockLength += len;
        return this;
      }
      this.block.set(chunk.subarray(0, needed), this.blockLength);
      this.compressBlock(this.block, 0);
      this.blockLength = 0;
      offset = needed;
    }

    while (offset + 64 <= len) {
      this.compressBlock(chunk, offset);
      offset += 64;
    }

    if (offset < len) {
      this.block.set(chunk.subarray(offset), 0);
      this.blockLength = len - offset;
    }

    return this;
  }

  digestHex(): string {
    if (this.finalized) {
      return this.formatStateHex();
    }
    this.finalized = true;

    const totalBitsLow = (this.totalBytesLow << 3) >>> 0;
    const totalBitsHigh = ((this.totalBytesHigh << 3) | (this.totalBytesLow >>> 29)) >>> 0;

    this.block[this.blockLength] = 0x80;
    this.blockLength += 1;

    if (this.blockLength > 56) {
      this.block.fill(0, this.blockLength, 64);
      this.compressBlock(this.block, 0);
      this.blockLength = 0;
    }

    this.block.fill(0, this.blockLength, 56);
    const view = new DataView(this.block.buffer, this.block.byteOffset, 64);
    view.setUint32(56, totalBitsHigh, false);
    view.setUint32(60, totalBitsLow, false);
    this.compressBlock(this.block, 0);

    return this.formatStateHex();
  }

  private compressBlock(data: Uint8Array, offset: number): void {
    const w = this.schedule;
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] =
        ((data[j]! << 24) |
          (data[j + 1]! << 16) |
          (data[j + 2]! << 8) |
          data[j + 3]!) >>>
        0;
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = this.state[0]!;
    let b = this.state[1]!;
    let c = this.state[2]!;
    let d = this.state[3]!;
    let e = this.state[4]!;
    let f = this.state[5]!;
    let g = this.state[6]!;
    let h = this.state[7]!;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.state[0] = (this.state[0]! + a) >>> 0;
    this.state[1] = (this.state[1]! + b) >>> 0;
    this.state[2] = (this.state[2]! + c) >>> 0;
    this.state[3] = (this.state[3]! + d) >>> 0;
    this.state[4] = (this.state[4]! + e) >>> 0;
    this.state[5] = (this.state[5]! + f) >>> 0;
    this.state[6] = (this.state[6]! + g) >>> 0;
    this.state[7] = (this.state[7]! + h) >>> 0;
  }

  private formatStateHex(): string {
    let hex = '';
    for (let i = 0; i < 8; i += 1) {
      hex += this.state[i]!.toString(16).padStart(8, '0');
    }
    return hex;
  }
}

export function sha256Hex(data: Uint8Array): string {
  return new IncrementalSha256().update(data).digestHex();
}
