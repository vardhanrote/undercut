import { NextResponse, type NextRequest } from 'next/server';
import { TRACK_IDS } from '@undercut/data/ids';

const known = new Set<string>(TRACK_IDS);

/**
 * Unknown circuits get a real 404. The page itself can't set it: with Cache Components the
 * shell has already streamed with a 200 by the time the page checks the id.
 */
export function proxy(request: NextRequest) {
  const id = request.nextUrl.pathname.split('/')[2] ?? '';
  if (!known.has(id)) return NextResponse.rewrite(new URL('/circuit-not-found', request.url));
}

export const config = {
  matcher: ['/drive/:track', '/race/:track'],
};
