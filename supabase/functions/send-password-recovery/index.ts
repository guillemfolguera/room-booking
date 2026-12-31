import { Webhook } from 'npm:standardwebhooks@1.0.0';

const translations = {
  en: {
    subject: 'Reset your password',
    instruction: 'Open this link to choose a new password:',
    ignore: 'If you didn’t request a password reset, you can ignore this email.',
  },
  ca: {
    subject: 'Restableix la teva contrasenya',
    instruction: 'Obre aquest enllaç per triar una contrasenya nova:',
    ignore: 'Si no has demanat restablir la contrasenya, pots ignorar aquest correu.',
  },
  es: {
    subject: 'Restablece tu contraseña',
    instruction: 'Abre este enlace para elegir una contraseña nueva:',
    ignore: 'Si no has solicitado restablecer la contraseña, puedes ignorar este correo.',
  },
};

type RecoveryEvent = {
  user?: {
    email?: string;
    app_metadata?: { provider?: string; providers?: string[] };
    user_metadata?: { office?: { language_code?: string } };
  };
  email_data?: { email_action_type?: string; token_hash?: string; redirect_to?: string; site_url?: string };
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const secret = Deno.env.get('AUTH_EMAIL_HOOK_SECRET');
  const apiKey = Deno.env.get('BREVO_API_KEY');
  const sender = Deno.env.get('RECOVERY_EMAIL_FROM');
  const projectUrl = Deno.env.get('SUPABASE_URL');
  if (!secret || !apiKey || !sender || !projectUrl) return new Response(null, { status: 503 });

  let event: RecoveryEvent;
  try {
    event = new Webhook(secret.replace(/^v1,whsec_/, ''))
      .verify(await request.text(), Object.fromEntries(request.headers)) as RecoveryEvent;
  } catch {
    return new Response(null, { status: 401 });
  }

  const webhookId = request.headers.get('webhook-id');
  const email = event.user?.email;
  const data = event.email_data;
  if (!webhookId || !email || data?.email_action_type !== 'recovery' || !data.token_hash) {
    return new Response(null, { status: 400 });
  }

  // Return the same success response for social accounts to keep recovery requests private.
  const metadata = event.user?.app_metadata;
  if (metadata?.provider !== 'email' && !metadata?.providers?.includes('email')) {
    return Response.json({});
  }
  const language = event.user?.user_metadata?.office?.language_code;
  const copy = language === 'ca' || language === 'es' ? translations[language] : translations.en;
  const link = new URL('/auth/v1/verify', projectUrl);
  link.search = new URLSearchParams({
    token: data.token_hash,
    type: 'recovery',
    redirect_to: data.redirect_to || data.site_url || '',
  }).toString();

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3200),
      body: JSON.stringify({
        sender: { email: sender },
        subject: copy.subject,
        textContent: `${copy.subject}\n\n${copy.instruction}\n${link}\n\n${copy.ignore}`,
        tags: ['room-booking-password-recovery'],
        headers: { idempotencyKey: `${webhookId}-0` },
        messageVersions: [{ to: [{ email }] }],
      }),
    });
    if (response.ok) return Response.json({});
    const error = await response.json().catch(() => null);
    if (error?.code === 'duplicate_parameter' && error.message?.includes('idempotency')) return Response.json({});
  } catch {
    console.error('Password recovery request to Brevo failed');
  }
  return Response.json({ error: { http_code: 503, message: 'Could not send password recovery email' } }, { status: 503 });
});
