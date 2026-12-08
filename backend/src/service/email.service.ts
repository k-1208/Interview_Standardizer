import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import {
	generatePasswordResetEmailTemplate,
	generateWorkspaceInviteEmailTemplate,
} from '../utils/email.js';

dotenv.config();

type HttpError = Error & { statusCode: number };

const createHttpError = (message: string, statusCode: number): HttpError => {
	const err = new Error(message) as HttpError;
	err.statusCode = statusCode;
	return err;
};

const createTransporter = () => {
	const config = {
		host: process.env.SMTP_HOST || 'smtp.gmail.com',
		port: parseInt(process.env.SMTP_PORT || '587'),
		secure: false, // true for 465, false for other ports
		auth: {
			user: process.env.SMTP_USER || '',
			pass: process.env.SMTP_PASS || '',
		},
	};

	return nodemailer.createTransport(config);
};

const transporter = createTransporter();

export const sendWorkspaceInvitationEmail = async (
	inviteeEmail: string,
	workspaceName: string,
	inviterName: string,
	inviteLink: string
) => {
	const { subject, htmlContent, textContent } = generateWorkspaceInviteEmailTemplate({
		inviteeEmail,
		workspaceName,
		inviterName,
		inviteLink,
	});

	const from = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
	if (!from) {
		throw createHttpError('Sender email is required', 400);
	}

	const mailOptions = {
		from,
		to: inviteeEmail,
		subject,
		text: textContent,
		html: htmlContent,
	};

	const info = await transporter.sendMail(mailOptions);
	console.log('Invitation email sent:', info.messageId);
};

export const sendPasswordResetEmail = async (
	email: string,
	name: string,
	resetLink: string,
	expiresInMinutes: number
) => {
	const { subject, htmlContent, textContent } = generatePasswordResetEmailTemplate({
		name,
		resetLink,
		expiresInMinutes,
	});

	const from = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
	if (!from) {
		throw createHttpError('Sender email is required', 400);
	}

	const info = await transporter.sendMail({ from, to: email, subject, text: textContent, html: htmlContent });
	// No address or link in logs: the link is a credential until it is used.
	console.log('Password reset email sent:', info.messageId);
};
