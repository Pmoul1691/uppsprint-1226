import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-small-business");
}

export default function ForSmallBusinessRoute() {
  return <SeoLandingPage slug="for-small-business" />;
}
