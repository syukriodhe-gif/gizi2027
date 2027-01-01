import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function copyPublicAssetsWithoutAiStudio(): Plugin {
  let outDir = 'dist';
  let publicDir = 'public';
  let rootDir = process.cwd();

  const copyDirFiltered = (src: string, dest: string, basePublicDir: string) => {
    if (!fs.existsSync(src)) return;
    fs.mkdirSync(dest, {recursive: true});
    for (const entry of fs.readdirSync(src, {withFileTypes: true})) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      const rel = path.relative(basePublicDir, srcPath).replace(/\\/g, '/');
      if (rel === 'assets/aistudio' || rel.startsWith('assets/aistudio/')) {
        continue;
      }
      if (entry.isDirectory()) {
        copyDirFiltered(srcPath, destPath, basePublicDir);
      } else if (entry.isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  return {
    name: 'copy-public-without-aistudio',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
      publicDir = config.publicDir ? path.relative(config.root, config.publicDir) : '';
    },
    closeBundle() {
      if (!publicDir) return;
      const absPublicDir = path.resolve(rootDir, publicDir);
      copyDirFiltered(absPublicDir, path.resolve(rootDir, outDir), absPublicDir);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), copyPublicAssetsWithoutAiStudio()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: [
        'react',
        'react-dom',
        'firebase',
        '@firebase/app',
        '@firebase/component',
        '@firebase/firestore',
        '@firebase/auth',
        '@firebase/app-check',
      ],
    },
    optimizeDeps: {
      include: [
        'firebase/app',
        'firebase/app-check',
        'firebase/auth',
        'firebase/firestore',
      ],
    },
    build: {
      copyPublicDir: false,
      reportCompressedSize: false,
      target: ['es2020', 'safari14', 'chrome90'],
      chunkSizeWarningLimit: 1500,
      modulePreload: {
        resolveDependencies(_filename, deps) {
          return deps.filter((dep) => !/vendor-(pdfjs|docx|xlsx)/.test(dep));
        },
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'vendor-firebase';
            if (id.includes('/pdfjs-dist/')) return 'vendor-pdfjs';
            if (id.includes('/xlsx/')) return 'vendor-xlsx';
            if (id.includes('/docx/') || id.includes('/docx-preview/')) return 'vendor-docx';
            if (id.includes('/@supabase/')) return 'vendor-supabase';
            if (id.includes('/lucide-react/')) return 'vendor-lucide';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify — file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
