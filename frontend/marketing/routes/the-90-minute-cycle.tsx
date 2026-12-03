import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/the-90-minute-cycle");
}

export default function The90MinuteCycleRoute() {
  return <SeoLandingPage slug="the-90-minute-cycle" />;
}
