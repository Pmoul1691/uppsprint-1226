import FeaturesPage from "@/components/FeaturesPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/features");
}

export default function FeaturesRoute() {
  return <FeaturesPage />;
}
