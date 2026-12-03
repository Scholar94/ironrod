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
assert.match(rules, /function activeUser\(\)\{return signedIn\(\) && exists\(userPath\(\)\) && userDoc\(\)\.data\.active==true;/);
assert.match(rules, /match \/orders\/\{id\}\{allow read:if isManager\(\)\|\|isSales\(\)\|\|isInventory\(\)\|\|isAccountant\(\)\|\|\(signedIn\(\)&&resource\.data\.get\('createdBy',''\)==request\.auth\.uid\);/);
assert.doesNotMatch(rules, /resource\.data\.status=='Published'/);
assert.match(rules, /match \/audit_reports\/\{id\}\{allow read:if isAccountant\(\);allow create,update,delete:if false;/);
console.log('Security regression checks passed.');

assert.match(rules, /function noUnverifiedPaymentClaim\(\)/);
assert.match(rules, /function orderPaymentFieldsUnchanged\(\)/);
assert.match(rules, /noUnverifiedPaymentClaim\(\)/);
assert.match(rules, /orderPaymentFieldsUnchanged\(\)/);
console.log('Online order payment-claim regression checks passed.');

const appsScript = await readFile(new URL('../accounting-apps-script/Code.gs', import.meta.url), 'utf8');
assert.match(appsScript, /const allowed=\['image\/jpeg','image\/png','image\/webp','application\/pdf','text\/plain','text\/csv'/);
assert.match(appsScript, /bytes\.length>8\*1024\*1024/);
assert.match(appsScript, /function sha256Hex_\(value\)/);
assert.match(appsScript, /Backup integrity check failed/);
assert.match(appsScript, /function createDriveBackup_\(u\)[\s\S]*?withScriptLock_/);
console.log('Drive upload and backup integrity regression checks passed.');

assert.match(appsScript, /function processPendingLedger\(\)\{return withScriptLock_/);
assert.match(appsScript, /integrityDigest:snapshot\.integrity\.digest/);
console.log('Scheduled posting serialization and backup evidence checks passed.');

const financeHtml = await readFile(new URL('../finance.html', import.meta.url), 'utf8');
const financeJs = await readFile(new URL('../src/finance.js', import.meta.url), 'utf8');
assert.doesNotMatch(financeHtml, /\\n/);
assert.doesNotMatch(financeJs, /\bconfirm\(/);
assert.match(rules, /match \/enquiries\/\{id\}/);
assert.match(rules, /match \/staff_records\/\{id\}/);
assert.match(rules, /isSales\(\)&&request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['quantity','updatedAt','updatedBy'\]\)/);
console.log('Finance console and extended Firestore rules checks passed.');

