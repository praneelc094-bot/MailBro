import type { ProviderId } from '../mail/types';

export const PROVIDER_INFO: Record<ProviderId, { label: string; color: string; letter: string }> = {
  gmail: { label: 'Gmail', color: '#C5221F', letter: 'G' },
  outlook: { label: 'Outlook', color: '#0F6CBD', letter: 'O' },
};
