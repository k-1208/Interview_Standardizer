const BACKEND_BASE_URL =
	process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export interface QuestionPromptSettings {
	/** Instructions in use: the workspace's custom text, or the default. */
	prompt: string;
	defaultPrompt: string;
	isCustom: boolean;
	updatedAt: string | null;
	maxLength: number;
}

const request = async (workspaceId: number, init?: RequestInit): Promise<QuestionPromptSettings> => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/workspaces/${workspaceId}/question-prompt`, {
		...init,
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});
	const raw = (await response.json().catch(() => ({}))) as { success?: boolean; message?: string; data?: QuestionPromptSettings };
	if (!response.ok || !raw.success || !raw.data) throw new Error(raw.message || 'Request failed');
	return raw.data;
};

export const getQuestionPrompt = (workspaceId: number) => request(workspaceId);

export const saveQuestionPrompt = (workspaceId: number, prompt: string) =>
	request(workspaceId, { method: 'PUT', body: JSON.stringify({ prompt }) });

export const resetQuestionPrompt = (workspaceId: number) => request(workspaceId, { method: 'DELETE' });
