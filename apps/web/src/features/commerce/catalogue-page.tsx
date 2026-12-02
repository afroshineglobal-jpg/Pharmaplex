import type { CatalogueRow, ProductVisibility } from '@pharmaplex/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { useState } from 'react';
import { money, parseMoney } from '../../format';
import { useSession } from '../../app/session';
import { SaveError, selectClass } from '../settings/parts';
import { productImageUrl } from './product-photos';
import { useBulkVisibility, useCatalogue, useSavePrice, useSetVisibility } from './use-commerce';

const CHANNELS: { value: CatalogueRow['salesChannel']; label: string }[] = [
  { value: 'BOTH', label: 'Retail and wholesale' },
  { value: 'RETAIL', label: 'Retail only' },
  { value: 'WHOLESALE', label: 'Wholesale only' },
  { value: 'INTERNAL_ONLY', label: 'Internal only (never listed)' },
];

const CLASSES: { value: CatalogueRow['drugClass']; label: string }[] = [
  { value: 'OTC', label: 'OTC' },
  { value: 'POM', label: 'Prescription (POM)' },
  { value: 'CONTROLLED', label: 'Controlled' },
  { value: 'NARCOTIC', label: 'Narcotic' },
  { value: 'PSYCHOTROPIC', label: 'Psychotropic' },
];

const CONTROLLED = ['CONTROLLED', 'NARCOTIC', 'PSYCHOTROPIC'];

