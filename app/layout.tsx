import type { Metadata, Viewport } from 'next'
import { Sora, Public_Sans, IBM_Plex_Mono } from 'next/font/google'
import { Providers } from '@/components/providers'
import './globals.css'

const sora = Sora({ subsets: ['latin'], variable: '--font-sora', weight: ['400', '500', '600', '700', '800'] })
const publicSans = Public_Sans({ subsets: ['latin'], variable: '--font-public-sans' })
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], variable: '--font-plex-mono', weight: ['400', '500', '600'] })

export const metadata: Metadata = {
  title: { default: 'MerchTracker', template: '%s — MerchTracker' },
  description: 'Plan and track merch purchases at anime conventions and travel destinations.',
  icons: { icon: '/favicon.svg' },
}

export const viewport: Viewport = { themeColor: '#38bdf8' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sora.variable} ${publicSans.variable} ${plexMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
