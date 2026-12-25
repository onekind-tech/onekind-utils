'use client';
import dynamic from 'next/dynamic';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ReactNode } from 'react';

// Only in the browser: opening another popup before the dialog has hydrated changes its HTML, and React reports a mismatch.
const SearchDialog = dynamic(() => import('fumadocs-ui/components/dialog/search-default'), { ssr: false });

/** The site is dark only, so there is no theme to manage. */
export function Provider({ children }: { children: ReactNode }) {
  return <RootProvider theme={{ enabled: false }} search={{ SearchDialog }}>{children}</RootProvider>;
}
