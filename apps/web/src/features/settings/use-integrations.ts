import type { IntegrationsDto, ProviderAccountDto, SaveProviderAccount, TestResult } from '@pharmaplex/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { v1 } from '../../app/api';

const KEY = ['integrations'] as const;

export interface MessageRow {
  id: string;
  templateKey: string;
  toAddress: string;
  bodyRendered: string;
  status: string;
  provider: string | null;
  error: string | null;
  createdAt: string;
}

export const useIntegrations = () =>
  useQuery({ queryKey: KEY, queryFn: async () => (await v1.get<IntegrationsDto>('/integrations')).data });

export const useMessages = () =>
  useQuery({
    queryKey: [...KEY, 'messages'],
    queryFn: async () => (await v1.get<MessageRow[]>('/integrations/messages')).data,
  });

export function useSaveIntegration() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string | null; body: SaveProviderAccount }) =>
      (
        await (id
          ? v1.request<ProviderAccountDto>('PUT', `/integrations/${body.channel.toLowerCase()}/${id}`, body, {})
          : v1.post<ProviderAccountDto>('/integrations', body))
      ).data,
    onSuccess: () => void client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRemoveIntegration() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: ProviderAccountDto) =>
      void (await v1.delete(`/integrations/${a.channel.toLowerCase()}/${a.id}`)),
    onSuccess: () => void client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useTestIntegration() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ account, to, email }: { account: ProviderAccountDto; to?: string; email?: string }) =>
      (account.channel === 'SMS'
        ? await v1.post<TestResult>(`/integrations/sms/${account.id}/test`, { to })
        : await v1.post<TestResult>(`/integrations/payment/${account.id}/test`, {
            email,
            returnUrl: window.location.href,
          })
      ).data,
    onSettled: () => void client.invalidateQueries({ queryKey: [...KEY, 'messages'] }),
  });
}
