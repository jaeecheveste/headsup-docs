import { createClient } from 'npm:@supabase/supabase-js@2'

// Client that acts as the calling user, so Row Level Security applies.
export function userClient(req: Request) {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  )
}
