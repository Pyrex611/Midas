import React, { useEffect, useRef } from 'react';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Rendered at the top left of the header (for example an edit button). */
  leading?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}

export const Dialog: React.FC<DialogProps> = ({ open, onClose, title, leading, children, wide }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-royal-950/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`w-full ${wide ? 'max-w-2xl' : 'max-w-xl'} max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl outline-none`}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-royal-700/10 sticky top-0 bg-white">
          <div className="flex items-center gap-2 min-w-0">{leading}<h2 className="text-sm font-black text-royal-950 truncate">{title}</h2></div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 text-thistle-500 hover:text-royal-950"><i className="lni lni-close" aria-hidden="true" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
};
