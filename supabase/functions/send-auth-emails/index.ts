import { Webhook } from 'npm:standardwebhooks@1.0.0';

const translations = {
  en: {
    signup: 'Confirm your email address',
    invite: 'Accept your invitation',
    magiclink: 'Sign in to your account',
    email_change: 'Confirm your email address change',
    reauthentication: 'Confirm it’s you',
    openLink: 'To continue, open this link:',
    enterCode: 'To continue, enter this code:',
    ignore: 'If you didn’t request this, you can ignore this email.',
  },
  ca: {
    signup: 'Confirma la teva adreça electrònica',
    invite: 'Accepta la invitació',
    magiclink: 'Inicia sessió al teu compte',
    email_change: 'Confirma el canvi d’adreça electrònica',
    reauthentication: 'Confirma que ets tu',
    openLink: 'Per continuar, obre aquest enllaç:',
    enterCode: 'Per continuar, introdueix aquest codi:',
    ignore: 'Si no ho has demanat, pots ignorar aquest correu.',
  },
  es: {
    signup: 'Confirma tu dirección de correo electrónico',
    invite: 'Acepta la invitación',
    magiclink: 'Inicia sesión en tu cuenta',
    email_change: 'Confirma el cambio de dirección de correo electrónico',
    reauthentication: 'Confirma que eres tú',
    openLink: 'Para continuar, abre este enlace:',
    enterCode: 'Para continuar, introduce este código:',
    ignore: 'Si no lo has solicitado, puedes ignorar este correo.',
  },
};

const actions = new Set(['signup', 'invite', 'magiclink', 'email_change', 'reauthentication']);
type Action = 'signup' | 'invite' | 'magiclink' | 'email_change' | 'reauthentication';
type AuthEvent = {
  user: { email: string; new_email?: string; user_metadata?: { office?: { language_code?: string } } };
  email_data: {
    email_action_type: Action | 'recovery';
    token?: string;
    token_hash?: string;
    token_hash_new?: string;
    redirect_to?: string;
    site_url?: string;
  };
};

function prepareEmails({ user, email_data: data }: AuthEvent, projectUrl: string, action: Action) {
  const language = user.user_metadata?.office?.language_code;
  const copy = language === 'ca' || language === 'es' ? translations[language] : translations.en;
  const recipients = action === 'email_change'
    ? [
      ...(data.token_hash_new ? [{ email: user.email, hash: data.token_hash_new }] : []),
      { email: user.new_email, hash: data.token_hash },
    ]
    : [{ email: user.email, hash: data.token_hash }];

  return recipients.map(({ email, hash }) => {
    if (!email) throw new Error('Missing recipient');
    let instruction: string;
    if (action === 'reauthentication') {
      if (!data.token) throw new Error('Missing verification code');
      instruction = `${copy.enterCode}\n${data.token}`;
    } else {
      if (!hash) throw new Error('Missing verification token');
      const link = new URL('/auth/v1/verify', projectUrl);
      link.search = new URLSearchParams({ token: hash, type: action, redirect_to: data.redirect_to || data.site_url || '' }).toString();
      instruction = `${copy.openLink}\n${link}`;
    }

    return { email, subject: copy[action], textContent: `${copy[action]}\n\n${instruction}\n\n${copy.ignore}` };
  });
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const secret = Deno.env.get('AUTH_EMAIL_HOOK_SECRET');
  const apiKey = Deno.env.get('BREVO_API_KEY');
  const sender = Deno.env.get('AUTH_EMAIL_FROM');
  const projectUrl = Deno.env.get('SUPABASE_URL');
  if (!secret || !apiKey || !sender || !projectUrl) return new Response(null, { status: 503 });

  const body = await request.text();
  let event: AuthEvent;
  try {
    event = new Webhook(secret.replace(/^v1,whsec_/, ''))
      .verify(body, Object.fromEntries(request.headers)) as AuthEvent;
  } catch {
    return new Response(null, { status: 401 });
  }

  const webhookId = request.headers.get('webhook-id');
  const action = event.email_data?.email_action_type;
  if (!webhookId || !event.user) return new Response(null, { status: 400 });
  if (action === 'recovery') {
    try {
      return await fetch(new URL('/functions/v1/send-password-recovery', projectUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'webhook-id': webhookId,
          'webhook-timestamp': request.headers.get('webhook-timestamp') ?? '',
          'webhook-signature': request.headers.get('webhook-signature') ?? '',
        },
        body,
        signal: AbortSignal.timeout(4200),
      });
    } catch {
      console.error('Password recovery webhook did not respond');
      return Response.json({ error: { http_code: 503, message: 'Could not send password recovery email' } }, { status: 503 });
    }
  }
  if (!actions.has(action)) {
    return new Response(null, { status: 400 });
  }

  try {
    const emails = prepareEmails(event, projectUrl, action);
    await Promise.all(emails.map(async ({ email, subject, textContent }, index) => {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(3500),
        body: JSON.stringify({
          sender: { email: sender },
          subject,
          textContent,
          tags: ['room-booking-auth'],
          headers: { idempotencyKey: `${webhookId}-${index}` },
          messageVersions: [{ to: [{ email }] }],
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        if (error?.code === 'duplicate_parameter' && error.message?.includes('idempotency')) return;
        throw new Error(`Brevo HTTP ${response.status}`);
      }
    }));
    return Response.json({});
  } catch {
    console.error('Auth email could not be sent', event.email_data.email_action_type);
    return Response.json({ error: { http_code: 503, message: 'Could not send authentication email' } }, { status: 503 });
  }
});
