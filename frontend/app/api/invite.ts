import { setSessionHint } from './auth';

const BACKEND_BASE_URL =
	process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface ApiResponse<T> {
	success: boolean;
	message?: string;
	data?: T;
}

/** GET /api/invitations/:token */
export interface InviteDetails {
	email: string;
	role: string;
	expiresAt: string;
	accountExists?: boolean;
	workspace: {
		id: number;
		name: string;
		slug: string;
	};
	invitedBy?: {
		id: number;
		name: string;
		email: string;
	};
}

export interface InviteMemberInput {
	email: string;
	role?: 'super_admin' | 'admin' | 'reviewer';
	workspaceId: number;
}

export const inviteMember = async (input: InviteMemberInput): Promise<unknown> => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/user/invite`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: JSON.stringify(input),
	});

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<unknown>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Request failed');
	}

	return raw.data;
};

export const validateInvite = async (tokenValue: string): Promise<InviteDetails> => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/user/invite/${tokenValue}`, {
		method: 'GET',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
		},
	});

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<InviteDetails>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Request failed');
	}

	if (!raw.data) throw new Error('Unexpected response from the server');
	return raw.data;
};

export const emailsMatch = (left?: string | null, right?: string | null) =>
	!!left && !!right && left.trim().toLowerCase() === right.trim().toLowerCase();

export const acceptInvite = async (tokenValue: string): Promise<{ workspace: InviteDetails["workspace"]; role: string }> => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/user/invite/accept`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: JSON.stringify({ token: tokenValue }),
	});

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<{ workspace: InviteDetails["workspace"]; role: string }>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Request failed');
	}

	if (!raw.data) throw new Error('Unexpected response from the server');
	return raw.data;
};

/** Creates the invited person's account, joins the workspace and signs them in. */
export const registerFromInvite = async (token: string, name: string, password: string): Promise<void> => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/user/invite/register`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: JSON.stringify({ token, name, password }),
	});
	const raw = (await response.json().catch(() => ({}))) as ApiResponse<unknown>;
	if (!response.ok || !raw.success) throw new Error(raw.message || 'Request failed');
	setSessionHint();
};
