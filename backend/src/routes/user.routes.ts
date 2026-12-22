import { Router } from "express";
import { getProfile, inviteMember, validateInvite, acceptInvite, registerInvite } from "../controllers/user.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireWorkspaceAccess, requireWorkspaceRole } from "../middleware/tenant.middleware.js";

const router = Router();

router.get("/profile", requireAuth, getProfile);
router.post("/invite", requireAuth, requireWorkspaceAccess, requireWorkspaceRole(["super_admin", "admin"]), inviteMember);
router.get("/invite/:token", validateInvite);
router.post("/invite/accept", requireAuth, acceptInvite);
// No session needed: the emailed token is the proof. Creates the invited person's account.
router.post("/invite/register", registerInvite);

export default router;