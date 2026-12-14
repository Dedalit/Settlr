"use client"

import * as React from "react"
import { Modal } from "@/components/ui/modal"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Check, Save, LoaderCircle, AlertCircle, AlertTriangle, Eye, EyeOff, KeyRound, Trash2 } from "lucide-react"

interface AccountModalProps {
  open: boolean
  onClose: () => void
  user: { name: string; email: string; avatar: string }
  onSave: (user: { name: string; email: string }) => void
}

export function AccountModal({ open, onClose, user, onSave }: AccountModalProps) {
  const [name, setName] = React.useState(user.name)
  const [username, setUsername] = React.useState("")
  const [email, setEmail] = React.useState(user.email)
  const [saving, setSaving] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [showPassword, setShowPassword] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    let mounted = true
    setName(user.name)
    setEmail(user.email)
    setUsername("")
    setShowPassword(false)
    setSaving(false)
    setSaved(false)
    setError(null)
    fetch("/api/account")
      .then((res) => res.json())
      .then((data) => {
        if (!mounted) return
        const u = data?.user
        if (!u) return
        // Don't overwrite a name the user started editing while this was loading.
        setName((current) => (current === user.name ? u.full_name || user.name : current))
        setUsername(u.username || "")
        setEmail(u.email || user.email)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [open, user])

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || user.name }),
      })
      if (!res.ok) throw new Error("Failed to save changes")
      onSave({ name: name.trim() || user.name, email })
      setSaved(true)
      window.setTimeout(onClose, 900)
    } catch {
      setError("Couldn't save your changes. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  const readonlyInput = "h-11 rounded-3xl border-border bg-input text-foreground placeholder:text-muted-foreground opacity-70 cursor-not-allowed"

  return (
    <Modal open={open} onClose={onClose} title="Account">
      <div className="flex flex-col items-center gap-4">
        <div className="relative">
          <Avatar size="lg" className="size-20">
            <AvatarImage src={user.avatar} alt={name} />
            <AvatarFallback className="text-lg">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
        </div>

        <div className="w-full space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">Full Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="h-11 rounded-3xl border-border bg-input text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">Username</label>
            <Input
              value={username}
              readOnly
              placeholder="—"
              className={readonlyInput}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">Email</label>
            <Input
              type="email"
              value={email}
              readOnly
              placeholder="you@example.com"
              className={readonlyInput}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">Password</label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value="••••••••••"
                readOnly
                className={`${readonlyInput} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            <a
              href="/auth/update-password"
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:underline"
            >
              <KeyRound className="size-3.5" /> Change password
            </a>
          </div>
        </div>

        {error && (
          <p className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-400">
            <AlertCircle className="size-3.5" /> {error}
          </p>
        )}

        <Button
          onClick={handleSave}
          disabled={saving}
          className="w-full h-11 rounded-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {saving ? <LoaderCircle className="size-4 animate-spin" /> : saved ? <Check className="size-4" /> : <Save className="size-4" />}
          {saving ? "Saving…" : saved ? "Saved" : "Save changes"}
        </Button>

        <DeleteAccountSection email={email} />
      </div>
    </Modal>
  )
}

const euro = (amount: number) => `€${amount.toFixed(2)}`

// Deleting needs a sign-in from the last 10 minutes, so the password is checked again first: signing in
// again refreshes the session cookies, then DELETE /api/account removes the account.
function DeleteAccountSection({ email }: { email: string }) {
  const [confirming, setConfirming] = React.useState(false)
  const [password, setPassword] = React.useState("")
  const [deleting, setDeleting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [balances, setBalances] = React.useState<{ youOwe: number; owedToYou: number } | null>(null)

  React.useEffect(() => {
    if (!confirming) return
    let mounted = true
    fetch("/api/dashboard")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const stats = data?.stats
        if (!mounted || !stats) return
        setBalances({ youOwe: Number(stats.youOwe) || 0, owedToYou: Number(stats.owedToYou) || 0 })
      })
      // Without the figures the general explanation still applies.
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [confirming])

  const openBalances = [
    balances && balances.youOwe >= 0.01 ? `you owe ${euro(balances.youOwe)}` : null,
    balances && balances.owedToYou >= 0.01 ? `you're owed ${euro(balances.owedToYou)}` : null,
  ].filter((part): part is string => part !== null)

  const handleDelete = async () => {
    if (deleting || !password) return
    setDeleting(true)
    setError(null)
    try {
      const form = new FormData()
      form.set("email", email)
      form.set("password", password)
      const signIn = await fetch("/api/auth/signin", { method: "POST", body: form })
      if (!signIn.ok) {
        const data = await signIn.json().catch(() => null)
        const message: string = data?.message ?? ""
        setError(
          /invalid login credentials/i.test(message)
            ? "That password isn't right."
            : message || "Couldn't check your password. Please try again."
        )
        setDeleting(false)
        return
      }

      const res = await fetch("/api/account", { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        setError(data?.message || "We couldn't delete your account. Please try again.")
        setDeleting(false)
        return
      }
      // Stays in the deleting state until the landing page loads.
      window.location.href = "/"
    } catch {
      setError("We couldn't delete your account. Check your connection and try again.")
      setDeleting(false)
    }
  }

  return (
    <div className="w-full border-t border-border pt-5">
      <h3 className="text-xs font-black uppercase tracking-tight text-destructive">Delete account</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
        Permanently delete your Settlr account. Expenses and settlements you share with other people stay for them.
      </p>

      {!confirming ? (
        <Button
          variant="destructive"
          onClick={() => setConfirming(true)}
          className="mt-4 h-11 w-full rounded-full text-sm font-semibold"
        >
          <Trash2 className="size-4" /> Delete account…
        </Button>
      ) : (
        <div className="mt-4 space-y-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
          <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-foreground">
            <li>Your name, username and profile photo are removed, and you're signed out everywhere.</li>
            <li>Your friends, group invites, notifications and devices are deleted.</li>
            <li>
              Expenses, payments and settlements you share stay in your groups as &ldquo;Deleted user&rdquo;, so other
              people&apos;s balances stay correct.
            </li>
            <li className="font-semibold">This can&apos;t be undone.</li>
          </ul>

          {openBalances.length > 0 && (
            <p className="flex gap-2 rounded-xl border border-border bg-card/70 px-3 py-2.5 text-xs leading-relaxed text-foreground">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
              <span>
                You still have open balances ({openBalances.join(", ")}). They stay with the other people after you
                leave. Settle up first if you can.
              </span>
            </p>
          )}

          <div>
            <label htmlFor="delete-account-password" className="mb-1.5 block text-xs font-semibold text-foreground">
              Enter your password to confirm
            </label>
            <Input
              id="delete-account-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleDelete()
              }}
              disabled={deleting}
              placeholder="Password"
              className="h-11 rounded-3xl border-border bg-input text-foreground placeholder:text-muted-foreground"
            />
          </div>

          {error && (
            <p role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
              <AlertCircle className="size-3.5 shrink-0" /> {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              variant="outline"
              onClick={() => {
                setConfirming(false)
                setPassword("")
                setError(null)
              }}
              disabled={deleting}
              className="h-11 flex-1 rounded-full text-sm font-semibold"
            >
              Cancel
            </Button>
            <Button
              onClick={handleDelete}
              disabled={deleting || !password}
              className="h-11 flex-1 rounded-full bg-destructive text-sm font-semibold text-white hover:bg-destructive/90"
            >
              {deleting ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {deleting ? "Deleting…" : "Delete my account"}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
