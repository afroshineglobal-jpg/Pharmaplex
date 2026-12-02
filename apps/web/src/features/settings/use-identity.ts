import { identityApi, queryKeys } from '@pharmaplex/api-client';
import type { CreateUser, RenameCategory, SaveLocation, SaveRole, Settings, UpdateUser } from '@pharmaplex/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { v1 } from '../../app/api';
import { sessionKey } from '../../app/session';

const identity = identityApi(v1);

export const useSettings = () =>
  useQuery({ queryKey: queryKeys.identity.settings(), queryFn: () => identity.settings() });

export const useRoles = () =>
  useQuery({ queryKey: queryKeys.identity.roles(), queryFn: async () => (await identity.roles()).data });

export const useUsers = () =>
  useQuery({ queryKey: queryKeys.identity.users(), queryFn: async () => (await identity.users()).data });

export const useLocations = () =>
  useQuery({ queryKey: ['locations'], queryFn: () => api.locations(), staleTime: 60_000 });

/** After any change: reload settings, users and roles, and the signed-in user's own session (menu, currency). */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryKeys.identity.all });
    void client.invalidateQueries({ queryKey: sessionKey });
  };
}

export function useSaveSettings() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (s: Settings) => identity.saveSettings(s), onSuccess: refresh });
}

export function useSaveRole() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string | null; body: SaveRole }) =>
      (await (id ? identity.updateRole(id, body) : identity.createRole(body))).data,
    onSuccess: refresh,
  });
}

export function useDeleteRole() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: async (id: string) => void (await identity.deleteRole(id)), onSuccess: refresh });
}

export function useCreateUser() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: CreateUser) => (await identity.createUser(body)).data,
    onSuccess: refresh,
  });
}

export function useUpdateUser() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UpdateUser }) => (await identity.updateUser(id, body)).data,
    onSuccess: refresh,
  });
}

export const useAdminLocations = () =>
  useQuery({ queryKey: queryKeys.identity.locations(), queryFn: async () => (await identity.locations()).data });

export function useSaveLocation() {
  const refresh = useRefresh();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string | null; body: SaveLocation }) =>
      (await (id ? identity.updateLocation(id, body) : identity.createLocation(body))).data,
    onSuccess: () => {
      refresh();
      void client.invalidateQueries({ queryKey: ['locations'] });
    },
  });
}

export const useCategories = () =>
  useQuery({ queryKey: queryKeys.identity.categories(), queryFn: async () => (await identity.categories()).data });

export function useCategoryActions() {
  const refresh = useRefresh();
  const opts = { onSuccess: refresh };
  return {
    create: useMutation({ mutationFn: async (name: string) => (await identity.createCategory(name)).data, ...opts }),
    rename: useMutation({
      mutationFn: async (body: RenameCategory) => (await identity.renameCategory(body)).data,
      ...opts,
    }),
    remove: useMutation({ mutationFn: async (name: string) => (await identity.deleteCategory(name)).data, ...opts }),
  };
}
