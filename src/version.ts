/** Human-readable app version, shown in the UI so a deployed build can be identified. */
export function formatVersion(version: string, builtAt: Date): string {
  const date = builtAt.toISOString().slice(0, 10);
  return `v${version} · ${date}`;
}
