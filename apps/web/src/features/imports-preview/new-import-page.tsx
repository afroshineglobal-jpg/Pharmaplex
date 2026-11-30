import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  day,
  FX_RATE,
  IMPORT_PRODUCTS,
  type ImportLine,
  naira,
  productById,
  registrationValid,
  SUPPLIERS,
  usd,
} from './data';
import { PreviewNote, selectClass } from './parts';
import { importActions } from './store';

export function NewImportPage() {
  const navigate = useNavigate();
  const [supplierId, setSupplierId] = useState(SUPPLIERS[0]!.id);
  const [mode, setMode] = useState<'Sea' | 'Air'>('Sea');
  const [incoterm, setIncoterm] = useState<'FOB' | 'CIF'>('FOB');
  const [lines, setLines] = useState<ImportLine[]>([]);
  const [pick, setPick] = useState(IMPORT_PRODUCTS[0]!.id);

  const total = lines.reduce((s, l) => s + l.qty * l.unitUsd, 0);
  const expired = lines.filter((l) => {
    const p = productById(l.productId);
    return p && !registrationValid(p);
  });
  const ready = lines.length > 0 && lines.every((l) => l.qty > 0) && expired.length === 0;

  const add = () => {
    const p = productById(pick);
    if (!p || lines.some((l) => l.productId === pick)) return;
    setLines([...lines, { productId: p.id, qty: 1_000, unitUsd: p.unitUsd }]);
  };

  const submit = () => {
    const id = importActions.create({
      supplierId,
      mode,
      incoterm,
      lines,
      stage: 0,
      approvals: {},
      documents: [],
      milestones: [{ stage: 0, at: new Date().toISOString() }],
      raisedBy: 'You (import officer)',
    });
    void navigate({ to: '/system/imports/$importId', params: { importId: id } });
  };

  return (
    <div className="space-y-6">
      <PreviewNote />
      <Link to="/system/imports" className="text-sm text-muted-foreground hover:text-foreground">
        ← All imports
      </Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">New import requisition</h1>
        <p className="text-muted-foreground">
          Choose the supplier and products. It goes to the superintendent pharmacist and the owner for approval.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Supplier and shipping</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="supplier">Foreign supplier</Label>
            <select
              id="supplier"
              className={selectClass}
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              {SUPPLIERS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.flag} {s.name} ({s.country})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mode">Freight</Label>
            <select
              id="mode"
              className={selectClass}
              value={mode}
              onChange={(e) => setMode(e.target.value as 'Sea' | 'Air')}
            >
              <option>Sea</option>
              <option>Air</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="incoterm">Terms</Label>
            <select
              id="incoterm"
              className={selectClass}
              value={incoterm}
              onChange={(e) => setIncoterm(e.target.value as 'FOB' | 'CIF')}
            >
              <option value="FOB">FOB: we pay freight and insurance</option>
              <option value="CIF">CIF: supplier pays freight and insurance</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
          <CardDescription>Only products with a valid NAFDAC registration can be imported.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Product"
              className={`${selectClass} max-w-md`}
              value={pick}
              onChange={(e) => setPick(e.target.value)}
            >
              {IMPORT_PRODUCTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.pack}){registrationValid(p) ? '' : ' · registration expired'}
                </option>
              ))}
            </select>
            <Button variant="outline" onClick={add}>
              <Plus /> Add product
            </Button>
          </div>

          {lines.length > 0 && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>NAFDAC reg.</TableHead>
                    <TableHead className="w-32 text-right">Packs</TableHead>
                    <TableHead className="w-28 text-right">Unit (USD)</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l) => {
                    const p = productById(l.productId)!;
                    const valid = registrationValid(p);
                    return (
                      <TableRow key={l.productId}>
                        <TableCell>{p.name}</TableCell>
                        <TableCell className={valid ? 'font-mono text-xs' : 'font-mono text-xs text-destructive'}>
                          {p.nafdac}
                          <span className="block">
                            {valid ? `to ${day(p.nafdacExpires)}` : `expired ${day(p.nafdacExpires)}`}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min={1}
                            aria-label={`Packs of ${p.name}`}
                            className="ml-auto h-8 w-28 text-right"
                            value={l.qty}
                            onChange={(e) =>
                              setLines(
                                lines.map((x) =>
                                  x.productId === l.productId
                                    ? { ...x, qty: Math.max(0, Number(e.target.value) || 0) }
                                    : x,
                                ),
                              )
                            }
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{usd(l.unitUsd)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{usd(l.qty * l.unitUsd)}</TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove ${p.name}`}
                            onClick={() => setLines(lines.filter((x) => x.productId !== l.productId))}
                          >
                            <Trash2 />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {expired.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription>
                {expired.map((l) => productById(l.productId)?.name).join(', ')}: the NAFDAC registration has expired.
                Renew it before importing, or remove the product.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4">
        <div>
          <p className="text-sm text-muted-foreground">Goods value</p>
          <p className="text-xl font-bold tabular-nums">
            {usd(total)} <span className="text-sm font-normal text-muted-foreground">≈ {naira(total * FX_RATE)}</span>
          </p>
        </div>
        <Button size="lg" disabled={!ready} onClick={submit}>
          Submit for approval
        </Button>
      </div>
    </div>
  );
}
