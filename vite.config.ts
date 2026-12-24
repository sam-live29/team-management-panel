import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'virtual-firebase-config',
        resolveId(id: string) {
          if (id === 'virtual:firebase-config') return '\0virtual:firebase-config';
          return null;
        },
        load(id: string) {
          if (id !== '\0virtual:firebase-config') return null;
          const configPath = path.resolve(rootDir, 'firebase-applet-config.json');
          if (!fs.existsSync(configPath)) {
            return 'export default {};';
          }
          try {
            const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
            const safe = {
              apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
              authDomain: typeof raw.authDomain === 'string' ? raw.authDomain : '',
              projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
              storageBucket: typeof raw.storageBucket === 'string' ? raw.storageBucket : '',
              messagingSenderId: typeof raw.messagingSenderId === 'string' ? raw.messagingSenderId : '',
              appId: typeof raw.appId === 'string' ? raw.appId : '',
              firestoreDatabaseId:
                typeof raw.firestoreDatabaseId === 'string' ? raw.firestoreDatabaseId : '',
            };
            return `export default ${JSON.stringify(safe)};`;
          } catch {
            return 'export default {};';
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
