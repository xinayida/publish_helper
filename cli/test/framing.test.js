import test from "node:test";
import assert from "node:assert/strict";
import { NativeMessageParser, encodeNativeMessage } from "../src/framing.js";

test("NativeMessageParser decodes single and chunked frames", () => {
  const payloadA = { kind: "ping", id: "1" };
  const payloadB = { kind: "response", ok: true, nested: "你好世界" };
  const frameA = encodeNativeMessage(payloadA);
  const frameB = encodeNativeMessage(payloadB);
  const combined = Buffer.concat([frameA, frameB]);

  const parser = new NativeMessageParser();
  const firstHalf = parser.push(combined.subarray(0, 7));
  assert.deepEqual(firstHalf, []);
  const secondHalf = parser.push(combined.subarray(7));
  assert.deepEqual(secondHalf, [payloadA, payloadB]);
  parser.finish();
});

test("NativeMessageParser rejects oversized frames", () => {
  const header = Buffer.alloc(4);
  header.writeUInt32LE(2 * 1024 * 1024, 0);
  const parser = new NativeMessageParser({ maxBytes: 1024 });
  assert.throws(() => parser.push(header), /NATIVE_MESSAGE_TOO_LARGE|max is/);
});
