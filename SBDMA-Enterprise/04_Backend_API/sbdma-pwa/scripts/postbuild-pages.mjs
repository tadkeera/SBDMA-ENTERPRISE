/**
 * GitHub Pages serves 404.html for unknown paths. Copying the SPA shell there
 * lets deep links such as /SBDMA-ENTERPRISE/inventory boot the router.
 */
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(process.cwd(), 'dist');
const index = join(dist, 'index.html');
if (!existsSync(index)) {
  console.error('dist/index.html not found; run the build first.');
  process.exit(1);
}
copyFileSync(index, join(dist, '404.html'));
console.log('GitHub Pages: dist/404.html created from the SPA shell.');
