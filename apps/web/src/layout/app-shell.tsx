import type { SessionUser } from '@pharmaplex/contracts';
import { Button, cn, Separator } from '@pharmaplex/ui';
import { Link, useRouterState } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { signOut } from '../app/session';
import { navFor } from './nav';

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'Owner',
  PHARMACIST: 'Pharmacist',
  STOREKEEPER: 'Storekeeper',
  CASHIER: 'Cashier',
  INVESTOR: 'Investor',
};

/**
 * The shell for new admin screens (implementation architecture, section 3):
 * a sidebar built from the user's permissions, and the page on the right.
 * Existing back-office pages keep their own layout until they move here.
 */
export function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const groups = navFor(user);

  return (
    <div className="flex min-h-screen bg-muted/40 text-foreground">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex items-center gap-2 px-4 py-4">
          <span
            className="grid size-8 place-items-center rounded-lg bg-primary text-lg font-black text-primary-foreground"
            aria-hidden
          >
            ℞
          </span>
          <div className="leading-tight">
            <div className="font-bold tracking-tight">PharmaPlex</div>
            <div className="text-xs text-muted-foreground">{user.tenant.name}</div>
          </div>
        </div>
        <Separator />
        <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-4" aria-label="Main">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = item.to !== undefined && path.startsWith(item.to);
                  const classes = cn(
                    'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-sidebar-accent',
                    active && 'bg-sidebar-accent font-semibold',
                  );
                  const content = (
                    <>
                      <item.icon className="size-4" aria-hidden />
                      {item.label}
                    </>
                  );
                  return (
                    <li key={item.label}>
                      {item.to ? (
                        <Link to={item.to} className={classes}>
                          {content}
                        </Link>
                      ) : (
                        <a href={item.href} className={classes}>
                          {content}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <Separator />
        <div className="space-y-2 p-3 text-sm">
          <div>
            <div className="font-medium">{user.fullName}</div>
            <div className="text-xs text-muted-foreground">{user.roleName ?? ROLE_LABEL[user.role] ?? user.role}</div>
          </div>
          <Button variant="outline" size="sm" className="w-full" onClick={signOut}>
            <LogOut /> Sign out
          </Button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-border bg-background px-4 py-3 md:hidden">
          <span className="font-bold">PharmaPlex</span>
          <a href="#/" className="text-sm text-primary">
            Back office
          </a>
        </header>
        <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
