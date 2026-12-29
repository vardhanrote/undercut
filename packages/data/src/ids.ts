/** Circuit ids only, with no geometry: small enough for Proxy and other edge-of-request code. */
export const TRACK_IDS = ['monza', 'bahrain'] as const;
export type TrackId = (typeof TRACK_IDS)[number];
