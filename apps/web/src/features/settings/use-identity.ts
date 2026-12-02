import { identityApi, queryKeys } from '@pharmaplex/api-client';
import type { CreateUser, SaveRole, Settings, UpdateUser } from '@pharmaplex/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { v1 } from '../../app/api';
import { sessionKey } from '../../app/session';

const identity = identityApi(v1);

export const useSettings = () =>
  useQuery({ queryKey: queryKeys.identity.settings(), queryFn: async () => (await identity.settings()).data });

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
  return useMutation({ mutationFn: async (s: Settings) => (await identity.saveSettings(s)).data, onSuccess: refresh });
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
