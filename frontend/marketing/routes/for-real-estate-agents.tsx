import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-real-estate-agents");
}

export default function ForRealEstateAgentsRoute() {
  return <SeoLandingPage slug="for-real-estate-agents" />;
}
