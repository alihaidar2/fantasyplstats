// Small pieces shared by the league table and the club pages. Server
// components with no hooks: they ship no client JavaScript.

import { Form } from "@/components/features/matches/md";
import { describeForm, type Outcome } from "@/lib/stats/teams";

/** The last five results, oldest first (the newest is ringed), read out whole to screen readers. */
export function FormGuide({ form, onBand }: Readonly<{ form: readonly Outcome[]; onBand?: boolean }>) {
  return <Form form={form} label={describeForm(form)} onBand={onBand} />;
}
