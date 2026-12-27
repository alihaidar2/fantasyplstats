// "Get deadline reminders": the briefing's links to subscribe to the deadline
// calendar (/deadlines.ics) in each calendar app, or to download it once.

import Link from "next/link";
import { CARD, SECTION, SectionHead } from "@/components/features/home/home-dashboard";
import { DEADLINES_FILE, SUBSCRIBE_LINKS } from "@/lib/deadline-calendar";
import { DEADLINES_ID, DEADLINES_PATH, PATHS, REMINDERS_ID } from "@/lib/site";
import { cn } from "@/lib/utils";

export function DeadlineReminders() {
  return (
    <section aria-labelledby={REMINDERS_ID} className={SECTION}>
      <SectionHead
        id={REMINDERS_ID}
        title="Get deadline reminders"
        note="Every deadline still to come, in your own calendar. Free, with no account or email."
      />
      <div className={cn(CARD, "md:p-7")}>
        <ul className="grid gap-2.5 sm:flex sm:flex-wrap">
          <li className="grid">
            <a href={SUBSCRIBE_LINKS.apple} className="btn btn-brand">
              Apple Calendar
            </a>
          </li>
          <li className="grid">
            <a href={SUBSCRIBE_LINKS.google} target="_blank" rel="noopener" className="btn">
              Google Calendar
            </a>
          </li>
          <li className="grid">
            <a href={SUBSCRIBE_LINKS.outlook} target="_blank" rel="noopener" className="btn">
              Outlook.com
            </a>
          </li>
        </ul>
        <div className="mt-5 grid max-w-prose grid-cols-1 gap-3 text-fg2">
          <p>
            To see them all here, open the{" "}
            <Link href={`${PATHS.schedule}#${DEADLINES_ID}`} prefetch={false} className="more inline-block py-2.5 whitespace-normal">
              list of deadlines
            </Link>
            .
          </p>
          <p>
            Subscribe once. When FPL moves a deadline, your calendar moves it too the next time it checks (most look about once a
            day), and next season&apos;s deadlines appear once FPL sets them.
          </p>
          <p>
            <b className="font-[650] text-fg">Check that alerts are on.</b> The calendar asks for one a day before and one an hour before,
            but many apps, Google Calendar among them, ignore alerts in a calendar you subscribe to. If yours does, set a notification for
            this calendar in the app&apos;s settings. On an iPhone, turn off Remove Alarms if you see it when you subscribe.
          </p>
          <p>
            On an Android phone, open this page on a computer to add it to Google Calendar; it then shows on your phone. For any other app,
            subscribe to this address:{" "}
            <span className="block font-[650] break-words text-fg select-all">{SUBSCRIBE_LINKS.feed}</span>
          </p>
          <p>
            Or{" "}
            <a href={DEADLINES_PATH} download={DEADLINES_FILE} className="more inline-block py-2.5 whitespace-normal">
              download the dates
            </a>{" "}
            to import once. A download won&apos;t change if a deadline moves.
          </p>
        </div>
      </div>
    </section>
  );
}
