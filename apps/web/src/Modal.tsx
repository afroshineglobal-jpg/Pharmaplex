import type { ReactNode } from 'react';

/** A dialog over the page. Without onClose it can't be dismissed (while saving). */
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-slate-900/50 p-4 print:static print:block print:bg-white print:p-0" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl print:max-h-none print:shadow-none">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 print:hidden">
          <h2 className="text-lg font-semibold">{title}</h2>
          {onClose && <button aria-label="Close" onClick={onClose} className="text-2xl leading-none text-slate-400 hover:text-slate-700">×</button>}
        </div>
        {children}
      </div>
    </div>
  );
}
