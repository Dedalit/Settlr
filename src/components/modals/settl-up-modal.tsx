"use client"

import * as React from "react"
import { Modal } from "@/components/ui/modal"
import { Button } from "@/components/ui/button"
import { CheckCircle2, Circle, HandCoins, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { createSaveAttempt, saveOnce } from "@/lib/save-attempt"

export interface SettlTarget {
  id: number
  name: string
  avatar?: string
  amount: number
}

interface SettlUpModalProps {
  open: boolean
  onClose: () => void
  groupId?: number | null
  targets: SettlTarget[]
  onCompleted?: () => void
  // Refused, or no answer: it may have been recorded anyway, or the balance shown is out of date.
  onFailed?: () => void
}

export function SettlUpModal({ open, onClose, groupId, targets, onCompleted, onFailed }: SettlUpModalProps) {
  const [selected, setSelected] = React.useState(0)
  const [submitting, setSubmitting] = React.useState(false)
  // One payment per opening, also when another person is chosen after a failure.
  const [attempt, setAttempt] = React.useState(createSaveAttempt)

  React.useEffect(() => {
    if (open) {
      setSelected(0)
      setSubmitting(false)
      setAttempt(createSaveAttempt())
    }
  }, [open])

  const showPicker = targets.length > 1
  const active = targets[selected]
  const empty = targets.length === 0

  const submit = async () => {
    if (!active || submitting) return
    setSubmitting(true)
    try {
      const data = await saveOnce(
        attempt,
        "/api/settlements",
        { groupId: groupId ?? null, payeeId: active.id, amount: active.amount, note: null },
        { version: `Your payment with ${active.name}`, noun: "payment", done: "recorded" }
      )
      if (data.success) {
        onCompleted?.()
        onClose()
      } else {
        window.alert(data.message ?? "Couldn't complete the settlement. Please try again.")
        onFailed?.()
      }
    } catch {
      window.alert("Couldn't complete the settlement. Please try again.")
      onFailed?.()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Settl Up">
      {empty ? (
        <div className="py-8 text-center">
          <p className="text-sm text-muted-foreground">You're all settled up.</p>
          <Button
            onClick={onClose}
            className="mt-6 h-11 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Done
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {showPicker && (
            <div>
              <p className="mb-3 text-sm font-medium text-foreground">
                Who are you settling up with?
              </p>
              <div className="space-y-2">
                {targets.map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelected(i)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl border p-3 transition-colors",
                      selected === i
                        ? "border-accent bg-accent/15"
                        : "border-border bg-secondary hover:bg-accent"
                    )}
                  >
                    {t.avatar && (
                      <img src={t.avatar} alt={t.name} className="size-9 rounded-full bg-white/10" />
                    )}
                    <span className="flex-1 text-left text-sm font-semibold text-foreground">{t.name}</span>
                    {selected === i ? (
                      <CheckCircle2 className="size-4 text-primary" />
                    ) : (
                      <Circle className="size-4 text-muted-foreground" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl border-border bg-secondary p-5 text-center">
            {!showPicker && active?.avatar && (
              <img src={active.avatar} alt={active.name} className="mx-auto size-12 rounded-full bg-white/10" />
            )}
            {!showPicker && <p className="mt-2 text-sm font-semibold text-foreground">{active?.name}</p>}
            <p className="mt-1 text-xs text-muted-foreground">You'll settle</p>
            <p className="mt-1 text-3xl font-black text-foreground">€{active?.amount.toFixed(2)}</p>
            {groupId == null && (
              <p className="mt-2 text-xs text-muted-foreground">This also settles the groups you share.</p>
            )}
          </div>

          <Button
            onClick={submit}
            disabled={submitting}
            className="h-12 w-full rounded-full bg-primary text-base font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <HandCoins className="size-4" />
            )}
            {submitting ? "Settling..." : "Settl Up"}
          </Button>
        </div>
      )}
    </Modal>
  )
}
