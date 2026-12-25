// Metadata values come from the access token and may be anything; only non-empty strings are used.
function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export async function getServerUser({ user, supabase }: App.Locals) {
  if (!user || !supabase) return null

  // Fetch the authoritative profile from public.users
  let dbFullName: string | null = null
  let dbUsername: string | null = null
  let dbAvatar: string | null = null
  const { data: profile } = await supabase
    .from('users')
    .select('full_name, username, avatar_url')
    .eq('auth_id', user.id)
    .single()
  if (profile) {
    dbFullName = profile.full_name || null
    dbUsername = profile.username || null
    dbAvatar = profile.avatar_url || null
  }

  const metadata = user.user_metadata
  const username = dbUsername || text(metadata.username)
  const firstName = text(metadata.first_name)
  const lastName = text(metadata.last_name)
  const metaFullName = `${firstName} ${lastName}`.trim()
  const email = user.email || ''
  const usernameFromEmail = email.split('@')[0]

  // The display name is the full name, with username as fallback
  const displayName =
    dbFullName ||
    username ||
    (metaFullName ? metaFullName : null) ||
    text(metadata.full_name) ||
    text(metadata.name) ||
    (usernameFromEmail ? usernameFromEmail.charAt(0).toUpperCase() + usernameFromEmail.slice(1) : 'User')

  return {
    name: displayName,
    email,
    // Empty when there's no picture: AvatarImage then requests nothing and the fallback shows
    avatar: dbAvatar || text(metadata.avatar_url),
  }
}
