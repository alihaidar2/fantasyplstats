import FooterContent from "@/components/layout/footer-content";
import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";

export default function Footer() {
  const { generatedAt } = getSnapshot();
  return <FooterContent generatedAt={generatedAt} updated={formatUpdatedAt(generatedAt)} />;
}
