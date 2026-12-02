import type { CommerceSettings } from '@pharmaplex/contracts';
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
import { type FormEvent, useEffect, useState } from 'react';
import { useCommerceSettings, useSaveCommerceSettings } from '../commerce/use-commerce';
import { SaveError, selectClass, SettingsHeader } from './parts';

const MODES: { value: CommerceSettings['onlineRxMode']; label: string; help: string }[] = [
  {
    value: 'STRICT',
    label: 'Strict',
    help: 'The customer uploads a prescription and a pharmacist approves it before the order ships.',
  },
  {
    value: 'SEMI_STRICT',
    label: 'Semi-strict',
    help: 'The order ships once a prescription is attached; a pharmacist reviews it after.',
  },
  {
    value: 'BYPASS_ALLOWED',
    label: 'Bypass allowed',
    help: 'The order may ship without a prescription if a reason is written; a pharmacist sees it after.',
  },
];

/** Settings → Online selling: prescription checks for online orders, and how long a basket holds stock. */
export function OnlineSellingPage() {
  const settings = useCommerceSettings();
  const save = useSaveCommerceSettings();
  const [draft, setDraft] = useState<CommerceSettings | null>(null);
  useEffect(() => {
    if (settings.data) setDraft(settings.data);
  }, [settings.data]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft) save.mutate(draft);
  };
  const mode = (key: 'onlineRxMode' | 'wholesaleRxMode', title: string) =>
    draft && (
      <div className="space-y-1.5">
        <Label htmlFor={key}>{title}</Label>
        <select
          id={key}
          className={selectClass}
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value as CommerceSettings['onlineRxMode'] })}
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">{MODES.find((m) => m.value === draft[key])?.help}</p>
      </div>
    );

  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Online selling</CardTitle>
          <CardDescription>
            For orders from the online shop and wholesale buyers. The till keeps its own prescription check. Controlled,
            narcotic and psychotropic lines always wait for a pharmacist.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!draft ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <form className="space-y-5" onSubmit={submit}>
              <div className="grid gap-5 sm:grid-cols-2">
                {mode('onlineRxMode', 'Prescriptions, online shop')}
                {mode('wholesaleRxMode', 'Prescriptions, wholesale')}
              </div>
              <div className="max-w-xs space-y-1.5">
                <Label htmlFor="hold">Hold stock in an unpaid basket for (minutes)</Label>
                <Input
                  id="hold"
                  type="number"
                  min={1}
                  max={1440}
                  value={draft.reservationHoldMinutes}
                  onChange={(e) => setDraft({ ...draft, reservationHoldMinutes: Number(e.target.value || 1) })}
                />
              </div>
              <SaveError error={save.error} />
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Saving…' : 'Save'}
                </Button>
                {save.isSuccess && (
                  <span className="text-sm text-muted-foreground">Saved. New orders use it at once.</span>
                )}
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
