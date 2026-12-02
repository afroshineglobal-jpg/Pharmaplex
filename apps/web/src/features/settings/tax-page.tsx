import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Skeleton } from '@pharmaplex/ui';
import { money } from '../../format';
import { SettingsHeader } from './parts';
import { SaveBar, useSettingsDraft } from './settings-draft';

/** Settings → Tax & receipts: the tax added at the till, and what each receipt says. */
export function TaxPage() {
  const { draft, patch, submit, save } = useSettingsDraft();
  const rate = draft ? draft.taxRateBps / 100 : 0;
  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      {!draft ? (
        <Skeleton className="h-60 w-full" />
      ) : (
        <form className="grid gap-6 lg:grid-cols-[1fr_320px]" onSubmit={submit}>
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Tax</CardTitle>
                <CardDescription>
                  Added at the till to products that are not marked exempt. Past sales keep the tax they were sold with.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tax-name">Name on receipts</Label>
                  <Input
                    id="tax-name"
                    value={draft.taxName}
                    onChange={(e) => patch({ taxName: e.target.value })}
                    placeholder="VAT"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tax-rate">Rate (%)</Label>
                  <Input
                    id="tax-rate"
                    type="number"
                    min={0}
                    max={50}
                    step={0.01}
                    value={rate}
                    onChange={(e) => patch({ taxRateBps: Math.round(Number(e.target.value || 0) * 100) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tax-number">Tax number (optional)</Label>
                  <Input
                    id="tax-number"
                    value={draft.taxNumber ?? ''}
                    onChange={(e) => patch({ taxNumber: e.target.value })}
                    placeholder="VAT reg. no. or TIN"
                  />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Receipts</CardTitle>
                <CardDescription>The company name, address and phone come from the Company tab.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-header">Line under the company name (optional)</Label>
                  <Input
                    id="receipt-header"
                    value={draft.receiptHeader ?? ''}
                    onChange={(e) => patch({ receiptHeader: e.target.value })}
                    placeholder="Your neighbourhood pharmacy"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-footer">Message at the bottom</Label>
                  <textarea
                    id="receipt-footer"
                    rows={3}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs"
                    value={draft.receiptFooter ?? ''}
                    onChange={(e) => patch({ receiptFooter: e.target.value })}
                    placeholder="Thank you. Get well soon!"
                  />
                </div>
              </CardContent>
            </Card>
            <SaveBar save={save} note="New sales use these at once." />
          </div>
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Receipt preview</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mx-auto w-full max-w-[280px] bg-white px-3 py-4 font-mono text-[12px] leading-snug text-black ring-1 ring-border">
                <div className="text-center">
                  <div className="text-[14px] font-bold">{draft.name}</div>
                  {draft.receiptHeader && <div>{draft.receiptHeader}</div>}
                  {draft.address && <div>{draft.address}</div>}
                  {draft.phone && <div>Tel {draft.phone}</div>}
                  {draft.taxNumber && <div>{draft.taxNumber}</div>}
                </div>
                <div className="my-2 border-t border-dashed border-black" />
                <div className="flex justify-between">
                  <span>Paracetamol 500mg</span>
                  <span>{money(1000n)}</span>
                </div>
                <div className="my-2 border-t border-dashed border-black" />
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{money(1000n)}</span>
                </div>
                <div className="flex justify-between">
                  <span>
                    {draft.taxName} {rate}%
                  </span>
                  <span>{money(BigInt(Math.round(draft.taxRateBps / 10)))}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>TOTAL</span>
                  <span>{money(1000n + BigInt(Math.round(draft.taxRateBps / 10)))}</span>
                </div>
                <div className="my-2 border-t border-dashed border-black" />
                <div className="whitespace-pre-line text-center">
                  {draft.receiptFooter || 'Thank you. Get well soon!'}
                </div>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
    </>
  );
}
