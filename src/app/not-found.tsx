import type { Metadata } from "next";
import NotFoundContent from "@/components/layout/not-found-content";
import { notFoundMetadata } from "@/lib/metadata";

// The root not-found page handles every unmatched URL. In the static export
// Next writes it to out/404.html, which staticwebapp.config.json serves with a
// 404 status. Next sends this component with every route's payloads, so its
// content is a client component: each page then carries a reference to it, not
// the whole message.
export const metadata: Metadata = notFoundMetadata;

export default function NotFound() {
  return <NotFoundContent />;
}
