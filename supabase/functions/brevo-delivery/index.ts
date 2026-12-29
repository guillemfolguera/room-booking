import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const deliveryEvents = new Set(['delivered', 'deferred', 'soft_bounce', 'hard_bounce', 'blocked', 'invalid_email']);
const supportHeader = /^support:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const secret = Deno.env.get('BREVO_DELIVERY_SECRET');
  if (!secret || request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }

  const event = await request.json().catch(() => null);
  if (!event || typeof event.event !== 'string') return new Response(null, { status: 400 });
  if (!deliveryEvents.has(event.event)) return new Response(null, { status: 204 });

  const deliveryId = supportHeader.exec(event['X-Mailin-custom'])?.[1];
  const messageId = event['message-id'];
  if (typeof event.email !== 'string' || !event.email.trim() || !Number.isSafeInteger(event.ts_event)
      || (!deliveryId && typeof messageId !== 'string')) {
    return new Response(null, { status: 400 });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const inbox = Deno.env.get('SUPPORT_EMAIL_TO');
  if (!url || !key || !inbox) return new Response(null, { status: 503 });

  const db = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await db.rpc('record_support_delivery', {
    p_delivery_id: deliveryId ?? null,
    p_message_id: typeof messageId === 'string' ? messageId : null,
    p_email: event.email,
    p_inbox: inbox,
    p_status: event.event,
    p_timestamp: event.ts_event,
    p_reason: typeof event.reason === 'string' ? event.reason : null,
  });
  if (error) {
    console.error('Could not record support delivery', error.code);
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
});
