// Writes the OpenAI key from this shell (or .env) into the app being packaged, so the
// people you send it to do not need their own. Anyone with the app can extract this key:
// use a dedicated key with a spending limit, and revoke it when testing is over.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch {}
const key = process.env.QUICKEN_BUNDLED_KEY || process.env.OPENAI_API_KEY || '';
await writeFile(path.join(root, 'electron', 'bundled-key.json'), JSON.stringify({ openaiKey: key }));
console.log(key ? 'Bundled an OpenAI key into the app.' : 'No key found: the app will ask each person for their own.');
