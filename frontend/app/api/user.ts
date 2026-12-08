const BACKEND_BASE_URL =
	process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface ApiResponse<T> {
	success: boolean;
	message?: string;
	data?: T;
}

type WorkspaceRole = 'super_admin' | 'admin' | 'reviewer';

/** GET /api/user/profile: the signed-in user, their workspace and dashboard data. */
export interface ProfileData {
	user: { id: number; name: string | null; organizationName?: string | null; email: string; createdAt: string };
	position: { role: WorkspaceRole; joinedAt: string };
	workspace: { id: number; name: string; slug: string };
	membership: { role: WorkspaceRole; joinedAt: string; workspace: { id: number; name: string; slug: string } };
	dashboard: {
		kpis: Record<string, number>;
		recentCandidates: Array<{
			id: number;
			name: string;
			applicationNumber: string | null;
			grade10?: string;
			grade12?: string;
			gpa?: string | null;
			status: string;
			applicationStatus: 'pending' | 'completed' | null;
			createdAt?: string;
			updatedAt?: string;
		}>;
	};
	/** Admins only; empty for reviewers. */
	organizationUsers: Array<{
		role: WorkspaceRole;
		joinedAt: string;
		user: { id: number; name: string | null; email: string };
	}>;
}

export const getProfile = async (workspaceId?: number): Promise<ProfileData> => {
	const parsedId = workspaceId === undefined || workspaceId === null ? NaN : Number(workspaceId);
	const hasValidId = Number.isFinite(parsedId) && parsedId > 0;

	const url = hasValidId
		? `${BACKEND_BASE_URL}/api/user/profile?workspaceId=${encodeURIComponent(String(parsedId))}`
		: `${BACKEND_BASE_URL}/api/user/profile`;

	const response = await fetch(url, {
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<ProfileData>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Request failed');
	}

	return raw.data as ProfileData;
};

