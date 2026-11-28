export class NdjsonParser {
  constructor() {
    this.buffer = "";
  }

  push(chunk) {
    this.buffer += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";
    const messages = [];
    for (const raw of lines) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      messages.push(JSON.parse(trimmed));
    }
    return messages;
  }
}

export function encodeNdjson(value) {
  return `${JSON.stringify(value)}\n`;
}
