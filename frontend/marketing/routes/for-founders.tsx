import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-founders");
}

export default function ForFoundersRoute() {
  return <SeoLandingPage slug="for-founders" />;
}
