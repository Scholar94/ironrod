import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
assert.match(html, /src\/app\.js/);
assert.match(html, /manifest\.webmanifest/);
assert.match(app, /DecompressionStream/);
assert.match(rules, /allow update,delete:if false/);
console.log('Static smoke checks passed.');

assert.match(rules, /request\.resource\.data\.role==resource\.data\.role/);
assert.match(rules, /request\.resource\.data\.active==resource\.data\.active/);
assert.match(rules, /resource\.data\.get\('createdBy',''\)==request\.auth\.uid/);
assert.match(rules, /match \/customers\/\{id\}\{allow read:if isSales\(\)\|\|isAccountant\(\)/);
assert.match(rules, /match \/production_records\/\{id\}\{allow read:if isInventory\(\)\|\|isAccountant\(\)/);
console.log('Security regression checks passed.');
