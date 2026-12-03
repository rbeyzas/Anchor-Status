import type { Metadata } from 'next';
import { Geist_Mono, Space_Grotesk } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import { ThemeProvider } from '@/components/ThemeProvider';
import './globals.css';

// One family carries display, body and UI: Space Grotesk (design-system
// v2's console language). Tight negative tracking at display sizes is
// applied where it is used.
const sans = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-body',
  display: 'swap',
});

const mono = Geist_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Mona: which anchor will hold?',
  description:
    'Stellar anchor reliability, measured from live mainnet anchors, live testnet anchors that move real test money, and controlled reference anchors.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen font-body antialiased">
        <ThemeProvider>
          <div className="bg-field" aria-hidden="true" />
          {children}
        </ThemeProvider>
        {/* Cookie-free page-view counts (Vercel Web Analytics), for the
            Customer Development Plan's traffic report. */}
        <Analytics />
      </body>
    </html>
  );
}