/** Online selling → Catalogue: what the online shop and wholesale buyers see, and at what price (ACR-07). */
export function CataloguePage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [ticked, setTicked] = useState<string[]>([]);
  const rows = useCatalogue(search);
  const setVisibility = useSetVisibility();
  const bulk = useBulkVisibility();
  const change = (id: string, c: ProductVisibility) => setVisibility.mutate({ id, change: c });
  const bulkChange = (c: ProductVisibility) =>
    bulk.mutate({ productIds: ticked, change: c }, { onSuccess: () => setTicked([]) });
  const all = rows.data ?? [];
  const slug = useSession().data?.tenant.slug;
  const listed = (r: CatalogueRow) => [r.listedRetail && 'Online', r.listedWholesale && 'Wholesale'].filter(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Online catalogue</h1>
        <p className="text-sm text-muted-foreground">
          Choose what the online shop and wholesale buyers can see, each product’s drug class, and wholesale prices. The
          till is not affected.
        </p>
      </div>
      <Card>
        <CardHeader className="gap-3">
          <CardTitle>Products</CardTitle>
          <CardDescription>
            Controlled, narcotic and psychotropic lines always wait for a pharmacist, whatever the prescription mode in
            Settings → Online selling. Products with no online price sell at their till price.
          </CardDescription>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(q.trim());
            }}
          >
            <Input
              className="max-w-xs"
              placeholder="Search name, generic or SKU"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>
          {ticked.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2 text-sm">
              <span className="font-medium">{ticked.length} ticked:</span>
              <Button size="sm" variant="outline" onClick={() => bulkChange({ visibleOnline: true })}>
                List online
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkChange({ visibleOnline: false })}>
                Hide online
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkChange({ visibleWholesale: true })}>
                List to wholesale
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkChange({ visibleWholesale: false })}>
                Hide from wholesale
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setTicked([])}>
                Clear
              </Button>
            </div>
          )}
          <SaveError error={setVisibility.error ?? bulk.error} />
        </CardHeader>
        <CardContent>
          {rows.isPending ? (
            <Skeleton className="h-80 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">
                    <input
                      type="checkbox"
                      aria-label="Tick all"
                      checked={all.length > 0 && ticked.length === all.length}
                      onChange={(e) => setTicked(e.target.checked ? all.map((r) => r.id) : [])}
                    />
                  </TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Drug class</TableHead>
                  <TableHead>Sold through</TableHead>
                  <TableHead className="text-center">Online</TableHead>
                  <TableHead className="text-center">Wholesale</TableHead>
                  <TableHead>Wholesale price</TableHead>
                  <TableHead>Listed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {all.map((r) => (
                  <TableRow key={r.id} className={r.active ? '' : 'opacity-50'}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Tick ${r.name}`}
                        checked={ticked.includes(r.id)}
                        onChange={(e) =>
                          setTicked((t) => (e.target.checked ? [...t, r.id] : t.filter((x) => x !== r.id)))
                        }
                      />
                    </TableCell>
                    <TableCell className="flex items-center gap-3">
                      {r.imageId && slug ? (
                        <img
                          src={productImageUrl(slug, r.imageId)}
                          alt=""
                          className="size-10 shrink-0 rounded border border-border bg-white object-contain"
                        />
                      ) : (
                        <span
                          className="size-10 shrink-0 rounded border border-dashed border-border"
                          title="No photo"
                        />
                      )}
                      <div>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.sku} · {r.category} · till {money(r.packPriceKobo)}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <select
                        aria-label={`Drug class of ${r.name}`}
                        className={selectClass}
                        value={r.drugClass}
                        onChange={(e) => change(r.id, { drugClass: e.target.value as CatalogueRow['drugClass'] })}
                      >
                        {CLASSES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      {CONTROLLED.includes(r.drugClass) && (
                        <div className="mt-1 text-xs text-amber-700">Pharmacist always checks</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <select
                        aria-label={`Channels of ${r.name}`}
                        className={selectClass}
                        value={r.salesChannel}
                        onChange={(e) => change(r.id, { salesChannel: e.target.value as CatalogueRow['salesChannel'] })}
                      >
                        {CHANNELS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </TableCell>
                    <TableCell className="text-center">
                      <input
                        type="checkbox"
                        aria-label={`${r.name} online`}
                        disabled={r.salesChannel === 'INTERNAL_ONLY' || r.salesChannel === 'WHOLESALE'}
                        checked={r.visibleOnline}
                        onChange={(e) => change(r.id, { visibleOnline: e.target.checked })}
                      />
                    </TableCell>
                    <TableCell className="text-center">
                      <input
                        type="checkbox"
                        aria-label={`${r.name} wholesale`}
                        disabled={r.salesChannel === 'INTERNAL_ONLY' || r.salesChannel === 'RETAIL'}
                        checked={r.visibleWholesale}
                        onChange={(e) => change(r.id, { visibleWholesale: e.target.checked })}
                      />
                    </TableCell>
                    <TableCell>
                      <WholesalePrice row={r} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {listed(r).length ? (
                          listed(r).map((l) => (
                            <Badge key={String(l)} variant="secondary">
                              {l}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">Not listed</span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Wholesale pack price and minimum packs; empty price goes back to the till price. */
function WholesalePrice({ row }: { row: CatalogueRow }) {
  const initial = row.wholesalePriceKobo ? (Number(row.wholesalePriceKobo) / 100).toFixed(2) : '';
  const [price, setPrice] = useState(initial);
  const [min, setMin] = useState(String(row.wholesaleMinPacks ?? 1));
  const save = useSavePrice();
  const dirty = price !== initial || min !== String(row.wholesaleMinPacks ?? 1);
  const submit = () => {
    if (!price.trim()) return save.mutate({ channel: 'wholesale', productId: row.id, body: null });
    const minor = parseMoney(price);
    if (!minor) return;
    save.mutate({
      channel: 'wholesale',
      productId: row.id,
      body: { packPriceKobo: minor, minPacks: Math.max(1, Number(min) || 1) },
    });
  };
  return (
    <div className="flex items-center gap-1">
      <Input
        aria-label={`Wholesale price of ${row.name}`}
        className="h-8 w-24"
        inputMode="decimal"
        placeholder="Till price"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
      />
      <Input
        aria-label={`Minimum packs of ${row.name}`}
        className="h-8 w-14"
        type="number"
        min={1}
        title="Minimum packs per order"
        value={min}
        onChange={(e) => setMin(e.target.value)}
      />
      {dirty && (
        <Button size="sm" className="h-8" disabled={save.isPending} onClick={submit}>
          Save
        </Button>
      )}
    </div>
  );
}
