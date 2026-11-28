import os from "node:os";
import { MAX_NATIVE_MESSAGE_BYTES } from "./constants.js";

export class NativeFramingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "NativeFramingError";
    this.code = code;
  }
}

const isLittleEndian = os.endianness() === "LE";

function readUInt32(buffer, offset = 0) {
  return isLittleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
}

function writeUInt32(buffer, value, offset = 0) {
  if (isLittleEndian) buffer.writeUInt32LE(value, offset);
  else buffer.writeUInt32BE(value, offset);
}

export class NativeMessageParser {
  constructor({ maxBytes = MAX_NATIVE_MESSAGE_BYTES } = {}) {
    this.maxBytes = maxBytes;
    this.buffer = Buffer.alloc(0);
    this.expectedBytes = null;
  }

  push(chunk) {
    if (!Buffer.isBuffer(chunk)) chunk = Buffer.from(chunk);
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    const messages = [];
    while (true) {
      if (this.expectedBytes === null) {
        if (this.buffer.length < 4) break;
        this.expectedBytes = readUInt32(this.buffer);
        this.buffer = this.buffer.subarray(4);
        if (this.expectedBytes > this.maxBytes) {
          throw new NativeFramingError(
            "NATIVE_MESSAGE_TOO_LARGE",
            `Native message is ${this.expectedBytes} bytes; max is ${this.maxBytes}`,
          );
        }
      }
      if (this.buffer.length < this.expectedBytes) break;
      const body = this.buffer.subarray(0, this.expectedBytes);
      this.buffer = this.buffer.subarray(this.expectedBytes);
      this.expectedBytes = null;
      try {
        messages.push(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)));
      } catch (err) {
        throw new NativeFramingError("INVALID_NATIVE_JSON", `Invalid JSON in native frame: ${err.message}`);
      }
    }
    return messages;
  }

  finish() {
    if (this.expectedBytes !== null || this.buffer.length > 0) {
      throw new NativeFramingError("TRUNCATED_NATIVE_MESSAGE", "Native message stream truncated");
    }
  }
}

export function encodeNativeMessage(value, { maxBytes = MAX_NATIVE_MESSAGE_BYTES } = {}) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  if (body.length > maxBytes) {
    throw new NativeFramingError(
      "NATIVE_MESSAGE_TOO_LARGE",
      `Native message is ${body.length} bytes; max is ${maxBytes}`,
    );
  }
  const header = Buffer.allocUnsafe(4);
  writeUInt32(header, body.length);
  return Buffer.concat([header, body]);
}

export async function writeNativeMessage(stream, value, options) {
  const frame = encodeNativeMessage(value, options);
  if (stream.write(frame)) return;
  await new Promise((resolve, reject) => {
    stream.once("drain", resolve);
    stream.once("error", reject);
  });
}
