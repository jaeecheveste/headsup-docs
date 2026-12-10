import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'HeadsUp Docs',
  description: 'Upload documents and search them by meaning.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
