import type { LocationAdmin, SaveLocation } from '@pharmaplex/contracts';
import {
  Badge,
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
import { Clock, MapPin, Pencil, Phone, Plus, Store, Warehouse } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SaveError, selectClass, SettingsHeader } from './parts';
import { useAdminLocations, useSaveLocation } from './use-identity';

const EMPTY: SaveLocation = {
  name: '',
  kind: 'BRANCH',
  city: '',
  address: '',
  phone: '',
  openingHours: '',
  suppliedById: null,
  active: true,
};

/** Settings → Outlets & warehouses: where the company sells and keeps stock. */
export function LocationsPage() {
  const locations = useAdminLocations();
  const [editing, setEditing] = useState<{ id: string | null; form: SaveLocation } | null>(null);
  const warehouses = locations.data?.filter((l) => l.kind === 'WAREHOUSE' && l.active) ?? [];
  const edit = (l: LocationAdmin) =>
    setEditing({
      id: l.id,
      form: {
        name: l.name,
        kind: l.kind,
        city: l.city,
        address: l.address ?? '',
        phone: l.phone ?? '',
        openingHours: l.openingHours ?? '',
        geoLat: l.geoLat,
        geoLng: l.geoLng,
        suppliedById: l.suppliedById,
        active: l.active,
      },
    });

  return (
    <>
      <SettingsHeader
        title="Settings"
        lead="Set up your company, its outlets and warehouses, and who can do what."
        action={
          <Button onClick={() => setEditing({ id: null, form: { ...EMPTY, suppliedById: warehouses[0]?.id ?? null } })}>
            <Plus /> Add outlet or warehouse
          </Button>
        }
      />
      {editing && (
        <LocationForm
          key={editing.id ?? 'new'}
          id={editing.id}
          initial={editing.form}
          warehouses={warehouses}
          onClose={() => setEditing(null)}
        />
      )}
      {locations.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {locations.data?.map((l) => (
            <Card key={l.id} className={l.active ? '' : 'opacity-60'}>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2">
                    {l.kind === 'WAREHOUSE' ? (
                      <Warehouse className="size-5 text-primary" />
                    ) : (
                      <Store className="size-5 text-primary" />
                    )}
                    {l.name}
                  </CardTitle>
                  <CardDescription className="flex flex-wrap gap-1">
                    <Badge variant="secondary">{l.kind === 'WAREHOUSE' ? 'Warehouse' : 'Outlet'}</Badge>
                    {!l.active && <Badge variant="outline">Closed</Badge>}
                  </CardDescription>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Edit ${l.name}`} onClick={() => edit(l)}>
                  <Pencil />
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <p className="flex gap-2">
                  <MapPin className="size-4 shrink-0 text-muted-foreground" />{' '}
                  {[l.address, l.city].filter(Boolean).join(', ')}
                </p>
                {l.phone && (
                  <p className="flex gap-2">
                    <Phone className="size-4 shrink-0 text-muted-foreground" /> {l.phone}
                  </p>
                )}
                {l.openingHours && (
                  <p className="flex gap-2">
                    <Clock className="size-4 shrink-0 text-muted-foreground" /> {l.openingHours}
                  </p>
                )}
                {l.kind === 'BRANCH' && (
                  <p className="text-muted-foreground">Restocked from {l.suppliedByName ?? 'no warehouse set'}</p>
                )}
                <p className="text-muted-foreground">
                  {l.userCount} staff · {l.stockUnits.toLocaleString()} units in stock
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function LocationForm({
  id,
  initial,
  warehouses,
  onClose,
}: {
  id: string | null;
  initial: SaveLocation;
  warehouses: LocationAdmin[];
  onClose: () => void;
}) {
  const save = useSaveLocation();
  const [f, setF] = useState(initial);
  const set = (p: Partial<SaveLocation>) => setF({ ...f, ...p });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ id, body: f }, { onSuccess: onClose });
  };
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle>{id ? `Edit ${initial.name}` : 'Add an outlet or warehouse'}</CardTitle>
        <CardDescription>
          Outlets sell to customers and have tills. Warehouses hold stock and restock outlets.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="l-name">Name</Label>
              <Input
                id="l-name"
                value={f.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="Victoria Island Outlet"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="l-kind">Type</Label>
              <select
                id="l-kind"
                className={selectClass}
                value={f.kind}
                onChange={(e) => set({ kind: e.target.value as SaveLocation['kind'] })}
              >
                <option value="BRANCH">Outlet (sells, has tills)</option>
                <option value="WAREHOUSE">Warehouse (holds stock)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="l-city">City</Label>
              <Input id="l-city" value={f.city} onChange={(e) => set({ city: e.target.value })} placeholder="Lagos" />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="l-address">Address</Label>
              <Input id="l-address" value={f.address ?? ''} onChange={(e) => set({ address: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="l-phone">Phone</Label>
              <Input id="l-phone" value={f.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="l-hours">Opening hours</Label>
              <Input
                id="l-hours"
                value={f.openingHours ?? ''}
                onChange={(e) => set({ openingHours: e.target.value })}
                placeholder="Mon–Sat 8:00–21:00, Sun 12:00–18:00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="l-geo">Map position (latitude, longitude)</Label>
              <Input
                id="l-geo"
                placeholder="6.6018, 3.3515"
                defaultValue={f.geoLat != null && f.geoLng != null ? `${f.geoLat}, ${f.geoLng}` : ''}
                onChange={(e) => {
                  const m = e.target.value.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
                  set(m ? { geoLat: Number(m[1]), geoLng: Number(m[2]) } : { geoLat: null, geoLng: null });
                }}
              />
              <p className="text-xs text-muted-foreground">
                Online deliveries go to the nearest outlet that has everything. Copy it from Google Maps.
              </p>
            </div>
            {f.kind === 'BRANCH' && (
              <div className="space-y-1.5">
                <Label htmlFor="l-supply">Restocked from</Label>
                <select
                  id="l-supply"
                  className={selectClass}
                  value={f.suppliedById ?? ''}
                  onChange={(e) => set({ suppliedById: e.target.value || null })}
                >
                  <option value="">No warehouse</option>
                  {warehouses
                    .filter((w) => w.id !== id)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
          {id && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.active ?? true} onChange={(e) => set({ active: e.target.checked })} />
              Open. Untick to close it: it leaves every list but keeps its history. It must have no stock, open shifts
              or staff.
            </label>
          )}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              {id ? 'Save' : 'Add'}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
