import type { ReactNode } from "react";

import { CARD_TITLE_CLASS } from "@/lib/design-system";

/**
 * One row of a settings view: its title and a one-line note on the left, what
 * it controls on the right. The two sit side by side from `md` (≈1/3 and
 * ≈2/3) and stack on narrower screens. The row is a `section` named by its
 * title, so assistive technology can jump between settings. It holds no state,
 * so it renders on the server.
 *
 * @param props.id A page-unique id for the heading, which names the section.
 * @param props.title The setting's name, rendered as a level-2 heading.
 * @param props.description What the setting does or what changing it affects.
 * @param props.children The setting's content: a card, a list or a lone action.
 * @returns The labelled section; never throws.
 */
export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-4 py-8 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12"
    >
      <div className="grid content-start gap-1">
        <h2 id={id} className={CARD_TITLE_CLASS}>
          {title}
        </h2>
        <p className="text-muted-foreground max-w-xs text-sm">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
