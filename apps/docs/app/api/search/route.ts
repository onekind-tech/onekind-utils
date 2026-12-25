import { source } from '@/lib/source';
import { createFromSource } from 'fumadocs-core/search/server';

export const revalidate = false;
/** The whole index, as a file. */
export const { staticGET: GET } = createFromSource(source);
