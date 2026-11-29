// Invite a tester (or second owner) to the caller's organization.
// Only an owner may call this. Public sign-up is disabled, so this is the only way in.
//
// POST { email, name, role: 'tester' | 'owner', redirectTo? }
// Deploy: npx supabase functions deploy invite-user
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''

  // Who is calling? Use their own token so RLS applies.
  const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } })
  const { data: userData } = await asCaller.auth.getUser()
  if (!userData.user) return json({ error: 'Not signed in' }, 401)
  const { data: caller } = await asCaller.from('profiles')
    .select('id, organization_id, role, active').eq('id', userData.user.id).maybeSingle()
  if (!caller || caller.role !== 'owner' || !caller.active) return json({ error: 'Only the owner can invite people' }, 403)

  let body: { email?: string; name?: string; role?: string; redirectTo?: string }
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const email = body.email?.trim().toLowerCase()
  const name = body.name?.trim()
  const role = body.role ?? 'tester'
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'A valid email is required' }, 400)
  if (!name) return json({ error: 'Name is required' }, 400)
  if (role !== 'tester' && role !== 'owner') return json({ error: 'Role must be tester or owner' }, 400)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: body.redirectTo,
    data: { name },
  })
  if (inviteError || !invited.user) {
    const msg = inviteError?.message ?? 'Invite failed'
    return json({ error: /already been registered/i.test(msg) ? 'That email already has a login.' : msg }, 400)
  }

  const { error: profileError } = await admin.from('profiles').insert({
    id: invited.user.id,
    organization_id: caller.organization_id,
    name, email, role,
    created_by: caller.id, updated_by: caller.id,
  })
  if (profileError) {
    await admin.auth.admin.deleteUser(invited.user.id) // don't leave a login with no company
    return json({ error: profileError.message }, 400)
  }

  await admin.from('audit_log').insert({
    organization_id: caller.organization_id, actor_id: caller.id, action: 'invite',
    entity: 'profiles', entity_id: invited.user.id, after: { email, name, role },
  })

  return json({ id: invited.user.id })
})
