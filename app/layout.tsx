import './globals.css'
import './guide.css'
import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { Suspense } from 'react'
import { StartTimeProvider } from '@/components/StartTimeContext'
import { LETTER_FONTS_URL } from '@/components/guide/letters'

export const metadata: Metadata = {
  title: 'Indie Cinemas London',
  description: 'What’s on at London’s independent cinemas: every film, time and ticket link in one place.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || 'https://www.indiecinemas.london'),
  openGraph: {
    title: 'Indie Cinemas London',
    description: 'What’s on at London’s independent cinemas: every film, time and ticket link in one place.',
    url: '/',
    siteName: 'Indie Cinemas London',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Indie Cinemas London',
    description: 'What’s on at London’s independent cinemas: every film, time and ticket link in one place.',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#b4d6f2',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&display=swap" rel="stylesheet" />
        <link href={LETTER_FONTS_URL} rel="stylesheet" />
      </head>
      <body className="min-h-screen">
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-7NN225RZFN"
          strategy="afterInteractive"
        />
        <Script id="gtag-init" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            // The address can hold searches and a Letterboxd username, so report
            // it without its query string, keeping only campaign tags. The tag
            // also reads "q" from the address itself as a site search, so links
            // using that older name are rewritten before it loads.
            try {
              var here = new URL(location.href), q = here.searchParams.get('q');
              if (q !== null) {
                here.searchParams.delete('q');
                if (q && !here.searchParams.get('find')) here.searchParams.set('find', q);
                History.prototype.replaceState.call(history, history.state, '', here);
              }
            } catch (e) {}
            function cleanUrl(href) {
              try {
                var u = new URL(href);
                if (u.host !== location.host) return href;
                var kept = new URLSearchParams();
                u.searchParams.forEach(function (v, k) { if (/^(utm_|gclid$)/.test(k)) kept.set(k, v); });
                u.search = kept.toString();
                u.hash = '';
                return u.href;
              } catch (e) { return ''; }
            }
            gtag('config', 'G-7NN225RZFN', {
              page_location: cleanUrl(location.href),
              page_referrer: cleanUrl(document.referrer)
            });
          `}
        </Script>
        <Suspense fallback={null}>
          <StartTimeProvider>
            {children}
          </StartTimeProvider>
        </Suspense>
      </body>
    </html>
  )
}
