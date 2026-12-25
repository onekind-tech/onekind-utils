import type { Metadata, Viewport } from 'next';
import { Provider } from '@/components/provider';
import './global.css';
import { Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google';
import { appName, description, siteUrl } from '@/lib/shared';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-bricolage' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: appName, template: `%s | ${appName}` },
  description,
};
export const viewport: Viewport = { themeColor: '#06070a' };

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`dark ${display.variable} ${mono.variable}`}>
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
