const BACKEND_BASE_URL =
	process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export type ApiKeyProvider = 'gemini' | 'openai' | 'recall';
export type AiProvider = 'gemini' | 'openai';

export interface WorkspaceAiProviderSetting {
	/** The provider AI features use: the workspace's choice, else the server default. */
	provider: AiProvider;
	/** workspace = chosen in Settings; server = following the server default */
	source: 'workspace' | 'server';
	serverDefault: AiProvider;
	options: {
		provider: AiProvider;
		label: string;
		/** Model chosen in Settings; null = defaultModel */
		model: string | null;
		defaultModel: string;
		models: { id: string; label: string; description: string }[];
	}[];
}

export interface WorkspaceApiKey {
	provider: ApiKeyProvider;
	label: string;
	description: string;
	/** workspace = own key; server = using the server default; none = not configured */
	source: 'workspace' | 'server' | 'none';
	/** Only ever a masked value such as "AIza••••••••x9Qk" — the full key is never sent. */
	maskedValue: string | null;
	updatedAt: string | null;
	updatedBy: { id: number; name: string } | null;
}

export interface WorkspaceApiKeysResponse {
	encryptionConfigured: boolean;
	ai: WorkspaceAiProviderSetting;
	keys: WorkspaceApiKey[];
}

interface ApiResponse<T> {
	success: boolean;
	message?: string;
	data?: T;
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
	const response = await fetch(`${BACKEND_BASE_URL}${path}`, {
		...init,
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});
	const raw = (await response.json().catch(() => ({}))) as ApiResponse<T>;
	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Request failed');
	}
	return raw.data as T;
};

export const getWorkspaceApiKeys = (workspaceId: number) =>
	request<WorkspaceApiKeysResponse>(`/api/workspaces/${workspaceId}/api-keys`);

export const updateWorkspaceApiKey = (workspaceId: number, provider: ApiKeyProvider, value: string) =>
	request<{ provider: ApiKeyProvider; maskedValue: string }>(`/api/workspaces/${workspaceId}/api-keys/${provider}`, {
		method: 'PUT',
		body: JSON.stringify({ value }),
	});

export const removeWorkspaceApiKey = (workspaceId: number, provider: ApiKeyProvider) =>
	request<{ provider: ApiKeyProvider; removed: boolean }>(`/api/workspaces/${workspaceId}/api-keys/${provider}`, {
		method: 'DELETE',
	});

/** Pass null to follow the server default again. */
export const updateWorkspaceAiProvider = (workspaceId: number, provider: AiProvider | null) =>
	request<WorkspaceAiProviderSetting>(`/api/workspaces/${workspaceId}/ai-provider`, {
		method: 'PUT',
		body: JSON.stringify({ provider }),
	});

/** The model used when `provider` is active. Pass null to follow the server default again. */
export const updateWorkspaceAiModel = (workspaceId: number, provider: AiProvider, model: string | null) =>
	request<WorkspaceAiProviderSetting>(`/api/workspaces/${workspaceId}/ai-model`, {
		method: 'PUT',
		body: JSON.stringify({ provider, model }),
	});
