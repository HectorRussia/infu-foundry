import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import { containerEnv } from '../src/container-env.ts';

const readConfig = (name) =>
  parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'), [], {
    allowTrailingComma: true,
  });

test('the container gets the database and R2 settings the Go API reads', () => {
  const settings = {
    DATABASE_URL: 'postgres://example',
    R2_ACCOUNT_ID: 'account',
    R2_BUCKET: 'bucket',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
  };
  assert.deepEqual(containerEnv(settings), { APP_ENV: 'production', PORT: '8080', ...settings });
});

test('unset settings and unrelated bindings are left out', () => {
  assert.deepEqual(containerEnv({ R2_BUCKET: '', GATEWAY_SECRET: 'x', ASSETS: {} }), {
    APP_ENV: 'production',
    PORT: '8080',
  });
});

test('the Containers config supplies every setting and never forwards to Render', () => {
  const config = readConfig('wrangler.containers.jsonc');
  const supplied = [...Object.keys(config.vars), ...config.secrets.required];
  const all = Object.fromEntries(supplied.map((key) => [key, 'set']));
  assert.equal(config.vars.API_ORIGIN, undefined);
  assert.deepEqual(Object.keys(containerEnv(all)).sort(), ['APP_ENV', 'PORT', ...supplied].sort());
});

test('both configs serve the same Worker, so Render stays a rollback', () => {
  const containers = readConfig('wrangler.containers.jsonc');
  const render = readConfig('wrangler.jsonc');
  for (const key of ['name', 'main', 'compatibility_date', 'assets']) {
    assert.deepEqual(containers[key], render[key], key);
  }
});
