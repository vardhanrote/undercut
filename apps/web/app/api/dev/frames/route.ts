import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

/**
 * Dev only: the vision exporter page posts each rendered frame here, and it is written to
 * tools/vision-py/datasets/<dataset>/{images,masks,labels}/. Returns 404 in production.
 */

const SAFE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const FrameSchema = z.object({
  dataset: z.string().regex(SAFE),
  name: z.string().regex(SAFE),
  /** data:image/jpeg;base64,... */
  image: z.string().startsWith('data:image/jpeg;base64,'),
  /** data:image/png;base64,... (greyscale class mask) */
  mask: z.string().startsWith('data:image/png;base64,'),
  /** YOLO detection lines */
  labels: z.array(z.string().regex(/^0( \d\.\d{6}){4}$/)).max(64),
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

const ROOT = path.resolve(process.cwd(), '../../tools/vision-py/datasets');

const bytes = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

export async function POST(req: Request) {
  if (process.env.NODE_ENV === 'production') return new Response('Not found', { status: 404 });
  const parsed = FrameSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues.slice(0, 3) }, { status: 400 });
  const f = parsed.data;
  const dir = path.join(ROOT, f.dataset);
  await Promise.all(['images', 'masks', 'labels', 'meta'].map((d) => mkdir(path.join(dir, d), { recursive: true })));
  await Promise.all([
    writeFile(path.join(dir, 'images', `${f.name}.jpg`), bytes(f.image)),
    writeFile(path.join(dir, 'masks', `${f.name}.png`), bytes(f.mask)),
    writeFile(path.join(dir, 'labels', `${f.name}.txt`), f.labels.join('\n') + (f.labels.length ? '\n' : '')),
    f.meta ? writeFile(path.join(dir, 'meta', `${f.name}.json`), JSON.stringify(f.meta)) : Promise.resolve(),
  ]);
  return Response.json({ ok: true });
}
