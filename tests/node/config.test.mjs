import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, findSecrets, configSql } from '../../tools/lib/config.mjs';

const load = n => JSON.parse(readFileSync(new URL(`../../businesses/${n}.json`, import.meta.url)));

test('example businesses are valid', () => {
  for (const n of ['example-clinic', 'example-realestate']) assert.deepEqual(validate(load(n)), [], n);
});

test('secrets are refused anywhere in the config', () => {
  const c = load('example-clinic');
  c.integrations[0].config.access_token = 'abc123';
  c.business.logo_url = 'sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxx';
  const errs = validate(c).join('\n');
  assert.match(errs, /integrations\[0\]\.config\.access_token/);
  assert.match(errs, /business\.logo_url/);
  assert.deepEqual(findSecrets({ enabled: true, token: '' }), []);
});

test('structural mistakes are caught', () => {
  const c = load('example-clinic');
  c.roles = c.roles.filter(r => r.key !== 'admin');
  c.stages = c.stages.filter(s => s.kind !== 'won');
  c.custom_fields.push({ key: 'x', label: 'x', type: 'select', options: [] });
  c.routing.push({ role: 'ghost' });
  c.automations.push({ key: 'a', trigger: 'never', template: 'nope' });
  const errs = validate(c).join('\n');
  for (const m of ['"admin" is required', 'won stage', 'options required', 'unknown role "ghost"', 'unknown trigger', 'unknown template'])
    assert.ok(errs.includes(m), m);
});

test('generated SQL escapes quotes and keeps automations off', () => {
  const c = load('example-clinic');
  c.business.name = "O'Hara";
  const sql = configSql(c);
  assert.ok(sql.includes("'O''Hara'"));
  assert.ok(!/automations\([^)]*\) values \([^;]*true\);/.test(sql));
  assert.ok(!/@example\.com/.test(sql.split('\n').filter(l => l.includes('profiles')).join('')));
});
