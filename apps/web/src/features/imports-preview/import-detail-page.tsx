import {
  Badge,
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
import { Link, useParams } from '@tanstack/react-router';
import { Check, CheckCircle2, Clock, FileText, Plane, Ship, Upload, Warehouse } from 'lucide-react';
import {
  APPROVERS,
  chargesFor,
  day,
  DOCS_TO_LEAVE,
  FX_RATE,
  fobUsd,
  type ImportOrder,
  landedCost,
  naira,
  productById,
  STAGES,
  supplierById,
  usd,
} from './data';
import { PreviewNote, StageBadge, StageBar, StaffBox } from './parts';
import { blockers, importActions, useImportOrders } from './store';

export function ImportDetailPage() {
  const { importId } = useParams({ from: '/system/imports/$importId' });
  const order = useImportOrders().find((o) => o.id === importId);

  if (!order) {
    return (
      <div className="space-y-4">
        <PreviewNote />
        <p>Import order {importId} was not found.</p>
        <Button asChild variant="outline">
          <Link to="/system/imports">Back to imports</Link>
        </Button>
      </div>
    );
  }

  const s = supplierById(order.supplierId);
  return (
    <div className="space-y-6">
      <PreviewNote />
      <Link to="/system/imports" className="text-sm text-muted-foreground hover:text-foreground">
        ← All imports
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold tracking-tight">
            <span className="font-mono">{order.id}</span> <StageBadge stage={order.stage} />
          </h1>
          <p className="text-muted-foreground">
            {s?.flag} {s?.name}, {s?.country} · {order.mode} freight · {order.incoterm} · raised by {order.raisedBy}
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tabular-nums">{usd(fobUsd(order))}</p>
          <p className="text-sm text-muted-foreground">≈ {naira(fobUsd(order) * FX_RATE)} goods value</p>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <StageBar stage={order.stage} />
        </CardContent>
      </Card>

      <NextStep order={order} />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Lines order={order} />
          <LandedCost order={order} />
          {order.received && <Received order={order} />}
        </div>
        <div className="space-y-6">
          <Approvals order={order} />
          <Shipment order={order} />
          <Documents order={order} />
          <Timeline order={order} />
        </div>
      </div>
    </div>
  );
}

/** What the team does next on this order, and what is still missing. */
function NextStep({ order }: { order: ImportOrder }) {
  const missing = blockers(order);
  const last = STAGES.length - 1;
  if (order.stage === last) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-950">
        <CheckCircle2 className="size-6" aria-hidden />
        <p>
          Received into stock. The batches below are now sellable at the till and online, and their cost is the final
          landed cost.
        </p>
      </div>
    );
  }
  if (order.stage === last - 1) {
    return (
      <StaffBox title="Next: receive the goods at the warehouse">
        <span className="w-full text-amber-900">
          The storekeeper counts the cartons against the packing list and records each batch and expiry date. Stock
          enters at its landed cost.
        </span>
        <Button size="sm" onClick={() => importActions.receive(order.id)}>
          <Warehouse /> Receive into stock
        </Button>
      </StaffBox>
    );
  }
  if (order.stage === 0) {
    return (
      <StaffBox title="Next: approval">
        <span className="w-full text-amber-900">
          Two people approve every import: the superintendent pharmacist checks NAFDAC registrations and the products,
          and the owner checks the budget and supplier terms.
        </span>
        {APPROVERS.map((a) =>
          order.approvals[a.role] ? (
            <Badge key={a.role} variant="outline" className="text-success">
              <Check /> {a.role} approved
            </Badge>
          ) : (
            <Button key={a.role} size="sm" variant="outline" onClick={() => importActions.approve(order.id, a.role)}>
              Approve as {a.role.toLowerCase()}
            </Button>
          ),
        )}
        <Button size="sm" disabled={missing.length > 0} onClick={() => importActions.advance(order.id)}>
          Mark approved
        </Button>
      </StaffBox>
    );
  }
  return (
    <StaffBox title={`Next: move to “${STAGES[order.stage + 1]}”`}>
      <span className="w-full text-amber-900">
        {missing.length > 0
          ? `Still needed: ${missing.join(', ')}. Add them in Documents.`
          : order.stage === 4
            ? 'The shipment is on its way. Mark it arrived when the shipping line confirms the vessel has berthed.'
            : 'Everything needed for this step is on file.'}
      </span>
      <Button size="sm" disabled={missing.length > 0} onClick={() => importActions.advance(order.id)}>
        Move to “{STAGES[order.stage + 1]}”
      </Button>
    </StaffBox>
  );
}

