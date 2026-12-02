import type { Settings } from '@pharmaplex/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Skeleton } from '@pharmaplex/ui';
import { SettingsHeader } from './parts';
import { SaveBar, useSettingsDraft } from './settings-draft';

const HELP: Record<string, string> = {
  CASH: 'Change is worked out and counted at the end of each shift.',
  TRANSFER: 'Bank transfer to your account; the cashier can note the reference.',
  CARD: 'Card terminal; the cashier can note the slip number.',
  MOBILE_MONEY: 'Mobile wallets such as M-Pesa, MTN MoMo or OPay.',
  INSURANCE: 'Paid by an insurer or HMO; the cashier notes the member or claim number.',
};

/** Settings → Payment methods: which tenders the till offers, and what they are called. */
export function PaymentsPage() {
  const { draft, patch, submit, save } = useSettingsDraft();
  const set = (i: number, p: Partial<Settings['paymentMethods'][number]>) =>
    draft && patch({ paymentMethods: draft.paymentMethods.map((m, j) => (j === i ? { ...m, ...p } : m)) });

  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Payment methods</CardTitle>
          <CardDescription>
            The till shows the methods that are on, with your names for them. Split payments (cash plus one other)
            appear when cash and another method are on.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!draft ? (
            <Skeleton className="h-60 w-full" />
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {draft.paymentMethods.map((m, i) => (
                  <li key={m.method} className="grid items-center gap-3 p-3 sm:grid-cols-[auto_14rem_1fr]">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={m.enabled}
                        onChange={(e) => set(i, { enabled: e.target.checked })}
                      />
                      On
                    </label>
                    <Input
                      aria-label={`Name for ${m.method}`}
                      value={m.label}
                      onChange={(e) => set(i, { label: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">{HELP[m.method]}</p>
                  </li>
                ))}
              </ul>
              <SaveBar save={save} note="Tills pick this up the next time they open." />
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
