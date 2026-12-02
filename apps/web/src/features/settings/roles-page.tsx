import {
  defaultPermissions,
  FUNCTION_INFO,
  type Permission,
  PERMISSIONS,
  type RoleCode,
  type RoleDto,
} from '@pharmaplex/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  Input,
  Label,
  Skeleton,
} from '@pharmaplex/ui';
import { Copy, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SaveError, selectClass, SettingsHeader } from './parts';
import { useDeleteRole, useRoles, useSaveRole } from './use-identity';

const BASE_ROLES: { role: RoleCode; label: string; scope: string }[] = [
  { role: 'OWNER', label: 'Owner', scope: 'All branches and the warehouse' },
  { role: 'PHARMACIST', label: 'Pharmacist', scope: 'Their own branch' },
  { role: 'STOREKEEPER', label: 'Storekeeper', scope: 'Their own branch or warehouse' },
  { role: 'CASHIER', label: 'Cashier', scope: 'Their own branch' },
  { role: 'INVESTOR', label: 'Investor', scope: 'All branches, read-only' },
  { role: 'ACCOUNTANT', label: 'Accountant', scope: 'All branches: credit, invoices and payments' },
  { role: 'COMMERCIAL_MANAGER', label: 'Commercial manager', scope: 'All branches: wholesale accounts and orders' },
  { role: 'COURIER', label: 'Courier', scope: 'Their own deliveries only' },
];

const GROUPS = [...new Set(Object.values(FUNCTION_INFO).map((f) => f.group))];
const FUNCTIONS = Object.keys(PERMISSIONS) as Permission[];

interface Draft {
  id: string | null;
  name: string;
  description: string;
  baseRole: RoleCode;
  permissions: Permission[];
}

/** Settings → Roles: each role is a list of functions; the menu shows only those. */
export function RolesPage() {
  const roles = useRoles();
  const remove = useDeleteRole();
  const [draft, setDraft] = useState<Draft | null>(null);

  const startNew = (from?: RoleDto) =>
    setDraft({
      id: null,
      name: from ? `${from.name} (copy)` : '',
      description: from?.description && !from.builtIn ? from.description : '',
      baseRole: from?.baseRole ?? 'CASHIER',
      permissions: (from?.permissions ?? defaultPermissions('CASHIER')) as Permission[],
    });

  return (
    <>
      <SettingsHeader
        title="Settings"
        lead="Your company, its people and what each role can do."
        action={
          <Button onClick={() => startNew()}>
            <Plus /> New role
          </Button>
        }
      />
      {draft && <RoleEditor draft={draft} onClose={() => setDraft(null)} />}
      {remove.error && <SaveError error={remove.error} />}
      <div className="grid gap-4 md:grid-cols-2">
        {roles.isPending && <Skeleton className="h-40 w-full" />}
        {roles.data?.map((r) => (
          <Card key={r.id} className={cn(draft?.id === r.id && 'ring-2 ring-primary')}>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {r.name}
                  {r.builtIn ? (
                    <Badge variant="outline">
                      <Lock /> Built-in
                    </Badge>
                  ) : (
                    <Badge variant="secondary">Works like {BASE_ROLES.find((b) => b.role === r.baseRole)?.label}</Badge>
                  )}
                </CardTitle>
                <CardDescription>
                  {r.userCount} user{r.userCount === 1 ? '' : 's'}
                  {r.description ? ` · ${r.description}` : ''}
                </CardDescription>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="icon" aria-label={`Copy ${r.name}`} onClick={() => startNew(r)}>
                  <Copy />
                </Button>
                {!r.builtIn && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${r.name}`}
                      onClick={() =>
                        setDraft({
                          id: r.id,
                          name: r.name,
                          description: r.description ?? '',
                          baseRole: r.baseRole,
                          permissions: r.permissions as Permission[],
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${r.name}`}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(r.id)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1">
              {r.permissions.length === 0 && <span className="text-sm text-muted-foreground">No functions</span>}
              {r.permissions.map((p) => (
                <Badge key={p} variant="secondary" className="font-normal">
                  {FUNCTION_INFO[p as Permission]?.label ?? p}
                </Badge>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

function RoleEditor({ draft: initial, onClose }: { draft: Draft; onClose: () => void }) {
  const save = useSaveRole();
  const [d, setD] = useState(initial);
  const has = (p: Permission) => d.permissions.includes(p);
  const toggle = (p: Permission) =>
    setD({ ...d, permissions: has(p) ? d.permissions.filter((x) => x !== p) : [...d.permissions, p] });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        id: d.id,
        body: { name: d.name, description: d.description || null, baseRole: d.baseRole, permissions: d.permissions },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle>{d.id ? `Edit ${initial.name}` : 'New role'}</CardTitle>
        <CardDescription>
          Tick what people with this role may do. Their menu shows only those functions.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-5" onSubmit={submit}>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="role-name">Name</Label>
              <Input
                id="role-name"
                value={d.name}
                onChange={(e) => setD({ ...d, name: e.target.value })}
                placeholder="Senior cashier"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role-base">Works like</Label>
              <select
                id="role-base"
                className={selectClass}
                value={d.baseRole}
                onChange={(e) => setD({ ...d, baseRole: e.target.value as RoleCode })}
              >
                {BASE_ROLES.map((b) => (
                  <option key={b.role} value={b.role}>
                    {b.label}: {b.scope}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => setD({ ...d, permissions: defaultPermissions(d.baseRole) })}
              >
                Start from the {BASE_ROLES.find((b) => b.role === d.baseRole)?.label.toLowerCase()}’s functions
              </button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role-description">Description (optional)</Label>
              <Input
                id="role-description"
                value={d.description}
                onChange={(e) => setD({ ...d, description: e.target.value })}
                placeholder="Till, plus discount codes"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {GROUPS.map((g) => (
              <fieldset key={g} className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-semibold">{g}</legend>
                {FUNCTIONS.filter((p) => FUNCTION_INFO[p].group === g).map((p) => (
                  <label key={p} className="flex cursor-pointer items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={has(p)} onChange={() => toggle(p)} />
                    <span>
                      <span className="font-medium">{FUNCTION_INFO[p].label}</span>
                      <span className="block text-xs text-muted-foreground">{FUNCTION_INFO[p].description}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {d.baseRole === 'INVESTOR' && (
            <p className="text-sm text-muted-foreground">
              Roles that work like an investor can look but never change anything.
            </p>
          )}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || d.name.trim().length < 2}>
              Save role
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
