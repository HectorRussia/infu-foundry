// Settings the Go API reads at start (apps/api/internal/config). Only these keys
// are passed to the container: GATEWAY_SECRET guards a public host such as Render,
// and the container has no public address.
const API_KEYS = [
  'DATABASE_URL',
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
] as const;

export type ApiEnv = Partial<Record<(typeof API_KEYS)[number], string>>;

export function containerEnv(env: ApiEnv): Record<string, string> {
  const vars: Record<string, string> = { APP_ENV: 'production', PORT: '8080' };
  for (const key of API_KEYS) {
    const value = env[key];
    if (value) vars[key] = value;
  }
  return vars;
}
