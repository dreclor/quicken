import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The windows load dist/index.html straight from disk, so asset paths must be relative.
export default defineConfig({ base: './', plugins: [react()] });
