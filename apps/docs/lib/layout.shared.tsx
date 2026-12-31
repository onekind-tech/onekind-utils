import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { repoUrl } from './shared';

/** The lockup of onekind.tech, with "/docs" in place of ".tech". */
function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-[17px] font-semibold leading-none tracking-[-0.035em]">
      <svg viewBox="0 0 22 22" width="22" height="22" aria-hidden>
        <rect width="22" height="22" rx="7" fill="#CFF56A" />
        <rect x="4" y="9" width="14" height="4" rx="2" fill="#06070A" />
      </svg>
      <span>
        onekind<span className="font-mono text-[11px] tracking-[0.04em] text-accent">/docs</span>
      </span>
    </span>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: <Logo />, url: '/docs' },
    githubUrl: repoUrl,
    themeSwitch: { enabled: false },
  };
}
