import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Your year in books | ShelfSprite' };

export default function YearLayout({ children }: { children: React.ReactNode }) {
  return children;
}
