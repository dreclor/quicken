// Puts Quicken on the internet from this computer: opens a Cloudflare tunnel, then starts
// the server with that address. The address changes each time.   npm run web
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch {}
const port = process.env.PORT || '4317';
const code = process.env.QUICKEN_INVITE_CODE || 'chicken';

const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
tunnel.on('error', () => { console.error('cloudflared is not installed. Install it with: brew install cloudflared'); process.exit(1); });

let server;
const watch = chunk => {
  const found = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!found || server) return;
  server = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
    stdio: 'inherit',
    env: { ...process.env, PORT: port, QUICKEN_PUBLIC_URL: found[0], QUICKEN_INVITE_CODE: code }
  });
  server.on('exit', () => { tunnel.kill(); process.exit(); });
  console.log(`\nSend testers this link:  ${found[0]}\nInvite code:             ${code}\n\nOr one link with the code built in:  ${found[0]}/#code=${code}\n`);
};
tunnel.stdout.on('data', watch);
tunnel.stderr.on('data', watch);
tunnel.on('exit', () => { server?.kill(); process.exit(); });
process.on('SIGINT', () => { server?.kill(); tunnel.kill(); });
