import { source } from '@/lib/source';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { baseOptions } from '@/lib/layout.shared';

export default function Layout({ children }: LayoutProps<'/docs'>) {
  return (
    <DocsLayout
      tree={source.getPageTree()}
      {...baseOptions()}
      sidebar={{
        footer: <a href="https://onekind.tech" className="font-mono text-xs text-ink/55 transition-colors hover:text-accent">onekind.tech ↗</a>,
      }}
    >
      <div aria-hidden className="backdrop" />
      {children}
    </DocsLayout>
  );
}
