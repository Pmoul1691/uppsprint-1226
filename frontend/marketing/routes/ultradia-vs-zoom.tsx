import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradia-vs-zoom");
}

export default function UltradiaVsZoomRoute() {
  return <SeoLandingPage slug="ultradia-vs-zoom" />;
}
