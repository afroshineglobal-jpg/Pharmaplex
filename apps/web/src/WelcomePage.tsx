import type { SessionUser } from '@pharmaplex/contracts';

/**
 * The start page for roles with no dashboard: the courier today, whose
 * delivery app comes with P8 (ACR-07). Shows who is signed in and what the
 * role will do here.
 */
export function WelcomePage({ user }: { user: SessionUser }) {
  const courier = user.permissions?.includes('deliveries.run');
  return (
    <div className="mx-auto max-w-xl space-y-3 py-10 text-center">
      <h1 className="text-2xl font-bold">Welcome, {user.fullName.split(' ')[0]}</h1>
      <p className="text-slate-600">
        You are signed in to {user.tenant.name} as {user.roleName ?? user.role}.
      </p>
      {courier ? (
        <p className="text-sm text-slate-500">
          Your deliveries will appear here: pick-ups, drop-offs, proof of delivery and cash collected. The courier app
          is on its way.
        </p>
      ) : (
        <p className="text-sm text-slate-500">Use the menu to open the pages your role can use.</p>
      )}
    </div>
  );
}
