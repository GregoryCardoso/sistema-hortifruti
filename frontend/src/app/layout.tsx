import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/manrope';
import '@/styles/tokens.css';
import './globals.css';
import AvisoVersaoNova from '@/components/AvisoVersaoNova';
import QueryProvider from '@/components/QueryProvider';
import TrocaDeConta from '@/components/TrocaDeConta';

export const metadata: Metadata = {
  title: { default: 'Pedidos', template: '%s | Pedidos' },
  description: 'Pedidos e entregas de hortifruti',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/icon.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Pedidos' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Igual a --cor-folha e ao manifest.
  themeColor: '#0b5a34',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <AvisoVersaoNova />
        <QueryProvider>
          <TrocaDeConta />
          {children}
        </QueryProvider>
      </body>
    </html>
  );
}
