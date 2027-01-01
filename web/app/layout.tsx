import './globals.css';
import Link from 'next/link';
export const metadata = { title: 'Nexa Verse | Student rooms and services', description: 'Find student rooms and local service providers.' };
export const viewport = { width: 'device-width', initialScale: 1 };
const more: [string, string][] = [['/rewards', 'Earn rewards'], ['/payments', 'Payments'], ['/claims', 'My room'], ['/inspections', 'Room visits'], ['/requests', 'Service requests'], ['/provider', 'Offer a service'], ['/agent', 'Agent'], ['/landlord', 'Landlord'], ['/admin', 'Admin'], ['/signup', 'Create account']];
export default function Layout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;700&family=Figtree:wght@400;600&display=swap" /></head>
    <body><nav><Link href="/" className="brand">Nexa Verse</Link><Link href="/rooms">Rooms</Link><Link href="/services">Services</Link><Link href="/login">Sign in</Link>
      <details><summary>Menu</summary><div>{more.map(([href, label]) => <a key={href} href={href}>{label}</a>)}</div></details></nav><main>{children}</main></body></html>);
}
