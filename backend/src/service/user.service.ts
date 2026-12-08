import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';

type WorkspaceRole = 'super_admin' | 'admin' | 'reviewer';

const getPermissionsByRole = (role: WorkspaceRole) => {
	if (role === 'super_admin') {
		return {
			canManageWorkspace: true,
			canInviteMembers: true,
			canManageCandidates: true,
			canViewAllInterviews: true,
			canExportData: true,
		};
	}

	if (role === 'admin') {
		return {
			canManageWorkspace: false,
			canInviteMembers: true,
			canManageCandidates: true,
			canViewAllInterviews: true,
			canExportData: true,
		};
	}

	return {
		canManageWorkspace: false,
		canInviteMembers: false,
		canManageCandidates: true,
		canViewAllInterviews: false,
		canExportData: false,
	};
};

export async function getUser(userId: number, workspaceId: number) {
	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: {
			id: true,
			name: true,
			organizationName: true,
			email: true,
			createdAt: true,
			workspaces: {
				select: {
					role: true,
					joinedAt: true,
					workspace: {
						select: {
							id: true,
							name: true,
							slug: true,
						},
					},
				},
			},
		},
	});

	if (!user) {
		throw new HttpError(404, 'User not found');
	}

	const matched = user.workspaces.find((entry) => entry.workspace.id === workspaceId);

	if (!matched) {
		throw new HttpError(403, 'User does not have access to this workspace');
	}

	const membership = {
		role: matched.role as WorkspaceRole,
		joinedAt: matched.joinedAt,
		workspace: matched.workspace,
	};

	const activeWorkspace = membership.workspace;
	const permissions = getPermissionsByRole(membership.role);

	const organizationUsers =
		membership.role === 'super_admin' || membership.role === 'admin'
			? await prisma.workspaceMember.findMany({
					where: { workspaceId: activeWorkspace.id },
					orderBy: { joinedAt: 'asc' },
					select: {
						role: true,
						joinedAt: true,
						user: {
							select: {
								id: true,
								name: true,
								organizationName: true,
								email: true,
								createdAt: true,
								updatedAt: true,
							},
						},
					},
			  })
			: [];

	return {
		user: {
			id: user.id,
			name: user.name,
			organizationName: user.organizationName,
			email: user.email,
			createdAt: user.createdAt,
		},
		position: {
			role: membership.role,
			joinedAt: membership.joinedAt,
		},
		workspace: {
			id: activeWorkspace.id,
			name: activeWorkspace.name,
			slug: activeWorkspace.slug,
		},
		permissions,
		membership: {
			role: membership.role,
			joinedAt: membership.joinedAt,
			workspace: {
				id: membership.workspace.id,
				name: membership.workspace.name,
				slug: membership.workspace.slug,
			},
		},
		organizationUsers,
	};
}
