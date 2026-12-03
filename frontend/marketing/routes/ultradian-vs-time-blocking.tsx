import ComparisonPage from "@/components/ComparisonPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradian-vs-time-blocking");
}

export default function UltradianVsTimeBlockingRoute() {
  return <ComparisonPage slug="ultradian-vs-time-blocking" />;
}
