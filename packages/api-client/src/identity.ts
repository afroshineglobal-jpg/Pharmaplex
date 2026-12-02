import {
  type CreateUser,
  roleDtoSchema,
  type SaveRole,
  type Settings,
  settingsSchema,
  type UpdateUser,
  userDtoSchema,
} from '@pharmaplex/contracts';
import type { ApiClient } from './client';

/** Settings, users and roles (owner, or anyone holding settings.manage / users.manage). */
export const identityApi = (client: ApiClient) => ({
  settings: () => client.get('/settings', { schema: settingsSchema }),
  saveSettings: (body: Settings) => client.patch('/settings', body, { schema: settingsSchema }),
  roles: () => client.get('/roles', { schema: roleDtoSchema.array() }),
  createRole: (body: SaveRole) => client.post('/roles', body, { schema: roleDtoSchema }),
  updateRole: (id: string, body: SaveRole) => client.patch(`/roles/${id}`, body, { schema: roleDtoSchema }),
  deleteRole: (id: string) => client.delete<null>(`/roles/${id}`),
  users: () => client.get('/users', { schema: userDtoSchema.array() }),
  createUser: (body: CreateUser) => client.post('/users', body, { schema: userDtoSchema }),
  updateUser: (id: string, body: UpdateUser) => client.patch(`/users/${id}`, body, { schema: userDtoSchema }),
});
