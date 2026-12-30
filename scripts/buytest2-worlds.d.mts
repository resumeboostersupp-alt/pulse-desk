export const ID: string;
export function registered(): { id: string; stated: Record<string, Record<string, number>> };
export function lines(parts: readonly object[], stated: Record<string, Record<string, number>>, agree: { worlds: number; different: number }): { noLead: boolean; agree: boolean; found: Array<{ holds: boolean }> };
