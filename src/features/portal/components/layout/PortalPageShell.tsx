import {
  PortalPageShell as SharedPortalPageShell,
  type PortalPageShellProps,
} from "@/components/layout/portal/PortalPageShell";

export type { PortalPageShellProps };

export function PortalPageShell(props: PortalPageShellProps) {
  return <SharedPortalPageShell {...props} />;
}
