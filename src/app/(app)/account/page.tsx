import type { Metadata } from "next";
import Link from "next/link";

import { cn } from "cn";

import { ConnectedApps } from "@/components/ai-assistants/connected-apps";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { DownloadBackupButton } from "@/components/backup/download-backup-button";
import { RestoreBackupButton } from "@/components/backup/restore-backup-button";
import { PageContainer } from "@/components/page-container";
import { buttonVariants } from "@/components/ui/button";
import { SettingsSection } from "@/components/settings-section";
import { Card, CardContent } from "@/components/ui/card";
import { toConnectedAppView } from "@/lib/ai-assistants/display";
import { listConnectedApps } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { CARD_CLASS } from "@/lib/design-system";

export const metadata: Metadata = {
  title: "Account",
};

/**
 * Account route. Requires a signed-in user and names them in the header, then
 * lays its settings out as rows (see `SettingsSection`): the Connected apps
 * (the AI assistants the Owner allowed) with a way to revoke each, the
 * change-password form, the Backup download and Restore, and the welcome
 * tutorial again. Connected apps come before the password because changing it revokes them. There is no
 * email-based recovery, so a forgotten password is fixed with the
 * `auth:reset-password` command instead (see the CONTRIBUTING.md). The page
 * opts into the design-system palette through `nutria-theme`, and narrows the
 * shared container to the 1200px content width (plus its 24px gutters); the
 * width is forced because the container's own `lg:`/`xl:` steps would
 * otherwise win.
 *
 * @returns The account page.
 * @throws The redirect to the login screen when nobody is signed in.
 */
export default async function AccountPage() {
  const user = await requireUser();
  const apps = (await listConnectedApps(user.id)).map(toConnectedAppView);

  return (
    <main className="nutria-theme bg-background text-foreground flex-1 tabular-nums">
      <PageContainer className="max-w-[1248px]! py-12">
        <div className="max-w-3xl">
          <header className="grid gap-1">
            <h1 className="font-heading type-page-title">Account</h1>
            <p className="text-muted-foreground flex min-w-0 gap-1 text-sm">
              <span className="shrink-0">Signed in as</span>{" "}
              <span
                className="text-foreground min-w-0 truncate font-medium"
                title={user.name}
              >
                {user.name}
              </span>
            </p>
            <p
              className="text-muted-foreground min-w-0 truncate text-sm"
              title={user.email}
            >
              {user.email}
            </p>
          </header>

          <div className="divide-border-subtle mt-8 divide-y">
            <SettingsSection
              id="account-connected-apps"
              title="Connected apps"
              description="AI assistants you allowed to use your Nutria."
            >
              <Card className={CARD_CLASS}>
                <CardContent>
                  <ConnectedApps apps={apps} />
                </CardContent>
              </Card>
            </SettingsSection>

            <SettingsSection
              id="account-password"
              title="Change password"
              description="This signs out your other devices and revokes your connected apps."
            >
              <Card className={CARD_CLASS}>
                <CardContent>
                  <ChangePasswordForm />
                </CardContent>
              </Card>
            </SettingsSection>

            <SettingsSection
              id="account-backup"
              title="Backup"
              description="A copy of your library, budget and planned meals to keep somewhere safe."
            >
              <div className="flex flex-wrap items-start gap-2">
                <DownloadBackupButton />
                <RestoreBackupButton />
              </div>
            </SettingsSection>

            <SettingsSection
              id="account-tutorial"
              title="Tutorial"
              description="A short reminder of how Nutria works."
            >
              <Link
                href="/?tutorial=replay"
                className={cn(buttonVariants({ variant: "outline" }))}
              >
                Replay the tutorial
              </Link>
            </SettingsSection>
          </div>
        </div>
      </PageContainer>
    </main>
  );
}
