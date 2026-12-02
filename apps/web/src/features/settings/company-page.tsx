import type { Settings } from '@pharmaplex/contracts';
import { CURRENCIES } from '@pharmaplex/domain';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Skeleton,
} from '@pharmaplex/ui';
import { Check } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { money, setCurrency } from '../../format';
import { SaveError, selectClass, SettingsHeader } from './parts';
import { useSaveSettings, useSettings } from './use-identity';

/** Settings → Company: the name on receipts and reports, the currency, the country. */
export function CompanyPage() {
  const settings = useSettings();
  const save = useSaveSettings();
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (settings.data && !form) setForm(settings.data);
  }, [settings.data, form]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    save.mutate(form, { onSuccess: (s) => setCurrency(s.currency) });
  };

  return (
    <>
      <SettingsHeader title="Settings" lead="Your company, its people and what each role can do." />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Company</CardTitle>
          <CardDescription>Shown on receipts, reports and the till.</CardDescription>
        </CardHeader>
        <CardContent>
          {!form ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-1.5">
                <Label htmlFor="name">Company name</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="currency">Currency</Label>
                  <select
                    id="currency"
                    className={selectClass}
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value as Settings['currency'] })}
                  >
                    {Object.entries(CURRENCIES).map(([code, c]) => (
                      <option key={code} value={code}>
                        {code} · {c.name} ({c.symbol})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Prices and totals are shown in this currency. Changing it does not convert amounts.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="country">Country code</Label>
                  <Input
                    id="country"
                    maxLength={2}
                    className="uppercase"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Two letters, for example US, GB or NG.</p>
                </div>
              </div>
              <SaveError error={save.error} />
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={save.isPending}>
                  Save
                </Button>
                {save.isSuccess && (
                  <span className="flex items-center gap-1 text-sm text-success">
                    <Check className="size-4" /> Saved. Amounts now show as {money(125050n)}.
                  </span>
                )}
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
