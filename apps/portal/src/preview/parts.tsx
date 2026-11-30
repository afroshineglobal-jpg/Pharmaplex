import { Badge, Button, cn, Input, Label } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import {
  Check,
  FlaskConical,
  HeartPulse,
  Minus,
  Pill,
  Plus,
  RotateCcw,
  Sparkles,
  Stethoscope,
  Syringe,
  Thermometer,
} from 'lucide-react';
import { type ComponentProps, type ReactNode, useState } from 'react';
import type { Category, Product } from './data';
import { usePreview } from './store';

/** The strip at the top of every page: says plainly that this is a preview with sample data. */
export function PreviewBanner() {
  const { state, dispatch } = usePreview();
  return (
    <div className="bg-amber-100 text-amber-950">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
        <p className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0" aria-hidden />
          <span>
            <strong>Preview.</strong> A walk-through of online and business ordering with sample data. Nothing here is a
            real order or payment.
          </span>
        </p>
        <div className="flex items-center gap-2">
          {state.business?.status === 'approved' && (
            <label className="flex items-center gap-1.5 rounded-md bg-amber-200/70 px-2 py-1">
              <input
                type="checkbox"
                checked={state.shopAsBusiness}
                onChange={(e) => dispatch({ type: 'shopAsBusiness', on: e.target.checked })}
              />
              Shop as {state.business.application.orgName}
            </label>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-amber-950 hover:bg-amber-200"
            onClick={() => dispatch({ type: 'reset' })}
          >
            <RotateCcw /> Start over
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A small panel for actions the pharmacy's staff would take, so the visitor can move a flow on. */
export function StaffAction({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="mb-2 font-semibold">Preview: {title}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const CATEGORY_ICON: Record<Category, typeof Pill> = {
  'Pain and fever': Thermometer,
  Antibiotics: FlaskConical,
  'Chronic care': HeartPulse,
  Vitamins: Pill,
  'First aid': Plus,
  'Medical supplies': Syringe,
};

const CATEGORY_TINT: Record<Category, string> = {
  'Pain and fever': 'bg-rose-50 text-rose-600',
  Antibiotics: 'bg-sky-50 text-sky-600',
  'Chronic care': 'bg-violet-50 text-violet-600',
  Vitamins: 'bg-amber-50 text-amber-600',
  'First aid': 'bg-emerald-50 text-emerald-600',
  'Medical supplies': 'bg-slate-100 text-slate-600',
};

export function ProductArt({ product, className }: { product: Product; className?: string }) {
  const Icon = CATEGORY_ICON[product.category] ?? Stethoscope;
  return (
    <div className={cn('grid place-items-center rounded-xl', CATEGORY_TINT[product.category], className)} aria-hidden>
      <Icon className="size-1/3" strokeWidth={1.5} />
    </div>
  );
}

export function RxBadge() {
  return (
    <Badge variant="secondary" className="bg-sky-100 text-sky-800">
      Prescription
    </Badge>
  );
}

export function QtyStepper({
  value,
  onChange,
  min = 1,
  step = 1,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  step?: number;
}) {
  return (
    <div className="inline-flex items-center rounded-md border border-border">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="Less"
        onClick={() => onChange(Math.max(min - step, value - step))}
      >
        <Minus />
      </Button>
      <span className="w-10 text-center text-sm tabular-nums">{value}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="More"
        onClick={() => onChange(value + step)}
      >
        <Plus />
      </Button>
    </div>
  );
}

/** A vertical progress list: steps up to `current` are done. */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-3">
          <span
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold',
              i < current && 'border-primary bg-primary text-primary-foreground',
              i === current && 'border-primary bg-accent text-accent-foreground ring-4 ring-accent',
              i > current && 'border-border text-muted-foreground',
            )}
          >
            {i < current ? <Check className="size-4" /> : i + 1}
          </span>
          <span className={cn(i > current && 'text-muted-foreground', i === current && 'font-semibold')}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function Field({
  id,
  label,
  hint,
  ...props
}: ComponentProps<typeof Input> & { id: string; label: string; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none';

/** Phone number and one-time code, as customer sign-in will work in P1. Any 6 digits are accepted here. */
export function PhoneSignIn({ onDone }: { onDone?: () => void }) {
  const { dispatch } = usePreview();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const validPhone = phone.replace(/\D/g, '').length >= 10;

  if (!sent) {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (validPhone && name.trim()) setSent(true);
        }}
      >
        <Field
          id="name"
          label="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Chiamaka Obi"
          autoComplete="name"
        />
        <Field
          id="phone"
          label="Phone number"
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="0803 123 4567"
          autoComplete="tel"
        />
        <Button type="submit" className="w-full" disabled={!validPhone || !name.trim()}>
          Send code
        </Button>
      </form>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (/^\d{6}$/.test(code)) {
          dispatch({ type: 'signIn', phone, name: name.trim() });
          onDone?.();
        }
      }}
    >
      <p className="text-sm text-muted-foreground">
        We sent a 6-digit code by SMS to <strong className="text-foreground">{phone}</strong>.
      </p>
      <Field
        id="code"
        label="Code"
        inputMode="numeric"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        placeholder="123456"
        autoComplete="one-time-code"
        hint="Preview: any 6 digits work."
      />
      <Button type="submit" className="w-full" disabled={code.length !== 6}>
        Verify and continue
      </Button>
      <Button type="button" variant="link" className="px-0" onClick={() => setSent(false)}>
        Use a different number
      </Button>
    </form>
  );
}

export function EmptyState({ icon: Icon, text, action }: { icon: typeof Pill; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-12 text-center">
      <Icon className="size-10 text-muted-foreground" aria-hidden />
      <p className="text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}

export function BackLink({ to, children }: { to: '/shop' | '/cart' | '/account' | '/b2b'; children: ReactNode }) {
  return (
    <Link to={to} className="text-sm text-muted-foreground hover:text-foreground">
      ← {children}
    </Link>
  );
}

export { Pill };