function Lines({ order }: { order: ImportOrder }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Products</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>NAFDAC reg.</TableHead>
              <TableHead className="text-right">Packs</TableHead>
              <TableHead className="text-right">Unit (USD)</TableHead>
              <TableHead className="text-right">Total (USD)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.lines.map((l) => {
              const p = productById(l.productId);
              return (
                <TableRow key={l.productId}>
                  <TableCell>
                    {p?.name}
                    <span className="block text-xs text-muted-foreground">{p?.pack}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {p?.nafdac}
                    <span className="block text-muted-foreground">to {p && day(p.nafdacExpires)}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.qty.toLocaleString()}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(l.unitUsd)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{usd(l.qty * l.unitUsd)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function LandedCost({ order }: { order: ImportOrder }) {
  const charges = chargesFor(order);
  const lc = landedCost(order);
  const final = order.stage === STAGES.length - 1;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Charges and landed cost
          <Badge variant="outline">{final ? 'Final' : 'Estimate, updated as charges come in'}</Badge>
        </CardTitle>
        <CardDescription>
          Every cost of bringing the goods in is spread over the products by their share of the value, so each batch
          carries its true cost and margin. Rate: ₦{FX_RATE.toLocaleString()}/$.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Charge</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Goods ({order.incoterm})</TableCell>
              <TableCell>
                <Badge variant="outline">Proforma</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">{naira(fobUsd(order) * FX_RATE)}</TableCell>
            </TableRow>
            {charges.map((c) => (
              <TableRow key={c.name}>
                <TableCell>{c.name}</TableCell>
                <TableCell>
                  {order.stage >= c.knownFrom ? (
                    <Badge variant="outline" className="text-success">
                      Invoiced
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      Estimate
                    </Badge>
                  )}
                </TableCell>
                <TableCell
                  className={cn('text-right tabular-nums', order.stage < c.knownFrom && 'text-muted-foreground')}
                >
                  {naira(c.ngn)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold">
              <TableCell colSpan={2}>Total landed cost</TableCell>
              <TableCell className="text-right tabular-nums">{naira(lc.totalLanded)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Goods</TableHead>
              <TableHead className="text-right">Share of charges</TableHead>
              <TableHead className="text-right">Landed per pack</TableHead>
              <TableHead className="text-right">Sells at</TableHead>
              <TableHead className="text-right">Margin</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lc.lines.map((l) => (
              <TableRow key={l.productId}>
                <TableCell>{productById(l.productId)?.name}</TableCell>
                <TableCell className="text-right tabular-nums">{naira(l.fobNgn)}</TableCell>
                <TableCell className="text-right tabular-nums">{naira(l.allocated)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{naira(l.landedUnit)}</TableCell>
                <TableCell className="text-right tabular-nums">{naira(l.sellPrice)}</TableCell>
                <TableCell
                  className={cn('text-right tabular-nums', l.margin < 0.25 ? 'text-destructive' : 'text-success')}
                >
                  {(l.margin * 100).toFixed(0)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Received({ order }: { order: ImportOrder }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Received batches</CardTitle>
        <CardDescription>In stock at the Lekki Phase 1 warehouse, each traceable to this import.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Batch</TableHead>
              <TableHead>Expiry</TableHead>
              <TableHead className="text-right">Packs</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.received!.map((b) => (
              <TableRow key={b.batch}>
                <TableCell>{productById(b.productId)?.name}</TableCell>
                <TableCell className="font-mono">{b.batch}</TableCell>
                <TableCell>{day(b.expiry)}</TableCell>
                <TableCell className="text-right tabular-nums">{b.qty.toLocaleString()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Approvals({ order }: { order: ImportOrder }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Approvals</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {APPROVERS.map((a) => {
          const at = order.approvals[a.role];
          return (
            <div key={a.role} className="flex gap-3">
              {at ? (
                <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
              ) : (
                <Clock className="size-5 shrink-0 text-warning" aria-hidden />
              )}
              <div>
                <p className="font-medium">
                  {a.role} · {a.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {at ? `Approved ${day(at)}` : 'Waiting'} · {a.checks}
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function Shipment({ order }: { order: ImportOrder }) {
  const sh = order.shipment;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {order.mode === 'Sea' ? <Ship className="size-5" /> : <Plane className="size-5" />} Shipment
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {sh ? (
          <dl className="grid grid-cols-[90px_1fr] gap-y-1">
            <dt className="text-muted-foreground">Reference</dt>
            <dd className="font-mono text-xs">{sh.ref}</dd>
            {sh.container && (
              <>
                <dt className="text-muted-foreground">Container</dt>
                <dd className="font-mono text-xs">{sh.container}</dd>
              </>
            )}
            {sh.vessel && (
              <>
                <dt className="text-muted-foreground">{order.mode === 'Sea' ? 'Vessel' : 'Flight'}</dt>
                <dd>{sh.vessel}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Departed</dt>
            <dd>{day(sh.etd)}</dd>
            <dt className="text-muted-foreground">{order.stage >= 5 ? 'Arrived' : 'ETA'}</dt>
            <dd>{day(sh.eta)}</dd>
            <dt className="text-muted-foreground">Port</dt>
            <dd>{sh.port}</dd>
          </dl>
        ) : (
          <p className="text-muted-foreground">Booked when the supplier is ready to ship.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Documents({ order }: { order: ImportOrder }) {
  const stages = Object.keys(DOCS_TO_LEAVE).map(Number);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Documents</CardTitle>
        <CardDescription>Stored with the order. Preview: “Upload” just marks it received.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {stages.map((st) => {
          const docs = DOCS_TO_LEAVE[st]!;
          if (docs.length === 0) return null;
          const relevant = order.stage >= st;
          return (
            <div key={st} className={cn(!relevant && 'opacity-50')}>
              <p className="pb-1 text-xs font-medium text-muted-foreground uppercase">For “{STAGES[st + 1]}”</p>
              <ul className="space-y-1">
                {docs.map((doc) => {
                  const has = order.documents.includes(doc);
                  return (
                    <li key={doc} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        {has ? (
                          <FileText className="size-4 text-success" aria-hidden />
                        ) : (
                          <FileText className="size-4 text-muted-foreground" aria-hidden />
                        )}
                        {doc}
                      </span>
                      {has ? (
                        <Check className="size-4 text-success" aria-label="On file" />
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7"
                          disabled={!relevant}
                          onClick={() => importActions.addDocument(order.id, doc)}
                        >
                          <Upload /> Upload
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function Timeline({ order }: { order: ImportOrder }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-2 border-l border-border pl-4 text-sm">
          {[...order.milestones].reverse().map((m) => (
            <li key={`${m.stage}-${m.at}`} className="relative">
              <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-primary" aria-hidden />
              <p className="font-medium">{STAGES[m.stage]}</p>
              <p className="text-xs text-muted-foreground">{day(m.at)}</p>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
