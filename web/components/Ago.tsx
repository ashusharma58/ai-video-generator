'use client';
import {useEffect, useState} from 'react';

const format = new Intl.RelativeTimeFormat('en-IN', {numeric: 'auto'});
function ago(iso: string) {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (minutes > -1) return 'just now';
  if (minutes > -60) return format.format(minutes, 'minute');
  if (minutes > -60 * 24) return format.format(Math.round(minutes / 60), 'hour');
  if (minutes > -60 * 24 * 7) return format.format(Math.round(minutes / 1440), 'day');
  return new Date(iso).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
}
/** Filled in by the browser, because only it knows the reader's clock and time zone. */
export function Ago({iso}: {iso: string}) {
  const [text, setText] = useState('');
  useEffect(() => {
    const show = () => setText(ago(iso));
    show();
    const timer = setInterval(show, 60_000);
    return () => clearInterval(timer);
  }, [iso]);
  return <time dateTime={iso}>{text || '\u00a0'}</time>;
}
