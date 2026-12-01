import { Router } from 'express';
import { register, login, logout, me, forgotPassword, resetPassword } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

// POST /api/auth/register — create an account from an invitation
// (open sign-up only when ALLOW_SELF_REGISTRATION=true)
router.post('/register', register);

// POST /api/auth/login — login and receive JWT cookie
router.post('/login', login);

// POST /api/auth/logout — clear the JWT cookie
router.post('/logout', logout);

// POST /api/auth/forgot-password — email a single-use reset link (same response either way)
router.post('/forgot-password', forgotPassword);

// POST /api/auth/reset-password — set a new password with that link's token
router.post('/reset-password', resetPassword);

// GET /api/auth/me — get the currently logged-in user (protected)
router.get('/me', requireAuth, me);

export default router;
