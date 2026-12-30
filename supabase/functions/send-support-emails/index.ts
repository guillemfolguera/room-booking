import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

type SupportEmail = {
  kind: 'internal' | 'receipt' | 'shared';
  language_code: string | null;
  request_id: string;
  claimed_at: string;
  reply_to: string | null;
  subject: string;
  message: string;
};

const receipts = {
  ca: {
    subject: 'Hem rebut el teu tiquet',
    greeting: 'Hola,',
    body: 'Gràcies per contactar amb nosaltres. Revisarem la teva consulta i et respondrem en aquest mateix fil de correu.',
    signature: 'L’equip de suport',
    original: 'El teu missatge',
  },
  es: {
    subject: 'Hemos recibido tu solicitud',
    greeting: 'Hola:',
    body: 'Gracias por ponerte en contacto con nosotros. Revisaremos tu consulta y te responderemos en este mismo hilo de correo.',
    signature: 'El equipo de soporte',
    original: 'Tu mensaje',
  },
  en: {
    subject: 'We received your support request',
    greeting: 'Hi,',
    body: 'Thanks for getting in touch. We’ll review your request and reply in this email thread.',
    signature: 'The support team',
    original: 'Your message',
  },
};

const receiptTranslations = new Map(Object.entries(receipts));
const receiptFields = Object.keys(receipts.en) as (keyof typeof receipts.en)[];

function receiptFor(language: string | null) {
  const translation = receiptTranslations.get(language ?? 'en');
  if (!translation || !receiptFields.every(field => translation[field]?.trim())) {
    return receipts.en;
  }
  return translation;
}

function composeEmail(email: SupportEmail, inbox: string) {
  const title = email.subject.replace(/[\r\n]+/g, ' ');
  const reference = '#' + email.request_id.slice(0, 8).toUpperCase();
  if (email.kind === 'internal') {
    return {
      subject: `[Support ${reference}] ${title}`,
      textContent: `${email.message}\n\nSupport request ${email.request_id}`,
      ...(email.reply_to && { replyTo: { email: email.reply_to } }),
      messageVersions: [{ to: [{ email: inbox }] }],
    };
  }

  if (!email.reply_to) throw new Error('Missing receipt recipient');
  const requester = email.reply_to.trim();
  const copySupport = email.kind === 'shared' && requester.toLowerCase() !== inbox.trim().toLowerCase();
  const copy = receiptFor(email.language_code);
  return {
    subject: `${copy.subject} [${reference}] – ${title}`,
    textContent: [
      copy.greeting, copy.body, copy.signature,
      `---\n${copy.original} · ${reference}\n${title}`, email.message,
    ].join('\n\n'),
    replyTo: { email: inbox },
    messageVersions: [{
      to: [{ email: requester }],
      ...(copySupport && { bcc: [{ email: inbox }] }),
    }],
  };
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });

  const workerSecret = Deno.env.get('SUPPORT_EMAIL_WORKER_SECRET');
  if (!workerSecret || request.headers.get('Authorization') !== `Bearer ${workerSecret}`) {
    return new Response(null, { status: 401 });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const apiKey = Deno.env.get('BREVO_API_KEY');
  const sender = Deno.env.get('SUPPORT_EMAIL_FROM');
  const recipient = Deno.env.get('SUPPORT_EMAIL_TO');
  if (!url || !serviceRole || !apiKey || !sender || !recipient) {
    return Response.json({ error: 'Support email configuration is incomplete' }, { status: 503 });
  }

  const db = createClient(url, serviceRole, { auth: { persistSession: false } });
  const payload = await request.json().catch(() => null);
  const requestId = payload?.request_id;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) {
    return new Response(null, { status: 400 });
  }
  const { data: email, error } = await db.rpc('claim_support_email', { p_request_id: requestId })
    .returns<SupportEmail[]>().maybeSingle();
  if (error) {
    console.error('Could not claim support emails', error.code);
    return new Response(null, { status: 503 });
  }

  if (!email) return Response.json({ processed: 0, accepted: 0 });

  const deliveryId = email.request_id;
  let messageId: string | null = null;
  let deliveryError: string | null = null;
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        sender: { email: sender },
        headers: { idempotencyKey: deliveryId, 'X-Mailin-custom': `support:${deliveryId}` },
        ...composeEmail(email, recipient),
      }),
    });
    const result = await response.json().catch(() => null);
    if (response.ok) {
      messageId = result?.messageIds?.[0] ?? result?.messageId ?? null;
    } else if (result?.code !== 'duplicate_parameter' || !result?.message?.includes('idempotency')) {
      deliveryError = `brevo_http_${response.status}`;
    }
  } catch {
    deliveryError = 'brevo_request_failed';
  }

  if (deliveryError) console.error('Support email send failed', deliveryId, deliveryError);

  const { error: finishError } = await db.rpc('finish_support_email', {
    p_request_id: deliveryId,
    p_claimed_at: email.claimed_at,
    p_message_id: messageId,
    p_error: deliveryError,
  });
  if (finishError) console.error('Could not record support email result', finishError.code);
  return Response.json({ processed: 1, accepted: Number(!finishError && deliveryError === null) });
});
