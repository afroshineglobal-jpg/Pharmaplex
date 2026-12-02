import { needsHomeLocation } from '@pharmaplex/domain';
import type { RoleDto, UserDto } from '@pharmaplex/contracts';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pharmaplex/ui';
import { Pencil, UserPlus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SaveError, selectClass, SettingsHeader } from './parts';
import { useCreateUser, useLocations, useRoles, useUpdateUser, useUsers } from './use-identity';

const refOf = (u: Pick<UserDto, 'role' | 'roleId'>) => u.roleId ?? `builtin:${u.role}`;
const needsBranch = (roles: RoleDto[] | undefined, ref: string) => {
  const r = roles?.find((x) => x.id === ref);
  return !!r && needsHomeLocation(r.baseRole);
};

/** Settings → Users: add people, give each a role and a branch, switch accounts off. */
export function UsersPage() {
  const users = useUsers();
  const [editing, setEditing] = useState<UserDto | 'new' | null>(null);

  return (
    <>
      <SettingsHeader
        title="Settings"
        lead="Your company, its people and what each role can do."
        action={
          <Button onClick={() => setEditing('new')}>
            <UserPlus /> Add user
          </Button>
        }
      />
      {editing && (
        <UserForm
          key={editing === 'new' ? 'new' : editing.id}
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Users</CardTitle>
          <CardDescription>
            Everyone signs in with the company code, their email and their own password.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {users.isPending ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Works at</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.data?.map((u) => (
                  <TableRow key={u.id} className={u.active ? '' : 'opacity-60'}>
                    <TableCell>
                      <span className="font-medium">{u.fullName}</span>
                      <span className="block text-xs text-muted-foreground">{u.email}</span>
                    </TableCell>
                    <TableCell>
                      {u.roleName}
                      {u.roleId && <span className="block text-xs text-muted-foreground">custom role</span>}
                    </TableCell>
                    <TableCell>{u.locationName ?? 'All locations'}</TableCell>
                    <TableCell>
                      {u.active ? (
                        <Badge variant="outline" className="text-success">
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="outline">Switched off</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${u.fullName}`}
                        onClick={() => setEditing(u)}
                      >
                        <Pencil />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function UserForm({ user, onClose }: { user: UserDto | null; onClose: () => void }) {
  const roles = useRoles();
  const locations = useLocations();
  const create = useCreateUser();
  const update = useUpdateUser();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(user ? refOf(user) : 'builtin:CASHIER');
  const [locationId, setLocationId] = useState<string>(user?.locationId ?? '');
  const [active, setActive] = useState(user?.active ?? true);
  const branch = needsBranch(roles.data, role);
  const pending = create.isPending || update.isPending;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const loc = branch ? locationId || null : null;
    if (user) {
      update.mutate(
        { id: user.id, body: { fullName, role, locationId: loc, active, ...(password ? { password } : {}) } },
        { onSuccess: onClose },
      );
    } else {
      create.mutate({ fullName, email, password, role, locationId: loc }, { onSuccess: onClose });
    }
  };

  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle>{user ? `Edit ${user.fullName}` : 'Add a user'}</CardTitle>
        <CardDescription>
          {user
            ? 'Changes apply within a few seconds, without signing in again.'
            : 'Give them the company code, their email and this password.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="u-name">Full name</Label>
              <Input
                id="u-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Rachel Morgan"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-email">Email</Label>
              <Input
                id="u-email"
                type="email"
                value={email}
                disabled={!!user}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rachel@yourpharmacy.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-password">{user ? 'New password (optional)' : 'Password'}</Label>
              <Input
                id="u-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="u-role">Role</Label>
              <select id="u-role" className={selectClass} value={role} onChange={(e) => setRole(e.target.value)}>
                <optgroup label="Built-in">
                  {roles.data
                    ?.filter((r) => r.builtIn)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </optgroup>
                {roles.data?.some((r) => !r.builtIn) && (
                  <optgroup label="Your roles">
                    {roles.data
                      .filter((r) => !r.builtIn)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-location">Works at</Label>
              {branch ? (
                <select
                  id="u-location"
                  className={selectClass}
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  <option value="">Choose a branch or warehouse</option>
                  {locations.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="pt-2 text-sm text-muted-foreground">All locations</p>
              )}
            </div>
            {user && (
              <label className="flex items-center gap-2 pt-6 text-sm">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                Can sign in
              </label>
            )}
          </div>
          <SaveError error={create.error ?? update.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {user ? 'Save' : 'Add user'}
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
