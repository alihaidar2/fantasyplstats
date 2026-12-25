import type { ReactNode } from "react";
import { Shirt } from "@/components/common/shirt";

/**
 * A card for a page or a section with nothing to show yet: three blank shirts
 * on tiles, what is missing and when it comes, and somewhere to go meanwhile
 * (`btn` links in `actions`). `title` is a sentence, "No … yet."
 */
export function EmptyCard({ title, children, actions }: Readonly<{ title: string; children?: ReactNode; actions?: ReactNode }>) {
  return (
    <div className="panel flex flex-wrap items-center gap-x-6 gap-y-4 p-[18px] md:p-6">
      {/* A club with no kit gets the neutral shirt. */}
      <span aria-hidden className="flex gap-1.5 [--shirt:34px]">
        {["gk", "def", "mid"].map((position) => (
          <span key={position} className={`shirt-tile size-[52px] rounded-2xl pos-${position}`}>
            <Shirt club="" />
          </span>
        ))}
      </span>
      <div className="min-w-0 flex-[1_1_260px]">
        <p className="text-[19px] leading-tight font-[750] tracking-[-0.02em]">{title}</p>
        {children && <div className="mt-1.5 max-w-prose text-[15px] leading-normal text-fg2">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2.5">{actions}</div>}
    </div>
  );
}

/** What a list inside a card says when it has nothing in it: a dashed well, so the card doesn't look broken. */
export function EmptyLine({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className="rounded-2xl border-[1.5px] border-dashed border-line px-4 py-5 text-center text-[15px] text-subtle">{children}</p>
  );
}
