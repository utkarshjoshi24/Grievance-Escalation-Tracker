const nodemailer = require('nodemailer');

let cachedTransporter = null;

/**
 * Check whether SMTP credentials are configured in environment variables.
 */
const isSmtpConfigured = () => {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
};

/**
 * Lazily create and cache the Nodemailer SMTP transporter.
 */
const getTransporter = () => {
  if (cachedTransporter) {
    return cachedTransporter;
  }

  if (!isSmtpConfigured()) {
    return null;
  }

  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  const transportConfig = process.env.SMTP_SERVICE
    ? {
        service: process.env.SMTP_SERVICE,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      }
    : {
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      };

  cachedTransporter = nodemailer.createTransport(transportConfig);
  return cachedTransporter;
};

/**
 * Verify SMTP transporter connectivity.
 */
const verifyEmailConnection = async () => {
  const transporter = getTransporter();
  if (!transporter) {
    return { ok: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  await transporter.verify();
  return { ok: true };
};

/**
 * Send an actual email via Nodemailer.
 * Never throws to callers unless throwOnError is explicitly true,
 * so auth flows remain resilient if SMTP is misconfigured or temporarily unreachable.
 */
const sendEmail = async ({ to, subject, text, html, throwOnError = false }) => {
  if (!to) {
    return { sent: false, reason: 'MISSING_RECIPIENT' };
  }

  const transporter = getTransporter();
  if (!transporter) {
    console.warn(
      `[EmailService] SMTP_USER / SMTP_PASS not configured. Skipping email to ${to} ("${subject}").`
    );
    return { sent: false, skipped: true, reason: 'SMTP_NOT_CONFIGURED' };
  }

  const fromAddress =
    process.env.EMAIL_FROM ||
    `"Grievance Escalation Tracker" <${process.env.SMTP_USER}>`;

  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });

    console.log(`[EmailService] Email sent to ${to} (messageId: ${info.messageId})`);
    return { sent: true, messageId: info.messageId, accepted: info.accepted };
  } catch (error) {
    console.error(`[EmailService] Failed to send email to ${to}:`, error.message);
    if (throwOnError) {
      throw error;
    }
    return { sent: false, error: error.message };
  }
};

/**
 * Send a welcome email when a user registers / signs up.
 */
const sendWelcomeEmail = async (user) => {
  if (!user?.email) {
    return { sent: false, reason: 'MISSING_RECIPIENT' };
  }

  const roleLabel = (user.role || 'student').toUpperCase();
  const portalUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const subject = 'Welcome to Grievance Escalation Tracker (GET) — Account Created';

  const text = [
    `Hello ${user.name || 'User'},`,
    '',
    `Your ${roleLabel} account on the Grievance Escalation Tracker (GET) has been successfully created.`,
    `Registered Email: ${user.email}`,
    user.department ? `Department: ${user.department}` : null,
    '',
    `You can sign in anytime at: ${portalUrl}/login?role=${user.role || 'student'}`,
    '',
    'Regards,',
    'Grievance Escalation Tracker Team',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #1d4ed8; margin-bottom: 8px;">Welcome to Grievance Escalation Tracker</h2>
      <p>Hello <strong>${user.name || 'User'}</strong>,</p>
      <p>Your <strong>${roleLabel}</strong> account has been successfully registered.</p>
      <div style="background: #f3f4f6; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">
        <p style="margin: 4px 0;"><strong>Email:</strong> ${user.email}</p>
        <p style="margin: 4px 0;"><strong>Role:</strong> ${roleLabel}</p>
        ${user.department ? `<p style="margin: 4px 0;"><strong>Department:</strong> ${user.department}</p>` : ''}
      </div>
      <p>
        <a href="${portalUrl}/login?role=${user.role || 'student'}" style="display: inline-block; background: #1d4ed8; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: bold;">
          Open ${roleLabel} Portal
        </a>
      </p>
      <p style="font-size: 12px; color: #6b7280; margin-top: 24px;">
        This is an automated message from Grievance Escalation Tracker (GET).
      </p>
    </div>
  `;

  return sendEmail({ to: user.email, subject, text, html });
};

/**
 * Send a login notification email when a user signs in.
 */
const sendLoginAlertEmail = async (user, metadata = {}) => {
  if (!user?.email) {
    return { sent: false, reason: 'MISSING_RECIPIENT' };
  }

  const roleLabel = (user.role || 'student').toUpperCase();
  const timestamp = new Date().toISOString();
  const subject = 'New Login Detected — Grievance Escalation Tracker (GET)';

  const text = [
    `Hello ${user.name || 'User'},`,
    '',
    `A login to your ${roleLabel} account (${user.email}) was recorded at ${timestamp}.`,
    metadata.ip ? `IP Address: ${metadata.ip}` : null,
    '',
    'If this was you, no further action is needed. If you did not authorize this login, please contact your administrator immediately.',
    '',
    'Regards,',
    'Grievance Escalation Tracker Team',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #1d4ed8; margin-bottom: 8px;">New Sign-In Notification</h2>
      <p>Hello <strong>${user.name || 'User'}</strong>,</p>
      <p>Your <strong>${roleLabel}</strong> account was just accessed.</p>
      <div style="background: #f3f4f6; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">
        <p style="margin: 4px 0;"><strong>Account Email:</strong> ${user.email}</p>
        <p style="margin: 4px 0;"><strong>Portal Role:</strong> ${roleLabel}</p>
        <p style="margin: 4px 0;"><strong>Time (UTC):</strong> ${timestamp}</p>
        ${metadata.ip ? `<p style="margin: 4px 0;"><strong>IP Address:</strong> ${metadata.ip}</p>` : ''}
      </div>
      <p style="font-size: 13px; color: #4b5563;">
        If this was you, you can safely ignore this email. If you did not sign in, please reset your password or contact an administrator.
      </p>
    </div>
  `;

  return sendEmail({ to: user.email, subject, text, html });
};

module.exports = {
  getTransporter,
  isSmtpConfigured,
  verifyEmailConnection,
  sendEmail,
  sendWelcomeEmail,
  sendLoginAlertEmail,
};
