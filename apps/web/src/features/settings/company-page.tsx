import type { Settings } from '@pharmaplex/contracts';
import { CURRENCIES } from '@pharmaplex/domain';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Skeleton } from '@pharmaplex/ui';
import { money } from '../../format';
import { selectClass, SettingsHeader } from './parts';
import { SaveBar, useSettingsDraft } from './settings-draft';

/** Settings → Company: the name, currency, country and contact details. */
export function CompanyPage() {
  const { draft, patch, submit, save } = useSettingsDraft();
  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Company</CardTitle>
          <CardDescription>Shown on receipts, reports and the till.</CardDescription>
        </CardHeader>
        <CardContent>
          {!draft ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-1.5">
                <Label htmlFor="name">Company name</Label>
                <Input id="name" value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="currency">Currency</Label>
                  <select
                    id="currency"
                    className={selectClass}
                    value={draft.currency}
                    onChange={(e) => patch({ currency: e.target.value as Settings['currency'] })}
                  >
                    {Object.entries(CURRENCIES).map(([code, c]) => (
                      <option key={code} value={code}>
                        {code} · {c.name} ({c.symbol})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Changes how amounts are shown; it does not convert them.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="country">Country code</Label>
                  <Input
                    id="country"
                    maxLength={2}
                    className="uppercase"
                    value={draft.country}
                    onChange={(e) => patch({ country: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Two letters, for example US, GB or NG.</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" value={draft.phone ?? ''} onChange={(e) => patch({ phone: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={draft.email ?? ''}
                    onChange={(e) => patch({ email: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="address">Head office address</Label>
                <Input id="address" value={draft.address ?? ''} onChange={(e) => patch({ address: e.target.value })} />
              </div>
              <SaveBar save={save} note={`Amounts now show as ${money(125050n)}.`} />
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
