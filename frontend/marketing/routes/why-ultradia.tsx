import WhyUltradiaPage from "@/components/WhyUltradiaPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/why-ultradia");
}

export default function WhyUltradiaRoute() {
  return <WhyUltradiaPage />;
}
