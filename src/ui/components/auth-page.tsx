import type { ComponentProps } from "react";
import { PagePanel } from "./page-panel";
import { instituteLogoUrl } from "../lib/brand-assets";

type AuthPageProps = Omit<ComponentProps<typeof PagePanel>, "slot" | "emblem" | "as"> & {
  hideBrand?: boolean;
  logoSrc?: string;
  logoHref?: string;
};

export function AuthPage({
  hideBrand,
  logoSrc = instituteLogoUrl,
  logoHref,
  ...props
}: AuthPageProps) {
  const logo = (
    <img
      src={logoSrc}
      width={64}
      height={64}
      alt=""
      className="border-border-strong size-16 rounded border sm:size-20"
    />
  );
  const brand = logoHref ? (
    <a href={logoHref} aria-label="chill.institute home">
      {logo}
    </a>
  ) : (
    logo
  );
  return <PagePanel slot="auth-page" emblem={hideBrand ? null : brand} {...props} />;
}
