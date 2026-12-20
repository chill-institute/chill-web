import { Link } from "@tanstack/react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/ui/components/ui/avatar";
import { SettingsSection } from "@/ui/components/settings-section";

import { useProfileQuery } from "@/auth/queries/profile";

function AccountSection() {
  const profileQuery = useProfileQuery();
  return (
    <SettingsSection title="Signed in as">
      <div className="border-border-strong bg-surface flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 dark:bg-surface-2/30">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar size="sm" className="size-7 shrink-0">
            {profileQuery.data?.avatarUrl ? (
              <AvatarImage src={profileQuery.data.avatarUrl} alt={profileQuery.data.username} />
            ) : null}
            <AvatarFallback>
              {profileQuery.data?.username?.slice(0, 1).toUpperCase() ?? "?"}
            </AvatarFallback>
          </Avatar>
          <span className="text-fg-1 truncate text-sm">
            {profileQuery.data?.username ?? "put.io user"}
          </span>
        </div>
        <Link
          to="/sign-out"
          search={{ error: undefined }}
          className="text-error-text hover-hover:hover:text-error-text/80 focus-visible:ring-ring-focus focus-visible:ring-offset-app inline-flex min-h-6 items-center rounded-sm text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          sign out
        </Link>
      </div>
    </SettingsSection>
  );
}

export { AccountSection };
