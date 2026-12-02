import {
  categoryDtoSchema,
  type CreateUser,
  locationAdminSchema,
  type RenameCategory,
  type SaveLocation,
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
  settings: async () => (await client.get('/settings', { schema: settingsSchema })).data as Settings,
  saveSettings: async (body: Settings) =>
    (await client.patch('/settings', body, { schema: settingsSchema })).data as Settings,
  locations: () => client.get('/locations', { schema: locationAdminSchema.array() }),
  createLocation: (body: SaveLocation) => client.post('/locations', body, { schema: locationAdminSchema }),
  updateLocation: (id: string, body: SaveLocation) =>
    client.patch(`/locations/${id}`, body, { schema: locationAdminSchema }),
  categories: () => client.get('/categories', { schema: categoryDtoSchema.array() }),
  createCategory: (name: string) => client.post('/categories', { name }, { schema: categoryDtoSchema.array() }),
  renameCategory: (body: RenameCategory) =>
    client.post('/categories/rename', body, { schema: categoryDtoSchema.array() }),
  deleteCategory: (name: string) =>
    client.delete(`/categories/${encodeURIComponent(name)}`, { schema: categoryDtoSchema.array() }),
  roles: () => client.get('/roles', { schema: roleDtoSchema.array() }),
  createRole: (body: SaveRole) => client.post('/roles', body, { schema: roleDtoSchema }),
  updateRole: (id: string, body: SaveRole) => client.patch(`/roles/${id}`, body, { schema: roleDtoSchema }),
  deleteRole: (id: string) => client.delete<null>(`/roles/${id}`),
  users: () => client.get('/users', { schema: userDtoSchema.array() }),
  createUser: (body: CreateUser) => client.post('/users', body, { schema: userDtoSchema }),
  updateUser: (id: string, body: UpdateUser) => client.patch(`/users/${id}`, body, { schema: userDtoSchema }),
});
