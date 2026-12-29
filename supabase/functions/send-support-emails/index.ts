import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

type SupportEmail = {
  request_id: string;
  attempt: number;
  reply_to: string | null;
  subject: string;
  message: string;
};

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
  const { data: emails, error } = await db.rpc('claim_support_emails').returns<SupportEmail[]>();
  if (error) {
    console.error('Could not claim support emails', error.code);
    return new Response(null, { status: 503 });
  }

  const results = await Promise.all(emails.map(async (email) => {
    let messageId: string | null = null;
    let deliveryError: string | null = null;
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          sender: { email: sender },
          subject: `[Support] ${email.subject.replace(/[\r\n]+/g, ' ')}`,
          textContent: `Support request ${email.request_id}\n\n${email.message}`,
          headers: { idempotencyKey: email.request_id },
          ...(email.reply_to && { replyTo: { email: email.reply_to } }),
          messageVersions: [{ to: [{ email: recipient }] }],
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

    const { error: finishError } = await db.rpc('finish_support_email', {
      p_request_id: email.request_id,
      p_attempt: email.attempt,
      p_message_id: messageId,
      p_error: deliveryError,
    });
    if (finishError) console.error('Could not record support email result', finishError.code);
    return !finishError && deliveryError === null;
  }));
  return Response.json({ processed: results.length, accepted: results.filter(Boolean).length });
});
