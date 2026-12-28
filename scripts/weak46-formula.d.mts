export type Fingerprint = { hash: string; units: Record<string, string>; places: string[] };
export const ROOT: string;
export const STORE: string;
export function fingerprint(group: string, root?: string): Promise<Fingerprint>;
export function changes(kept: { units: Record<string, string>; places: string[] }, now: Fingerprint): string[];
