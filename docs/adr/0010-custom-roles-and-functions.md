# 0010. Owner-defined roles: a role is a list of functions

- Status: Accepted
- Date: 2026-12-02
- Frozen documents affected: database architecture (new table `roles`, new
  column `users.role_id`, Settings may update `tenants.name/currency/country`);
  implementation architecture section 10 (permission map). Approved by the
  client on 2026-12-02 ("the owner must be able to create users and define roles;
  each role has a list of functions and only those show in the menu").

## Context

Roles were a fixed enum checked with `@Roles(...)` on each route. The client
wants the owner to create users, define roles, and decide per role which
functions are available, with menus that follow.

## Decision

- **Functions** are the permission codes in `@pharmaplex/contracts`
  (`PERMISSIONS`, `FUNCTION_INFO`): `till.sell`, `stock.manage`,
  `purchasing.manage`, `users.manage`… Each lists the built-in roles that hold
  it by default, which reproduces the old `@Roles` rules exactly. The owner
  holds every function.
- **Custom roles** (`roles` table) have a name, a list of functions and a
  built-in role they *work like*. The built-in role still decides branch
  scope (owner: all locations; others: their own) and the read-only investor
  seat. `users.role_id` points at the custom role; `users.role` is kept equal
  to its base role.
- **The API** checks `@Can('function')` in the global auth guard, which loads
  the user's current access (active, role, branch, functions) with a 10-second
  cache that Settings clears on every change. Commands check `@Policy` against
  the same list. Changes apply without signing in again; switched-off users
  are refused at once.
- **The web apps** get `permissions` and `roleName` in the session and build
  every menu from them (`navFor`).
- Settings refuses changes that would lock the company out: a user cannot
  switch off their own access to users and roles, and the last active owner
  cannot be demoted.

## Consequences

The built-in roles cannot be edited (copy one to customise it). New features
add their function to `PERMISSIONS` with default roles and a `FUNCTION_INFO`
entry, guard routes with `@Can`, and add their menu item with that function.
