"use client"

import * as React from "react"

import { NavMain, type NavLink, type NavSubItem } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { PinMoreModal, type PinMoreItem } from "@/components/modals/pin-more-modal"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { LayoutDashboardIcon, ActivityIcon, ReceiptIcon, UsersIcon, FolderOpenIcon, Pin } from "lucide-react"

type FriendsPayload = {
  friends: { id: string | number; name: string; avatar?: string | null }[]
  requests: unknown[]
}

type GroupsPayload = {
  groups: { id: string | number; name: string; image_url?: string | null }[]
}

const staticLinks: NavLink[] = [
  { title: "Dashboard", url: "/dashboard", icon: <LayoutDashboardIcon /> },
  { title: "Recent Activity", url: "/dashboard/activity", icon: <ActivityIcon /> },
  { title: "Settls", url: "/dashboard/settls", icon: <ReceiptIcon /> },
]
function getActiveState(pathname: string, navLinks: NavLink[]) {
  return navLinks.map((link) => {
    const itemsWithActive = link.items?.map((item) => ({
      ...item,
      isActive: item.url ? pathname === item.url : false,
    }))
    return {
      ...link,
      isActive: pathname === link.url || (link.items ? pathname.startsWith(link.url + "/") : false),
      items: itemsWithActive,
    }
  })
}

export function AppSidebar({ pathname, user, ...props }: React.ComponentProps<typeof Sidebar> & { pathname: string; user?: { name: string; email: string; avatar: string } }) {
  const [friends, setFriends] = React.useState<PinMoreItem[]>([])
  const [groups, setGroups] = React.useState<PinMoreItem[]>([])
  const [pinnedFriendIds, setPinnedFriendIds] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return []
    try {
      return JSON.parse(window.localStorage.getItem("settlr_pinned_friends") ?? "[]")
    } catch {
      return []
    }
  })
  const [pinnedGroupIds, setPinnedGroupIds] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return []
    try {
      return JSON.parse(window.localStorage.getItem("settlr_pinned_groups") ?? "[]")
    } catch {
      return []
    }
  })
  const [pinModal, setPinModal] = React.useState<null | "friends" | "groups">(null)
  const [friendRequestCount, setFriendRequestCount] = React.useState(0)
  const [groupInviteCount, setGroupInviteCount] = React.useState(0)
  const [notifCount, setNotifCount] = React.useState(0)

  React.useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function load<T>(url: string, onLoad: (data: T) => void) {
      try {
        const response = await fetch(url, { signal })
        if (!response.ok) return
        const data = await response.json()
        if (!signal.aborted) onLoad(data)
      } catch {
        // Keep this section's defaults if its request fails or is aborted.
      }
    }

    void load<FriendsPayload>("/api/friends", ({ friends, requests }) => {
      setFriends((friends ?? []).map((friend) => ({
        id: String(friend.id),
        name: friend.name,
        image: friend.avatar ?? undefined,
      })))
      setFriendRequestCount(requests?.length ?? 0)
    })
    void load<GroupsPayload>("/api/groups", ({ groups }) => {
      setGroups((groups ?? []).map((group) => ({
        id: String(group.id),
        name: group.name,
        image: group.image_url ?? undefined,
      })))
    })
    void load<{ invites: unknown[] }>("/api/groups/invites", ({ invites }) => setGroupInviteCount(invites?.length ?? 0))
    void load<{ unread: number }>("/api/notifications", ({ unread }) => setNotifCount(unread ?? 0))

    return () => controller.abort()
  }, [])

  const friendSubItems: NavSubItem[] = [
    ...pinnedFriendIds
      .map((id) => friends.find((f) => f.id === id))
      .filter((f): f is PinMoreItem => Boolean(f))
      .map((f) => ({ title: f.name, url: `/dashboard/friends/${f.id}` })),
    {
      title: pinnedFriendIds.length === 0 ? "Pin friends" : "Edit pins",
      onClick: () => setPinModal("friends"),
      className: "text-sidebar-foreground/50",
      icon: <Pin />,
    },
  ]

  const groupSubItems: NavSubItem[] = [
    ...pinnedGroupIds
      .map((id) => groups.find((g) => g.id === id))
      .filter((g): g is PinMoreItem => Boolean(g))
      .map((g) => ({ title: g.name, url: `/dashboard/groups/${g.id}` })),
    {
      title: pinnedGroupIds.length === 0 ? "Pin groups" : "Edit pins",
      onClick: () => setPinModal("groups"),
      className: "text-sidebar-foreground/50",
      icon: <Pin />,
    },
  ]

  const navLinks: NavLink[] = [
    ...staticLinks.map((link) =>
      link.title === "Recent Activity" ? { ...link, badge: notifCount } : link
    ),
    {
      title: "Friends",
      url: "/dashboard/friends",
      icon: <UsersIcon />,
      badge: friendRequestCount,
      items: friendSubItems,
    },
    {
      title: "Groups",
      url: "/dashboard/groups",
      icon: <FolderOpenIcon />,
      badge: groupInviteCount,
      items: groupSubItems,
    },
  ]

  const links = getActiveState(pathname, navLinks)

  const MAX_PINS = 5

  const togglePin = (id: string) => {
    if (pinModal === "friends") {
      setPinnedFriendIds((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_PINS ? prev : [...prev, id]
        try {
          window.localStorage.setItem("settlr_pinned_friends", JSON.stringify(next))
        } catch {
          // ignore
        }
        return next
      })
    } else if (pinModal === "groups") {
      setPinnedGroupIds((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_PINS ? prev : [...prev, id]
        try {
          window.localStorage.setItem("settlr_pinned_groups", JSON.stringify(next))
        } catch {
          // ignore
        }
        return next
      })
    }
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex h-14 items-center gap-2 px-3">
              <h2 className="text-2xl font-black tracking-widest text-sidebar-foreground uppercase whitespace-nowrap group-data-[collapsible=icon]:hidden">
                SETTLR
              </h2>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain links={links} />
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} />
      </SidebarFooter>
      <SidebarRail />

      <PinMoreModal
        open={pinModal !== null}
        kind={pinModal === "groups" ? "groups" : "friends"}
        items={pinModal === "groups" ? groups : friends}
        pinnedIds={pinModal === "groups" ? pinnedGroupIds : pinnedFriendIds}
        onTogglePin={togglePin}
        onClose={() => setPinModal(null)}
      />
    </Sidebar>
  )
}
