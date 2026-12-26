'use client';
import {useState} from 'react';
import {LIMITS} from '@/lib/records';

export function TitleField({title, onChange}: {title: string; onChange: (title: string) => void}) {
  // Typing stays local while the field is in use, so a save never moves the cursor.
  const [text, setText] = useState<string | null>(null);
  return (
    <input className="title-field" aria-label="Video name" maxLength={LIMITS.title} value={text ?? title}
      onFocus={() => setText(title)} onBlur={() => setText(null)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) onChange(e.target.value.trim()); }} />
  );
}
