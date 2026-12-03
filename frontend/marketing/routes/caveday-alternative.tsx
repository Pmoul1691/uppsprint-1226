import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/caveday-alternative");
}

export default function CavedayAlternativeRoute() {
  return <SeoLandingPage slug="caveday-alternative" />;
}
