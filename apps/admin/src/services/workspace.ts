import { get } from '@/utils/request';

export type WorkspaceSummary = {
  recentWork: Array<{
    id: string;
    type: 'analysis' | 'dashboard';
    name: string;
    updatedAt: string;
    path: string;
  }>;
  dataAlerts: Array<{
    sourceId: string;
    sourceName: string;
    status: 'FAILED' | 'PARTIAL';
    message: string;
    path: string;
  }>;
  pendingPublish: Array<{
    dashboardId: string;
    dashboardName: string;
    path: string;
  }>;
  quickActions: Array<{
    key: 'data-source' | 'analysis' | 'dashboard';
    label: string;
    path: string;
    disabledReason?: string;
  }>;
};

export async function getWorkspaceSummary(): Promise<WorkspaceSummary> {
  return get<WorkspaceSummary>('/api/admin/workspace/summary');
}
