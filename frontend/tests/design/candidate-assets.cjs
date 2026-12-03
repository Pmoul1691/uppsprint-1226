/* Serve an isolated optimized build to the browser without switching the live
 * development server or creating frontend/build (which changes backend mode). */
const { existsSync, statSync, readFileSync } = require('node:fs');
const { resolve, extname, sep, join } = require('node:path');
const mime = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.avif': 'image/avif',
};
module.exports = async function candidateAsset(route, directory, pathname) {
  const root = resolve(directory);
  const file = resolve(root, '.' + decodeURIComponent(pathname));
  if (file !== root && !file.startsWith(root + sep)) return route.abort();
  const found = existsSync(file) && statSync(file).isFile();
  const asset = found ? file : !extname(pathname) ? join(root, 'index.html') : null;
  if (!asset) return route.fulfill({ status: 404, body: 'Not found' });
  return route.fulfill({
    status: 200, contentType: mime[extname(asset)] || 'application/octet-stream',
    body: readFileSync(asset),
  });
};
