import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-sales");
}

export default function ForSalesRoute() {
  return <SeoLandingPage slug="for-sales" />;
}
