'use client';

export default function ErrorPage({reset}: {reset: () => void}) {
  return <main className="gate"><h1>Something went wrong</h1><p>Your saved work is safe.</p><button type="button" className="primary" onClick={reset}>Try again</button></main>;
}
