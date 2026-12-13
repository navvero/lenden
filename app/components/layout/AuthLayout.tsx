import type { ReactNode } from "react";
import { PublicShell } from "./PublicShell";

/** Sign-in pages: form card on the left, illustration on the right (desktop). */
export function AuthLayout({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <PublicShell>
      <section className="container-content grid flex-1 items-center gap-xxl py-xxl md:grid-cols-2">
        <div className="mx-auto w-full max-w-[28rem] rounded-xl border border-hairline bg-canvas p-lg shadow-subtle sm:p-xl">
          <h1 className="text-display-sm">{title}</h1>
          <p className="mb-lg mt-xs text-body-sm text-muted">{body}</p>
          {children}
        </div>
        <div className="hidden md:block">
          <img src="/illustrations/send-money.svg" alt="" className="mx-auto w-full max-w-[26rem]" />
        </div>
      </section>
    </PublicShell>
  );
}
