import { NextSteps } from "@/components/common/next-steps";
import { PATHS } from "@/lib/site";

/** The hub draws its whole page in the browser; what comes after it is here. */
export default function RivalsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <NextSteps from={PATHS.rivals} />
    </>
  );
}
