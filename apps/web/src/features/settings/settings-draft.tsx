import type { Settings } from '@pharmaplex/contracts';
import { Button } from '@pharmaplex/ui';
import { Check } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { setCompany } from '../../format';
import { SaveError } from './parts';
import { useSaveSettings, useSettings } from './use-identity';

/** The company settings being edited on one Settings page, saved as a whole. */
export function useSettingsDraft() {
  const settings = useSettings();
  const save = useSaveSettings();
  const [draft, setDraft] = useState<Settings | null>(null);
  useEffect(() => {
    if (settings.data && !draft) setDraft(settings.data);
  }, [settings.data, draft]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    save.mutate(draft, {
      onSuccess: (s) =>
        setCompany({
          currency: s.currency,
          taxName: s.taxName,
          taxRateBps: s.taxRateBps,
          paymentMethods: s.paymentMethods.filter((m) => m.enabled),
        }),
    });
  };
  const patch = (p: Partial<Settings>) => draft && setDraft({ ...draft, ...p });
  return { draft, patch, submit, save };
}

export function SaveBar({ save, note }: { save: ReturnType<typeof useSaveSettings>; note?: string }) {
  return (
    <div className="space-y-3">
      <SaveError error={save.error} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        {save.isSuccess && (
          <span className="flex items-center gap-1 text-sm text-success">
            <Check className="size-4" /> Saved{note ? `. ${note}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}
