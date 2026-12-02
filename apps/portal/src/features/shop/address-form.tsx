import type { AddressDto } from '@pharmaplex/contracts';
import { Button, Input, Label } from '@pharmaplex/ui';
import { LocateFixed } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { errorText } from './parts';
import { shopApi, shopPath } from './shop-api';

/** A new delivery address. "Use my location" fills the map position, which picks the nearest branch. */
export function AddressForm({ onSaved, onCancel }: { onSaved: (a: AddressDto) => void; onCancel?: () => void }) {
  const [a, setA] = useState({ line1: '', area: '', state: 'Lagos', landmark: '', contactPhone: '' });
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      (p) => setGeo({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) }),
      () => setError('Could not read your location; the address alone is fine'),
      { timeout: 10_000 },
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await shopApi.post<AddressDto>(shopPath('/addresses'), {
        purpose: 'HOME',
        line1: a.line1,
        area: a.area || null,
        state: a.state,
        landmark: a.landmark || null,
        contactPhone: a.contactPhone || null,
        geoLat: geo?.lat ?? null,
        geoLng: geo?.lng ?? null,
        isDefault: true,
      });
      onSaved(res.data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3 rounded-md border border-border p-3" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="a-line1">Street address</Label>
        <Input
          id="a-line1"
          value={a.line1}
          onChange={(e) => setA({ ...a, line1: e.target.value })}
          placeholder="12 Admiralty Way"
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="a-area">Area</Label>
          <Input
            id="a-area"
            value={a.area}
            onChange={(e) => setA({ ...a, area: e.target.value })}
            placeholder="Lekki Phase 1"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="a-state">State</Label>
          <Input id="a-state" value={a.state} onChange={(e) => setA({ ...a, state: e.target.value })} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input
          placeholder="Landmark (optional)"
          value={a.landmark}
          onChange={(e) => setA({ ...a, landmark: e.target.value })}
        />
        <Input
          placeholder="Phone for the rider (optional)"
          value={a.contactPhone}
          onChange={(e) => setA({ ...a, contactPhone: e.target.value })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={locate}>
          <LocateFixed /> {geo ? 'Location added' : 'Use my location'}
        </Button>
        <span className="text-xs text-muted-foreground">Helps us send your order from the nearest branch.</span>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || a.line1.trim().length < 3 || a.state.trim().length < 2}>
          Save address
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
