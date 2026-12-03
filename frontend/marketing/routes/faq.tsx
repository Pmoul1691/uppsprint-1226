import FAQPage from "@/components/FAQPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/faq");
}

export default function FaqRoute() {
  return <FAQPage />;
}
