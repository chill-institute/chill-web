import { clearDraft } from "@/binges/lib/interrupted-draft";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Loader } from "lucide-react";

import { AuthPage } from "@/ui/components/auth-page";
import { useMountEffect } from "@/ui/hooks/use-effects";

import { useAuth } from "../auth";

export function SignOutPage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { error } = useSearch({ from: "/sign-out" });

  useMountEffect(() => {
    clearDraft();
    signOut();
    void navigate({
      to: "/sign-in",
      search: {
        error,
        callbackUrl: undefined,
      },
      replace: true,
    });
  });

  return (
    <AuthPage title="Signing you out…">
      <Loader aria-hidden="true" className="text-fg-2 self-center motion-safe:animate-spin" />
    </AuthPage>
  );
}
