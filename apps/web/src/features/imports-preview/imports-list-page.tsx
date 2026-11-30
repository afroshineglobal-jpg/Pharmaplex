import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { Anchor, ClipboardCheck, Plane, Plus, Ship, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { day, FX_RATE, fobUsd, naira, STAGES, supplierById, usd } from './data';
import { PreviewNote, StageBadge } from './parts';
import { useImportOrders } from './store';

const FILTERS = [
  { label: 'All', test: () => true },
  { label: 'Awaiting approval', test: (s: number) => s === 0 },
  { label: 'Preparing', test: (s: number) => s >= 1 && s <= 3 },
  { label: 'In transit', test: (s: number) => s === 4 },
  { label: 'At port', test: (s: number) => s === 5 || s === 6 },
  { label: 'Received', test: (s: number) => s === 7 },
];

export function ImportsListPage() {
  const orders = useImportOrders();
  const [filter, setFilter] = useState(0);
  const open = orders.filter((o) => o.stage < STAGES.length - 1);
  const openUsd = open.reduce((s, o) => s + fobUsd(o), 0);
  const shown = orders.filter((o) => FILTERS[filter]!.test(o.stage));

  return (
    <div className="space-y-6">
      <PreviewNote />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Imports</h1>
          <p className="text-muted-foreground">
            Import orders from foreign suppliers, from requisition to sellable stock.
          </p>
        </div>
        <Button asChild>
          <Link to="/system/imports/new">
            <Plus /> New import requisition
          </Link>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={ClipboardCheck} label="Awaiting approval" value={orders.filter((o) => o.stage === 0).length} />
        <Stat icon={Ship} label="In transit" value={orders.filter((o) => o.stage === 4).length} />
        <Stat
          icon={Anchor}
          label="At port or in customs"
          value={orders.filter((o) => o.stage === 5 || o.stage === 6).length}
        />
        <Card className="gap-1 py-4">
          <CardContent className="space-y-1 px-4">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Warehouse className="size-4" aria-hidden /> Open orders value
            </p>
            <p className="text-2xl font-bold tabular-nums">{usd(openUsd)}</p>
            <p className="text-xs text-muted-foreground">
              ≈ {naira(openUsd * FX_RATE)} at ₦{FX_RATE.toLocaleString()}/$
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Import orders</CardTitle>
          <CardDescription>
            Click an order to see approvals, documents, shipment, charges and landed cost.
          </CardDescription>
          <div className="flex flex-wrap gap-2 pt-2">
            {FILTERS.map((f, i) => (
              <button
                key={f.label}
                type="button"
                onClick={() => setFilter(i)}
                className={cn(
                  'rounded-full px-3 py-1 text-sm',
                  filter === i ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead className="text-right">Goods value</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>ETA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((o) => {
                const s = supplierById(o.supplierId);
                return (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link
                        to="/system/imports/$importId"
                        params={{ importId: o.id }}
                        className="font-mono font-medium text-primary hover:underline"
                      >
                        {o.id}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {o.lines.length} product{o.lines.length === 1 ? '' : 's'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {s?.name}
                      <span className="block text-xs text-muted-foreground">
                        {s?.flag} {s?.country}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1 text-sm">
                        {o.mode === 'Sea' ? <Ship className="size-4" /> : <Plane className="size-4" />} {o.mode}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{usd(fobUsd(o))}</TableCell>
                    <TableCell>
                      <StageBadge stage={o.stage} />
                    </TableCell>
                    <TableCell className="text-sm">{o.shipment ? day(o.shipment.eta) : '—'}</TableCell>
                  </TableRow>
                );
              })}
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    No orders at this stage.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Ship; label: string; value: number }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="space-y-1 px-4">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon className="size-4" aria-hidden /> {label}
        </p>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
