import HowItWorksPage from "@/components/ultradia/HowItWorksPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/how-it-works");
}

export default function HowItWorksRoute() {
  return <HowItWorksPage user={null} />;
}
