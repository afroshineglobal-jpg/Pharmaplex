import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pharmaplex/ui';
import type { ReactNode } from 'react';

/** A page heading with a short line under it. */
export function PageHeader({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="space-y-1">
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
      <p className="text-muted-foreground">{lead}</p>
    </div>
  );
}

/** Marks a section that arrives in a later phase, so nobody mistakes the skeleton for a broken page. */
export function ComingSoon({ title, phase, children }: { title: string; phase: string; children: ReactNode }) {
  return (
    <Card className="border-dashed">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{title}</CardTitle>
          <Badge variant="secondary">{phase}</Badge>
        </div>
        <CardDescription>{children}</CardDescription>
      </CardHeader>
      <CardContent />
    </Card>
  );
}
