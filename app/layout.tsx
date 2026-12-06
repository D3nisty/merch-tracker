import type { Metadata, Viewport } from 'next'
import { Sora, Public_Sans, IBM_Plex_Mono } from 'next/font/google'
import { Providers } from '@/components/providers'
import { getServerUser } from '@/lib/session'
import './globals.css'

const sora = Sora({ subsets: ['latin'], variable: '--font-sora', weight: ['400', '500', '600', '700', '800'] })
const publicSans = Public_Sans({ subsets: ['latin'], variable: '--font-public-sans' })
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], variable: '--font-plex-mono', weight: ['400', '500', '600'] })

export const metadata: Metadata = {
  title: { default: 'Kaimono', template: '%s — Kaimono' },
  description: 'Plan and track merch purchases at anime conventions and travel destinations.',
  icons: { icon: '/favicon.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Kaimono', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = { themeColor: '#38bdf8', width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getServerUser()
  return (
    <html lang="en" suppressHydrationWarning className={`${sora.variable} ${publicSans.variable} ${plexMono.variable}`}>
      <body>
        <Providers initialUser={user}>{children}</Providers>
      </body>
    </html>
  )
}
