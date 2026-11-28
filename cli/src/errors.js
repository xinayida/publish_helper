import { EXIT_CODES } from "./constants.js";

export class CliError extends Error {
  constructor(code, message, { exitCode = EXIT_CODES.EXECUTION, hint = undefined, details = undefined } = {}) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = exitCode;
    if (hint !== undefined) this.hint = hint;
    if (details !== undefined) this.details = details;
  }

  toJSON() {
    const out = {
      code: this.code,
      message: this.message,
    };
    if (this.hint !== undefined) out.hint = this.hint;
    if (this.details !== undefined) out.details = this.details;
    return out;
  }
}

export function normalizeError(error) {
  if (error instanceof CliError) return error;
  if (error?.name === "ValidationError") {
    return new CliError("INVALID_INPUT", error.message, {
      exitCode: EXIT_CODES.INPUT,
      details: error.details,
    });
  }
  return new CliError(error?.code || "UNKNOWN_ERROR", error?.message || String(error), {
    exitCode: EXIT_CODES.EXECUTION,
  });
}
