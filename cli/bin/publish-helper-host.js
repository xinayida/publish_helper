#!/usr/bin/env node
import { startNativeHost } from "../src/native-host.js";

const callerOrigin = process.argv[2] || null;
await startNativeHost({ callerOrigin });
