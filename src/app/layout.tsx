import type { Metadata } from "next"
import type { ReactNode } from "react"
import "./globals.css"
import "./geometry.css"

export const metadata: Metadata = {
  title: "Geometry Control",
  description: "Bridge geometry control",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full">{children}</body>
    </html>
  )
}
