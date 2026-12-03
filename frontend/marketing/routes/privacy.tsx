import PrivacyPolicy from "@/components/PrivacyPolicy";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/privacy");
}

export default function PrivacyRoute() {
  return <PrivacyPolicy />;
}
