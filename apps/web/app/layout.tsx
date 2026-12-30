import type { Metadata, Viewport } from 'next';
import { Barlow_Condensed, JetBrains_Mono, Titillium_Web } from 'next/font/google';
import './globals.css';

const titillium = Titillium_Web({
  variable: '--font-titillium',
  subsets: ['latin'],
  weight: ['300', '400', '600', '700', '900'],
  style: ['normal', 'italic'],
});

const barlow = Barlow_Condensed({
  variable: '--font-barlow',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

const jetbrains = JetBrains_Mono({
  variable: '--font-jetbrains',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'UNDERCUT: Autonomous Race Intelligence',
  description:
    'Drive real Formula 1 circuits in your browser while a team of AI race engineers works your pit wall.',
};

export const viewport: Viewport = {
  themeColor: '#e8002d',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${titillium.variable} ${barlow.variable} ${jetbrains.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
