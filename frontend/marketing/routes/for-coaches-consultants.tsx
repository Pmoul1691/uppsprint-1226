import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-coaches-consultants");
}

export default function ForCoachesConsultantsRoute() {
  return <SeoLandingPage slug="for-coaches-consultants" />;
}
