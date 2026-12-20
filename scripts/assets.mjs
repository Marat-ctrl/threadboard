import { cp, mkdir, readdir } from 'node:fs/promises';
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
for (const name of await readdir('src')) {
  if (name.endsWith('.css')) await cp('src/' + name, 'dist/' + name);
}
