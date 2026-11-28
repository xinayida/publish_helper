import type { PlatformDefinition, PlatformId } from "./types.js";

export const PLATFORM_IDS: readonly PlatformId[];
export const PLATFORMS: readonly PlatformDefinition[];
export const PLATFORM_MAP: Readonly<Record<PlatformId, PlatformDefinition>>;
export function getPlatformById(id: string): PlatformDefinition | null;
