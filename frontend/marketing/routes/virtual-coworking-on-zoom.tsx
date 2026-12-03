import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/virtual-coworking-on-zoom");
}

export default function VirtualCoworkingOnZoomRoute() {
  return <SeoLandingPage slug="virtual-coworking-on-zoom" />;
}
