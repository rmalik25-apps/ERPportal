interface Env {
  TURNSTILE_SECRET_KEY?: string
  BREVO_API_KEY?: string
  BREVO_LIST_ID?: string
  BREVO_DOI_TEMPLATE_ID?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

export const onRequestGet: PagesFunction = async () => json({ok: false, error: 'Not found'}, 404)

export const onRequestPost: PagesFunction<Env> = async ({request, env}) => {
  const payload = await request.json().catch(() => null)
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json({ok: false, error: 'Invalid JSON payload'}, 400)
  }

  if (typeof payload.website === 'string' && payload.website.trim()) return json({ok: true})

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  if (email.length > 320 || !EMAIL_RE.test(email)) return json({ok: false, error: 'Invalid email'}, 400)

  const token = payload.turnstileToken
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) {
    return json({ok: false, error: 'Verification required'}, 400)
  }

  const listId = Number(env.BREVO_LIST_ID)
  const templateId = Number(env.BREVO_DOI_TEMPLATE_ID)
  if (!env.TURNSTILE_SECRET_KEY || !env.BREVO_API_KEY ||
      !Number.isSafeInteger(listId) || listId <= 0 ||
      !Number.isSafeInteger(templateId) || templateId <= 0) {
    console.error('Newsletter verification configuration is incomplete')
    return json({ok: false, error: 'Subscription unavailable. Please try again shortly.'}, 503)
  }

  const url = new URL(request.url)
  try {
    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({secret: env.TURNSTILE_SECRET_KEY, response: token}),
      signal: AbortSignal.timeout(10000),
    })
    if (!verification.ok) throw new Error('Turnstile service unavailable')

    const result = await verification.json() as {success?: boolean; hostname?: string; action?: string}
    if (result.success !== true || result.hostname !== url.hostname || result.action !== 'newsletter') {
      return json({ok: false, error: 'Verification failed. Please try again.'}, 403)
    }

    const response = await fetch('https://api.brevo.com/v3/contacts/doubleOptinConfirmation', {
      method: 'POST',
      headers: {'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        email,
        includeListIds: [listId],
        templateId,
        redirectionUrl: new URL('/#newsletter', url.origin).href,
      }),
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as {message?: unknown} | null
      const message = typeof error?.message === 'string' ? error.message : ''
      const hints = [
        ['permission', /scope|permission|smtp account|authori[sz]/i],
        ['template', /template|DOIurl|double.opt.in link/i],
        ['sender', /sender|DMARC|DKIM/i],
        ['redirect', /redirect|redirection/i],
        ['list', /list/i],
        ['contact', /contact|recipient|email address/i],
      ] as const
      const categories = hints.filter(([, pattern]) => pattern.test(message)).map(([category]) => category)
      console.error('Newsletter confirmation request failed', response.status, categories.join(', ') || 'unclassified')
      return json({ok: false, error: 'Subscription unavailable. Please try again shortly.'}, 502)
    }
    return json({ok: true})
  } catch {
    console.error('Newsletter verification or confirmation service unavailable')
    return json({ok: false, error: 'Subscription unavailable. Please try again shortly.'}, 502)
  }
}
