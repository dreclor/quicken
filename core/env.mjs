// Settings come from the project's .env file. On a computer that has one, the OpenAI key
// is taken ONLY from that file: a key that happens to be set in the terminal (for some
// other project) is never used. A host with no .env file (Render) uses its own settings.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

export function loadEnv(root) {
  const file = path.join(root, '.env');
  if (!existsSync(file)) {
    // No .env: a host's own settings count, but a developer's terminal does not.
    if (!process.env.RENDER) delete process.env.OPENAI_API_KEY;
    return;
  }
  const values = parseEnv(readFileSync(file, 'utf8'));
  delete process.env.OPENAI_API_KEY;
  for (const [key, value] of Object.entries(values)) if (value !== '') process.env[key] = value;
}
