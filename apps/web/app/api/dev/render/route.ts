import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Dev only: the cinematic renderer (/dev/render) posts the finished MP4 here and it is written to
 * renders/<name>.mp4 at the repository root (git-ignored); GET ?name= plays it back.
 * Returns 404 in production.
 */
const SAFE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ROOT = path.resolve(process.cwd(), '../../renders');
const MAX_BYTES = 500 * 1024 * 1024;

export async function POST(req: Request) {
  if (process.env.NODE_ENV === 'production') return new Response('Not found', { status: 404 });
  const name = new URL(req.url).searchParams.get('name') ?? '';
  if (!SAFE.test(name)) return Response.json({ error: 'bad name' }, { status: 400 });
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length === 0 || body.length > MAX_BYTES) return Response.json({ error: 'bad size' }, { status: 400 });
  await mkdir(ROOT, { recursive: true });
  const file = path.join(ROOT, `${name}.mp4`);
  await writeFile(file, body);
  return Response.json({ file: path.relative(path.resolve(process.cwd(), '../..'), file), bytes: body.length });
}

export async function GET(req: Request) {
  if (process.env.NODE_ENV === 'production') return new Response('Not found', { status: 404 });
  const name = new URL(req.url).searchParams.get('name') ?? '';
  if (!SAFE.test(name)) return Response.json({ error: 'bad name' }, { status: 400 });
  const body = await readFile(path.join(ROOT, `${name}.mp4`)).catch(() => null);
  if (!body) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(body), { headers: { 'content-type': 'video/mp4' } });
}
