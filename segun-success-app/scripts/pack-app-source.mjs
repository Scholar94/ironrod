import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const input = path.join(here, '../src/app.full.js');
const output = path.join(here, '../src/app-source.gz.b64');
const source = await readFile(input, 'utf8');
const compressed = gzipSync(Buffer.from(source, 'utf8'), { level: 9 });
const encoded = compressed.toString('base64');
await writeFile(output, encoded + '\n', 'utf8');
console.log('Packed', source.length, 'bytes into', encoded.length, 'base64 bytes at', output);
