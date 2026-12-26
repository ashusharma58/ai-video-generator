import Link from 'next/link';

export default function NotFound() {
  return <main className="gate"><h1>This page is not available</h1><p>It may have been deleted, or it belongs to someone else.</p><Link className="button primary" href="/">Go to your videos</Link></main>;
}
