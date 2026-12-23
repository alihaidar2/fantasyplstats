import { serializeJsonLd, type JsonLdObject } from "@/lib/structured-data";

/** Structured data for search engines (src/lib/structured-data.ts builds it). Data, not code: a plain <script>, rendered on the server. */
export function JsonLd({ data }: { data: JsonLdObject }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
