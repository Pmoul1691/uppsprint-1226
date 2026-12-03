import PricingPage from "@/components/ultradia/PricingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/pricing");
}

export default function PricingRoute() {
  return <PricingPage user={null} />;
}
