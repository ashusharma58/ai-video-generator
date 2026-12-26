import type {Metadata, Viewport} from 'next';
import type {ReactNode} from 'react';
import '@fontsource-variable/instrument-sans';
import './globals.css';

export const metadata: Metadata = {title: {default: 'NamasteVideo.ai', template: '%s · NamasteVideo.ai'}, robots: {index: false, follow: false}};
export const viewport: Viewport = {themeColor: '#ffffff'};

export default function RootLayout({children}: {children: ReactNode}) {
  return <html lang="en-IN"><body>{children}</body></html>;
}
