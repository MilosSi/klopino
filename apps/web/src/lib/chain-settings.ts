import type { ChainSettingsResponse, ChainSettingsUpdateRequest } from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { uploadImageVia } from './upload-image';

export const chainSettingsKey = (chainId: string) => ['chain-settings', chainId] as const;

/** Owner-facing chain settings (name/contacts/logo + read-only prices). */
export function useChainSettings(chainId: string) {
  return useQuery({
    queryKey: chainSettingsKey(chainId),
    queryFn: () => apiFetch<ChainSettingsResponse>(`/chains/${chainId}/settings`),
  });
}

export function useUpdateChainSettings(chainId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChainSettingsUpdateRequest) =>
      apiFetch<ChainSettingsResponse>(`/chains/${chainId}/settings`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: chainSettingsKey(chainId) });
    },
  });
}

/** Chain logo through the shared image pipeline (client downscale, presigned POST). */
export async function uploadChainLogo(chainId: string, file: File): Promise<string> {
  return uploadImageVia(`/chains/${chainId}/logo-upload-url`, file);
}
