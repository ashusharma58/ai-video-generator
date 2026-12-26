'use client';
import {useEffect, useId, useRef, type ReactNode} from 'react';

/** Uses the browser's own dialog, which handles focus and the Escape key. */
export function Dialog({title, onClose, children}: {title: string; onClose: () => void; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null), heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={heading} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body"><h2 id={heading}>{title}</h2>{children}</div>
    </dialog>
  );
}
